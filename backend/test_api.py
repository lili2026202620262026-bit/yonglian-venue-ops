"""端到端回归测试。只使用本机回环端口和临时数据库。"""

import base64
import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

from app import connect, initialize, password_hash
from seed import populate
from reset_demo import reset
from server import Handler, create_server, ROOT


JPEG = (ROOT / "mobile" / "www" / "samples" / "stock.jpg").read_bytes()
IMAGE = "data:image/jpeg;base64," + base64.b64encode(JPEG).decode()


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.database = Path(tmp.name) / "测试数据.db"
        cls.httpd = create_server("127.0.0.1", 0, cls.database)
        cls.addClassCleanup(cls.httpd.server_close)
        thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join)
        cls.addClassCleanup(cls.httpd.shutdown)
        silence = patch.object(Handler, "log_request")
        silence.start()
        cls.addClassCleanup(silence.stop)
        # 复用一次登录。每项测试的新增业务使用不同主键。
        cls.staff = cls.login("staff", "mobile")
        cls.tech = cls.login("tech", "mobile")
        cls.admin = cls.login("admin", "mobile")
        cls.web = cls.login("admin", "web")

    @classmethod
    def fetch(cls, route, token="", payload=None):
        conn = HTTPConnection(*cls.httpd.server_address, timeout=15)
        body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode()
        try:
            conn.request("GET" if body is None else "POST", route, body, {
                "Authorization": "Bearer " + token,
                "Content-Type": "application/json",
            })
            response = conn.getresponse()
            content = response.read()
            if response.getheader("Content-Type", "").startswith("application/json"):
                content = json.loads(content)
            elif not response.getheader("Content-Type", "").startswith("image/jpeg"):
                content = content.decode()
            return response.status, content
        finally:
            conn.close()

    @classmethod
    def login(cls, username, client):
        return cls.fetch("/api/login", payload={
            "username": username, "password": "123456", "client": client
        })[1]["token"]

    def api(self, route, token="", payload=None, expected=200):
        status, result = self.fetch("/api/" + route, token, payload)
        self.assertEqual(status, expected, result)
        if status >= 400:
            self.assertTrue(result["error"])
        return result

    def test_local_service(self):
        self.assertEqual(self.api("health"), {"ok": True})
        network = self.api("network")
        self.assertIsInstance(network["ips"], list)
        self.assertEqual(network["port"], self.httpd.server_port)
        self.assertEqual(self.fetch("/mobile")[0], 302)
        self.assertEqual(self.fetch("/mobile/")[0], 200)
        self.assertEqual(self.fetch("/runtime.js"), (200, "window.YL_DEMO=true;"))
        for path in ("/mobile/intake.js", "/rehearsal.html", "/practice.js", "/handover.js"):
            self.assertEqual(self.fetch(path)[0], 200, path)
        for path in ["/vendor/icons.svg", "/mobile/jiangnan.svg"]:
            status, content = self.fetch(path)
            self.assertEqual(status, 200)
            self.assertIn("<svg", content)
        self.assertEqual(self.fetch("/backend/server.py")[0], 404)
        self.assertEqual(self.fetch("/mobile/%2e%2e/schema.sql")[0], 400)

    def test_login_sessions_and_boundaries(self):
        self.api("state", expected=401)
        self.api("login", "", {"username": "staff", "password": "123456", "client": "web"}, 403)
        self.api("login", "", {"username": "admin", "password": "bad", "client": "web"}, 401)
        temporary = self.login("staff", "mobile")
        self.api("logout", temporary, {})
        self.api("state", temporary, expected=401)
        employee = self.api("state", self.staff)
        self.assertEqual(set(employee["user"]), {"id", "name", "department", "role", "username"})
        self.assertTrue(employee["requests"])
        self.assertTrue(all(i["user_id"] == employee["user"]["id"] for i in employee["requests"]))
        self.api("login", "", {"username": "tech", "password": "123456", "client": "web"}, 403)
        self.assertTrue(employee["shows"])
        self.assertNotIn("feedback", employee)
        self.assertTrue(all(i["type"] == "repair" for i in employee["reviews"]))
        self.assertTrue(all(i["reporter_id"] == employee["user"]["id"] for i in employee["tickets"]))
        for route in ("requests/1/decision", "stock", "shows"):
            for token in [self.staff, self.tech]:
                self.api(route, token, {"role": "admin"}, 403)
        for route in ("workers", "tickets/1/advance", "workers/1/skills"):
            for token in [self.staff, self.admin]:
                self.api(route, token, {"role": "tech"}, 403)
        for route in ("requests", "workers", "stock", "tickets", "tickets/1/advance", "reviews", "shows", "shows/1/records"):
            self.api(route, self.web, {"client": "mobile"}, 403)
        for route in ("feedback", "feedback/1/close", "repairs"):
            self.api(route, self.admin, {}, 404)
        self.api("feedback/1/suggestions", self.staff, expected=404)
        self.api("reviews", self.staff, {"type": "show"}, 400)

    def test_consistent_stock_ledger(self):
        data = self.api("state", self.web)
        balance = {m["id"]: 0 for m in data["materials"]}
        for entry in reversed(data["movements"]):
            balance[entry["material_id"]] += entry["delta"]
            self.assertGreaterEqual(balance[entry["material_id"]], 0)
        self.assertEqual(balance, {m["id"]: m["stock"] for m in data["materials"]})
        approved = {(r["id"], i["material_id"]): i["qty"] for r in data["requests"]
                    if r["status"] == "approved" for i in r["items"]}
        issued = {(m["request_id"], m["material_id"]): -m["delta"]
                  for m in data["movements"] if m["delta"] < 0}
        self.assertEqual(approved, issued)
        batches = data["batches"]
        for m in data["materials"]:
            current = [b for b in batches if b["material_id"] == m["id"]]
            self.assertEqual(m["stock"], sum(b["remaining"] for b in current))
            self.assertAlmostEqual(m["stock_value"], sum(b["remaining"] * b["unit_price"] for b in current))
            self.assertEqual(m["stale_qty"], sum(b["remaining"] for b in current if b["age_days"] >= 90))
        for line in data["movements"]:
            if line["delta"] < 0:
                self.assertEqual(-line["delta"], sum(a["qty"] for a in line["allocations"]))

    def test_approval_race_rollback_and_restock(self):
        a, b = self.api("state", self.web)["materials"][:2]
        items = [{"material_id": m["id"], "qty": m["stock"]} for m in [a, b]]
        first = self.api("requests", self.staff, {"items": items, "purpose": "社团活动"})["id"]
        second = self.api("requests", self.staff, {"items": items[1:], "purpose": "场馆紧急领用"})["id"]
        request = f"/api/requests/{second}/decision"
        approve = {"status": "approved"}
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = pool.map(lambda t: self.fetch(request, t, approve)[0], (self.web, self.admin))
        self.assertCountEqual(results, [200, 409])
        self.api(f"requests/{first}/decision", self.web, approve, 409)
        state = self.api("state", self.staff)
        self.assertEqual(state["materials"][0]["stock"], a["stock"])
        self.assertEqual(state["materials"][1]["stock"], 0)
        self.assertFalse(any(m["request_id"] == first for m in state["movements"]))
        self.api("stock", self.admin, {**items[1], "unit_price": 2.3, "photo": IMAGE, "note": "新采购入库"})
        self.api(f"requests/{first}/decision", self.web, approve)
        self.assertEqual(self.api("state", self.staff)["materials"][0]["stock"], 0)
        for item in items:
            self.api("stock", self.admin, {**item, "unit_price": 8, "photo": IMAGE, "note": "场馆补货"})
        self.test_consistent_stock_ledger()

    def test_rejection_and_validation(self):
        item = {"material_id": 6, "qty": 1}
        for invalid in ([], [item, item], [{**item, "qty": True}], [{**item, "qty": 0}]):
            self.api("requests", self.staff, {"items": invalid, "purpose": "测试"}, 400)
        self.api("requests", self.staff, {"items": [{**item, "qty": 99999}], "purpose": "无库存"}, 409)
        rid = self.api("requests", self.admin, {"items": [item], "purpose": "演出接待"})["id"]
        path = f"requests/{rid}/decision"
        self.api(path, self.admin, {"status": "rejected", "comment": " "}, 400)
        self.api(path, self.admin, {"status": "rejected", "comment": "暂不需要"})
        state = self.api("state", self.web)
        self.assertEqual(next(i for i in state["requests"] if i["id"] == rid)["comment"], "暂不需要")
        self.assertFalse(any(m["request_id"] == rid for m in state["movements"]))

    def test_reset_refuses_running_service(self):
        with self.assertRaisesRegex(RuntimeError, "端口"):
            reset(self.database, self.httpd.server_port)
        # 即便服务运行在其他端口，也会被数据库独占锁拦下。
        with self.assertRaisesRegex(RuntimeError, "正在使用"):
            reset(self.database, 0)

    def test_reset_preserves_wal_in_backup(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "重置演示.db"
            initialize(path)
            with closing(connect(path)) as writer:
                writer.execute("UPDATE materials SET stock=1234 WHERE id=1")
                writer.commit()
                self.assertTrue(Path(str(path) + "-wal").is_file())
                backup = reset(path, 0)
                self.assertEqual(writer.execute("SELECT stock FROM materials WHERE id=1").fetchone()[0], 6)
            with closing(connect(backup)) as saved:
                self.assertEqual(saved.execute("SELECT stock FROM materials WHERE id=1").fetchone()[0], 1234)

    def test_fifo_and_costs(self):
        item = dict(name="测试用手套", category="保洁用品", unit="双", qty=5, threshold=4, unit_price=1.76)
        self.api("stock", self.admin, item, 400)
        self.api("stock", self.admin, dict(item, photo=IMAGE, unit_price=0.012), 400)
        self.api("stock", self.admin, dict(item, photo=IMAGE))
        self.api("stock", self.admin, dict(item, photo=IMAGE), 409)
        state = self.api("state", self.admin)
        mid = next(m["id"] for m in state["materials"] if m["name"] == item["name"])
        self.api("stock", self.admin, dict(material_id=mid, qty=4, unit_price=1.99, photo=IMAGE))
        rid = self.api("requests", self.tech, dict(items=[dict(material_id=mid, qty=6)], purpose="领用"))["id"]
        self.api(f"requests/{rid}/decision", self.web, {"status": "approved"})
        after = self.api("state", self.web)
        m = next(m for m in after["materials"] if m["id"] == mid)
        self.assertEqual((m["stock"], m["unit_price"], m["stock_value"]), (3, 1.99, 5.97))
        out = next(i for i in after["movements"] if i["request_id"] == rid)
        self.assertEqual(out["amount"], 10.79)
        self.assertEqual([a["qty"] for a in out["allocations"]], [5, 1])
        self.assertEqual([b["remaining"] for b in after["batches"] if b["material_id"] == mid], [3, 0])
        self.test_consistent_stock_ledger()

    def test_reminders(self):
        self.api("reminders", expected=401)
        self.assertEqual(self.api("reminders", self.staff), {"reminders": []})
        todo = self.api("reminders", self.tech)["reminders"]
        self.assertTrue(all(r["type"] == "ticket" for r in todo))
        self.assertEqual(self.api("state", self.tech)["reminders"], todo)
        admin = self.api("reminders", self.web)["reminders"]
        self.assertEqual({r["type"] for r in admin}, {"ticket", "request", "low", "stale"})
        self.assertTrue(any(r["type"] == "stale" and r["days"] >= 365 for r in admin))
        self.assertEqual(len({r["key"] for r in admin}), len(admin))
        tickets = self.api("state", self.tech)["tickets"]
        lookup = {r["target_id"]: r for r in todo}
        statuses = {"reported", "dispatched", "accepted", "onsite", "completed", "closed"}
        self.assertEqual({t["status"] for t in tickets}, statuses)
        for ticket in tickets:
            if ticket["status"] == "closed":
                self.assertNotIn(ticket["id"], lookup)
                continue
            reminder = lookup[ticket["id"]]
            due = datetime.fromisoformat(ticket["stage_at"]) + timedelta(days=1)
            if ticket["status"] == "accepted":
                due = max(due, datetime.fromisoformat(ticket["scheduled_at"]))
            self.assertEqual(reminder["due_at"], due.isoformat(sep=" "))
            self.assertEqual(reminder["level"], "urgent" if datetime.now() >= due else "todo")
        stale = next(r for r in todo if r["level"] == "urgent")
        self.api(f"tickets/{stale['target_id']}/advance", self.tech, {"action": "follow", "note": "已致电跟进"})
        self.assertIn(stale, self.api("reminders", self.tech)["reminders"])

    def test_photos_and_visibility(self):
        body = dict(title="设备异常", category="其他", location="一楼", reporter_id=1)
        oversized = "data:image/jpeg;base64," + base64.b64encode(bytes(1048577)).decode()
        self.api("tickets", self.admin, dict(body, photo=oversized), 413)
        for data in ["fake", "data:image/jpeg;base64,not valid", "data:image/jpeg;base64,eHl6"]:
            self.api("tickets", self.admin, dict(body, photo=data), 400)
        tid = self.api("tickets", self.admin, dict(body, photo=IMAGE))["id"]
        t = next(i for i in self.api("state", self.web)["tickets"] if i["id"] == tid)
        self.assertNotEqual(t["reporter_id"], 1)
        self.api(f"tickets/{tid}/suggestions", self.staff, expected=404)
        url = f"photos/{t['photo_id']}"
        self.api(url, expected=401)
        self.api(url, self.staff, expected=404)
        self.assertEqual(self.api(url, self.tech), JPEG)
        self.assertEqual(self.api(url, self.web), JPEG)

    def test_worker_skills_and_suggestions(self):
        data = self.api("state", self.tech)
        names = {w["id"]: w["name"] for w in data["workers"]}
        tid = next(t["id"] for t in data["tickets"] if t["location"] == "健身房休息区")
        self.api(f"tickets/{tid}/suggestions", expected=401)
        result = self.api(f"tickets/{tid}/suggestions", self.tech)
        self.assertEqual(result["category"], "空调")
        self.assertEqual([names[w["id"]] for w in result["workers"]], ["周建国", "吴海明"])
        self.assertTrue(result["workers"][0]["example"])
        info = {"name": "范师傅", "skills": ["保洁器械", "管道"], "phone": "10000000099"}
        wid = self.api("workers", self.tech, info)["id"]
        self.api("workers", self.tech, info, 409)
        self.api(f"workers/{wid}/skills", self.tech, {"skills": []}, 400)
        new = ["管道", "壁挂炉"]
        self.api(f"workers/{wid}/skills", self.tech, {"skills": new})
        w = next(w for w in self.api("state", self.staff)["workers"] if w["id"] == wid)
        self.assertEqual((w["category"], w["skills"]), (new[0], new))
        job = dict(title="壁挂炉损坏", location="休息区", category="壁挂炉")
        tid = self.api("tickets", self.staff, job)["id"]
        result = self.api(f"tickets/{tid}/suggestions", self.tech)
        self.assertEqual(result["workers"], [{"id": wid, "example": ""}])

    def test_ticket_lifecycle(self):
        tid = self.api("tickets", self.staff, dict(title="制冷异常", location="前台", category="空调"))["id"]
        url = f"tickets/{tid}/advance"

        def step(action, expected=200, **rest):
            self.api(url, self.tech, dict(action=action, **rest), expected)

        def ticket():
            return next(i for i in self.api("state", self.staff)["tickets"] if i["id"] == tid)

        self.assertEqual(ticket()["status"], "reported")
        step("arrive", 409)
        step("dispatch", 400, external_no="  ")
        step("dispatch", external_no="GC-100")
        step("dispatch", 409, external_no="GC-100")
        step("accept", 400, worker_id=1, plan="检修", scheduled_at="2020-01-02 09:30")
        step("accept", worker_id=1, plan="检修", scheduled_at=datetime.now().isoformat(" ", "minutes"))
        step("follow", note="已电话联系")
        step("arrive")
        step("settle", 409, note="不可跳步")
        done = dict(worker_id=2, cost=265.37, completed_at=datetime.now().isoformat(" ", "minutes"))
        step("complete", 400, **done)
        step("complete", 400, **dict(done, photo=IMAGE, cost=-1))
        step("complete", 400, **dict(done, photo=IMAGE, completed_at="2111-01-01 00:01"))
        self.assertEqual(ticket()["status"], "onsite")
        with ThreadPoolExecutor(max_workers=2) as pool:
            completion = dict(done, photo=IMAGE, action="complete", note="更换连接件")
            statuses = pool.map(lambda _: self.fetch("/api/" + url, self.tech, completion)[0], [0, 1])
        self.assertCountEqual(statuses, [200, 409])
        t = ticket()
        self.assertEqual((t["status"], t["worker_id"], t["cost"]), ("completed", 2, 265.37))
        self.assertGreaterEqual(t["completed_at"], t["arrived_at"])
        self.assertEqual(self.api(f"photos/{t['done_photo_id']}", self.staff), JPEG)
        self.assertEqual(len([i for i in self.api("state", self.web)["repairs"] if i["ticket_id"] == tid]), 1)
        review = dict(type="repair", target_id=t["repair_id"], scores=[5,4,5,4], comment="效果好")
        for scores in ([5,6,3,2], [1,2], [False,3,2,5]):
            self.api("reviews", self.staff, {**review, "scores": scores}, 400)
        self.api("reviews", self.staff, review)
        self.api("reviews", self.staff, review, 409)
        self.api("reviews", self.admin, review)
        step("settle", 400)
        step("settle", note="财务已确认结清")
        step("follow", 409, note="禁止修改")
        self.assertEqual(ticket()["status"], "closed")
        self.assertEqual([e["action"] for e in ticket()["events"]],
                         ["report", "dispatch", "accept", "follow", "arrive", "complete", "settle"])
        self.assertNotIn(tid, {i["target_id"] for i in self.api("reminders", self.tech)["reminders"]})
        current = ticket()
        initialize(self.database)
        self.assertEqual(ticket(), current)

    def test_intake_preview_and_visibility(self):
        text = "会员反馈：羽毛球馆二楼空调漏水，地面有积水"
        body = {"text": text}
        self.api("intake", "", body, 401)
        self.api("intake", self.web, body, 403)
        for value in (" ", 1, "字"*501):
            self.api("intake", self.staff, {"text": value}, 400)
        before = self.api("state", self.staff)["tickets"]
        preview = self.api("intake", self.staff, body)
        self.assertEqual(self.api("state", self.staff)["tickets"], before)
        self.assertEqual([preview[k] for k in ("title", "category", "location", "source", "description")],
                         ["空调漏水", "空调", "羽毛球馆二楼", "member", text])
        self.assertTrue(preview["reasons"])
        self.assertEqual(preview["cases"][0]["title"], "检修空调漏水")
        self.assertFalse(preview["matches"])
        implicit = self.api("intake", self.staff, {"text": "会员反馈：羽毛球馆二楼室内机一直往下滴水"})
        self.assertEqual((implicit["source"], implicit["location"], implicit["category"]),
                         ("member", "羽毛球馆二楼", "空调"))
        self.assertIn("分类模型", " ".join(implicit["reasons"]))
        ambiguous = self.api("intake", self.staff, {"text": "健身房空调和花洒都坏了"})
        self.assertEqual(ambiguous["category"], "")
        self.api("tickets", self.staff, dict(preview, source="invalid"), 400)
        tid = self.api("tickets", self.staff, preview)["id"]
        for token in (self.staff, self.tech):
            self.assertEqual(self.api("intake", token, body)["matches"][0]["id"], tid)
        other = self.login("staff2", "mobile")
        self.assertFalse(self.api("intake", other, body)["matches"])
        unclear = self.api("intake", self.staff, {"text": "请处理，电话 138-1234-5678"})
        self.assertEqual((unclear["title"], unclear["location"], unclear["category"]), ("", "", ""))
        self.assertNotIn("1234", str(unclear))
        self.assertEqual(self.api("intake", self.staff, {"text": "舞台灯失灵"})["title"], "舞台灯失灵")
        other = self.api("intake", self.staff, {"text": "前台接到会员来电：游泳馆的淋浴房空调不制冷"})
        self.assertEqual((other["location"], other["category"]), ("游泳馆淋浴房", "空调"))

    def test_feedback_and_finance_are_independent(self):
        reply = {"note": "已向会员告知检修结果"}
        ordinary = dict(title="照明异常", category="水电", location="走廊")
        tid = self.api("tickets", self.staff, ordinary)["id"]
        self.api(f"tickets/{tid}/callback", self.staff, reply, 409)
        for settled in (True, False):
            tid = self.api("tickets", self.staff, dict(ordinary, source="member"))["id"]
            url = f"tickets/{tid}/callback"

            def step(action, **data):
                self.api(f"tickets/{tid}/advance", self.tech, dict(action=action, **data))

            def ticket():
                return next(t for t in self.api("state", self.web)["tickets"] if t["id"] == tid)

            self.api(url, self.staff, reply, 409)
            step("dispatch", external_no=f"CB-{tid}")
            step("accept", worker_id=4, plan="检查开关", scheduled_at=datetime.now().isoformat(" ", "minutes"))
            step("arrive")
            step("complete", worker_id=4, cost=60, completed_at=datetime.now().isoformat(" ", "minutes"), photo=IMAGE)
            if settled:
                step("settle", note="核实已付")
            previous = ticket()
            self.assertEqual(previous["source"], "member")
            self.assertIsNone(previous["callback"])
            for token in (self.admin, self.web, self.tech, self.login("staff2", "mobile")):
                self.api(url, token, reply, 403)
            self.api(url, self.staff, {"note": ""}, 400)
            with ThreadPoolExecutor(max_workers=2) as pool:
                statuses = pool.map(lambda _: self.fetch("/api/" + url, self.staff, reply)[0], [0, 1])
            self.assertCountEqual(statuses, [200, 409])
            current = ticket()
            for key in ("stage_at", "status", "closed_at", "finance_note", "owner_name"):
                self.assertEqual(previous[key], current[key])
            self.assertEqual([e["action"] for e in current["events"]].count("callback"), 1)
            self.assertEqual(current["callback"]["note"], reply["note"])
            self.assertEqual(current["callback"]["user_name"], current["reporter_name"])
            if not settled:
                step("settle", note="核实已付")
            self.assertEqual(ticket()["callback"], current["callback"])

    def new_show(self, day, **fields):
        details = dict(team="演练戏班", title="乡音", category="锡剧", venue="临时剧场",
                       date=day, time="13:00", fee=1800.50)
        return self.api("shows", self.admin, {**details, **fields})["id"]

    def test_show_slot_and_start_time(self):
        base = dict(team="测试班", title="演出", category="越剧", venue="小厅",
                    date="2024-01-01", time="12:30", fee=0)
        for fields in [{"time": "24:00"}, {"date": "2024-02-30"}, {"fee": -1},
                       {"fee": 0.123}, {"team": " "}, {"title": ""}, {"venue": ""}]:
            self.api("shows", self.admin, dict(base, **fields), 400)
        self.api("shows", self.admin, base)
        self.api("shows", self.admin, dict(base, title="另一场"), 409)
        sid = self.new_show("2099-01-01", team="下季新剧团")
        state = self.api("state", self.staff)
        self.assertFalse(next(s for s in state["shows"] if s["id"] == sid)["can_record"])
        self.assertNotIn("下季新剧团", [t["team"] for t in state["show_teams"]])
        self.api(f"shows/{sid}/records", self.tech, {}, 409)
        self.api("reviews", self.tech, dict(type="show", target_id=sid, scores=[4]*4), 409)
        self.api("shows/99999999/records", self.staff, {}, 404)

    def test_single_sheet_and_revision_race(self):
        sid = self.new_show("2025-05-12", team="河岸剧团")
        url = f"shows/{sid}/records"
        sheet = dict(attendance=24, service="提供茶水", votes=[0, 0, 0, 4, 16],
                     income=120.10, note="希望增加字幕")
        for fields in [{"votes": [1]*4}, {"votes": [0, -1, 0, 0, 0]}, {"votes": [False]*5},
                       {"votes": [0, 0, 0, 0, 25]}, {"votes": [0.5]*5}, {"service": ""},
                       {"attendance": -1}, {"attendance": 1.5}, {"income": 0.123}, {"income": -1}]:
            self.api(url, self.staff, dict(sheet, **fields), 400)

        def race(body):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _: self.fetch("/api/" + url, self.staff, body), [0, 1]))
            self.assertCountEqual([s for s, _ in results], [200, 409])
            return next(r["id"] for s, r in results if s == 200)

        initial = race(sheet)
        new_sheet = dict(sheet, replace_id=initial, income=99.99, attendance=22)
        self.api(url, self.tech, new_sheet, 403)
        current = self.api(url, self.admin, new_sheet)["id"]
        self.api(url, self.staff, new_sheet, 409)
        latest = race(dict(new_sheet, replace_id=current))
        state = self.api("state", self.web)
        records = next(s for s in state["shows"] if s["id"] == sid)["records"]
        self.assertEqual([r["id"] for r in records], [latest])
        self.assertEqual(records[0]["votes"], sheet["votes"])
        team = next(t for t in state["show_teams"] if t["team"] == "河岸剧团")
        self.assertEqual((team["income"], team["attendance"], team["ballots"]), (99.99, 22, 20))
        with closing(connect(self.database)) as db:
            history = db.execute("SELECT income_cents FROM show_records WHERE show_id=? ORDER BY id", (sid,))
            self.assertEqual([r[0] for r in history], [12010, 9999, 9999])

    def test_show_audience_and_staff_scores(self):
        a = self.new_show("2025-05-13")
        b = self.new_show("2025-05-14")
        before = self.api("state", self.staff)["reviews"]
        for sid, votes in [(a, [0, 0, 0, 0, 9]), (b, [1, 0, 0, 0, 0])]:
            self.api(f"shows/{sid}/records", self.tech, dict(service="引导入座", attendance=10,
                                                            income=0, votes=votes))
        review = dict(type="show", target_id=a, scores=[4, 5, 4, 4], comment="配合准时")
        self.api("reviews", self.tech, dict(review, scores=[0, 5, 5, 5]), 400)
        self.api("reviews", self.tech, review)
        self.api("reviews", self.staff, dict(review, scores=[2, 4, 4, 4]))
        self.api("reviews", self.staff, review, 409)
        state = self.api("state", self.web)
        self.assertEqual(before, state["reviews"])
        show = next(s for s in state["shows"] if s["id"] == a)
        self.assertEqual(len(show["reviews"]), 2)
        team = next(t for t in state["show_teams"] if t["team"] == "演练戏班")
        self.assertEqual((team["fee"], team["count"], team["ballots"]), (3601, 2, 10))
        self.assertEqual((team["paper_avg"], team["staff_avg"], team["review_count"]), (4.6, 3, 2))

    def test_migrate_existing_database(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "旧库.db"
            with closing(connect(path)) as db, db:
                db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
                populate(db, password_hash)
                db.execute("UPDATE materials SET unit='盒' WHERE name='乒乓球'")
                db.execute("""INSERT INTO shows(team,title,category,venue,date,service,fee_cents,user_id)
                              VALUES('旧记录','旧演出','戏曲','戏楼','2024-01-01','接待',0,2)""")
                db.execute("""INSERT INTO reviews(user_id,show_id,overall,score2,score3,score4,comment,created_at)
                              VALUES(1,1,4,5,4,3,'原有评价','2024-01-01 19:00:00')""")
                db.executemany("""INSERT INTO feedback(content,location,user_id,created_at)
                                  VALUES(?,'大厅',1,'2025-01-01 09:00:00')""",
                               [("空调损坏",), ("希望增加节目单",)])
                before = [tuple(r) for r in db.execute("SELECT * FROM movements ORDER BY id")]
            initialize(path)
            initialize(path)
            with closing(connect(path)) as db:
                self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 5)
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertEqual(db.execute("SELECT COUNT(*) FROM shows WHERE start_time=''").fetchone()[0], 1)
                legacy = db.execute("SELECT team,title,service FROM shows WHERE id=1").fetchone()
                self.assertEqual(tuple(legacy), ("旧记录", "旧演出", "接待"))
                self.assertEqual(db.execute("SELECT comment FROM reviews WHERE show_id=1").fetchone()[0], "原有评价")
                self.assertEqual(db.execute("SELECT COUNT(*) FROM shows WHERE title='江南春晓'").fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM tickets WHERE legacy_feedback IS NOT NULL").fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM users WHERE username='tech'").fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT unit FROM materials WHERE name='乒乓球'").fetchone()[0], "盒")
                self.assertEqual(db.execute("SELECT unit FROM materials WHERE name='乒乓球（单只）'").fetchone()[0], "个")
                after = [tuple(r) for r in db.execute("SELECT * FROM movements ORDER BY id")]
                self.assertEqual(after[:len(before)], before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
