"""使用临时演示库验证多人权限、会话和预测，不连接外部服务。"""
import secrets
import tempfile
import unittest
from pathlib import Path

from app import dispatch, initialize
from common import Problem


class AccountsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "accounts.db"
        initialize(self.path)
        self.admin = self.login("admin")
        self.staff = self.login("staff")

    def call(self, session, route, body=None):
        return dispatch(self.path, "GET" if body is None else "POST", "/api/" + route, session, body)

    def login(self, name, password="123456", client="mobile"):
        return self.call("", "login", {"username": name, "password": password, "client": client})["token"]

    def test_credentials(self):
        pwd = secrets.token_urlsafe(16)
        body = dict(username="desk2", password=pwd, name="值班乙", department="前台", role="staff")
        for token in (self.staff, self.login("admin", client="web")):
            with self.assertRaises(Problem):
                self.call(token, "accounts")
            with self.assertRaises(Problem):
                self.call(token, "accounts", body)
        uid = self.call(self.admin, "accounts", body)["id"]
        with self.assertRaises(Problem):
            self.call(self.admin, "accounts", dict(body, username="DESK2"))
        accounts = self.call(self.admin, "accounts")["accounts"]
        self.assertNotIn("password_hash", accounts[0])
        url = f"accounts/{uid}"
        desk = self.login("desk2", pwd)
        self.assertEqual(self.call(desk, "state")["requests"], [])
        other = secrets.token_urlsafe(16)
        with self.assertRaises(Problem):
            self.call(desk, "password", dict(old_password="wrong", password=other))
        self.call(desk, "password", dict(old_password=pwd, password=other))
        with self.assertRaises(Problem):
            self.call(desk, "state")
        desk = self.login("desk2", other)
        self.call(self.admin, url, {"password": pwd})
        with self.assertRaises(Problem):
            self.call(desk, "state")
        desk = self.login("desk2", pwd)
        self.call(self.admin, url, {"enabled": False})
        with self.assertRaises(Problem):
            self.login("desk2", pwd)
        self.call(self.admin, url, {"enabled": True})
        with self.assertRaises(Problem):
            self.call(desk, "state")
        self.login("desk2", pwd)

    def test_reassign(self):
        users = self.call(self.admin, "accounts")["accounts"]
        ids = {a["username"]:a["id"] for a in users}
        for role in ("admin", "tech"):
            with self.assertRaises(Problem):
                self.call(self.admin, f"accounts/{ids[role]}", {"enabled": False})
        self.call(self.admin, "accounts", dict(username="tech2", role="tech", name="值班乙",
                                               department="维保", password=secrets.token_urlsafe(16)))
        self.call(self.admin, f"accounts/{ids['tech']}", {"enabled": False})
        self.call(self.staff, "tickets", dict(title="试机", category="其他", location="前台"))
        for ticket in self.call(self.admin, "state")["tickets"]:
            if ticket["status"] != "closed":
                self.assertEqual(ticket["owner_name"], "值班乙")

    def test_forecast_and_privacy(self):
        second = self.login("staff2")
        data = self.call(second, "state")
        self.assertTrue(all(t["reporter_id"] == data["user"]["id"] for t in data["tickets"]))
        item = next(m for m in data["materials"] if m["name"]=="5号电池")
        used = item["forecast"]["used_30"]
        request = self.call(second, "requests", dict(items=[dict(material_id=item["id"], qty=1)], purpose="试用"))
        self.assertNotIn(request["id"], [r["id"] for r in self.call(self.staff, "state")["requests"]])
        self.call(self.admin, f"requests/{request['id']}/decision", {"status":"approved"})
        changed = next(m for m in self.call(second, "state")["materials"] if m["id"]==item["id"])
        out = changed["forecast"]
        self.assertEqual(out["used_30"], used+1)
        self.assertEqual(out["days_left"], changed["stock"] * 30 // (used + 1))
        self.assertEqual(out["suggested_qty"], max(0, (14*(used+1)+29)//30+item["threshold"]-changed["stock"]))
