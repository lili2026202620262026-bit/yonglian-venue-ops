"""离线测试。使用替身配置和 HTTPS 连接，不读取或修改实际机器人配置。"""

import io
import json
import tempfile
import threading
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import app
import wecom


TECH = wecom.PREFIX + "mock-tech"
STOCK = wecom.PREFIX + "mock-stock"


class WeComTest(unittest.TestCase):
    def setUp(self):
        def replace(obj, name):
            override = patch.object(obj, name)
            self.addCleanup(override.stop)
            return override.start()

        self.connection = replace(wecom, "HTTPSConnection")
        self.http = self.connection.return_value
        self.response = self.http.getresponse.return_value
        self.response.status = 200
        self.response.read.return_value = b'{"errcode":0}'
        self.get = replace(wecom, "getenv")
        self.get.return_value = None
        self.clock = replace(wecom, "time")
        self.clock.time.return_value = 10000000
        self.stop = threading.Event()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "offline.sqlite"
        self.db = app.connect(self.file)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE users(id,job_role,name,enabled,username,password_hash);
            INSERT INTO users VALUES (1,'tech','不应出现姓名',1,'tech','mock'),
                                     (2,'admin','不应出现姓名',1,'admin','mock');
            CREATE TABLE tickets(id,status,stage_at,scheduled_at,location,title);
            CREATE TABLE requests(id,user_id,purpose,status,created_at);
            CREATE TABLE materials(id,name,stock,threshold,unit);
            CREATE TABLE batches(material_id,remaining,created_at);
        """)
        wecom._prepare(self.db)

    def ticket(self, number, stage="reported", age=0):
        stamp = (datetime.now() - timedelta(hours=age)).isoformat(sep=" ")
        with self.db:
            self.db.execute("INSERT INTO tickets VALUES(?,?,?,NULL,'不应出现地点','不应出现故障内容')",
                            (number, stage, stamp))

    def deliver(self, role="tech"):
        wecom._deliver(self.db, role, TECH if role == "tech" else STOCK, self.stop)

    def message(self):
        method, path, raw, _ = self.http.request.call_args.args
        self.assertEqual(method, "POST")
        self.assertTrue(path.startswith("/cgi-bin/webhook/send?key=mock-"))
        body = json.loads(raw)
        text = body["text"]["content"]
        self.assertEqual(body, {"msgtype": "text", "text": {"content": text}})
        self.assertNotIn("不应出现", text)
        return text

    def test_start_off_invalid_and_opt_in(self):
        with patch.object(wecom.threading, "Thread") as worker, redirect_stdout(io.StringIO()) as out:
            self.assertIsNone(wecom.start(self.file))
            for invalid in (
                "http" + TECH[5:], TECH + "&x=1", TECH + "#fragment", TECH + "\r\n",
                TECH.replace(".com/", ".com.invalid/"), TECH.replace(".com/", ".com:443/"),
                TECH.replace("//", "//user@"), TECH + "%0d", wecom.PREFIX,
            ):
                self.get.side_effect = {"YL_WECOM_TECH": invalid}.get
                self.assertIsNone(wecom.start(self.file))
                self.assertFalse(wecom._post(invalid, ""))
            self.get.side_effect = {"YL_WECOM_TECH": TECH, "YL_WECOM_STOCK": TECH}.get
            self.assertIsNone(wecom.start(self.file))
            worker.assert_not_called()
            self.get.side_effect = {"YL_WECOM_TECH": TECH, "YL_WECOM_STOCK": STOCK}.get
            event = wecom.start(self.file)
            self.assertIsInstance(event, threading.Event)
            event.set()
            worker.return_value.start.assert_called_once()
            worker.call_args.kwargs["target"]()
            self.assertNotIn("mock-", out.getvalue())
        self.connection.assert_not_called()

    def test_ack_required_and_redirect_refused(self):
        self.response.status = 302
        self.assertFalse(wecom._post(TECH, ""))
        self.assertEqual(self.http.request.call_count, 1)
        self.response.status = 200
        for reply in (b'{"errcode":1}', b'{"errcode":false}', b"[]", b"{}", b"bad", b" " * 8193):
            self.response.read.return_value = reply
            self.assertFalse(wecom._post(TECH, ""))
        self.http.request.side_effect = TimeoutError()
        self.assertFalse(wecom._post(TECH, ""))
        self.connection.assert_called_with("qyapi.weixin.qq.com", timeout=4)

    def test_real_role_filter_and_redaction(self):
        self.ticket(11)
        self.ticket(12, "dispatched", 25)
        self.ticket(13, "onsite", 1)
        self.ticket(14, "closed", 100)
        self.db.executescript("""
            INSERT INTO requests VALUES(31,1,'不应出现金额 9731.20','pending','2025-01-01');
            INSERT INTO materials VALUES(45,'不应出现物资',1,5,'不应出现单位');
            INSERT INTO batches VALUES(45,1,'2020-01-01');
        """)
        self.deliver()
        tech = self.message()
        self.assertIn("新报修 · 待提交 1 项，编号 11", tech)
        self.assertIn("已逾期 · 待接单 1 项，编号 12", tech)
        self.assertNotIn("13", tech)
        self.assertNotIn("14", tech)
        self.assertNotIn("领用", tech)
        self.deliver("admin")
        stock = self.message()
        for label in ("领用待审批", "低库存", "积压"):
            self.assertIn(label, stock)
        for private in ("报修", "待接单", "9731.20"):
            self.assertNotIn(private, stock)
        self.assertNotIn("mock-", "\n".join(self.db.iterdump()))

    def test_restart_new_stage_urgency_and_day(self):
        self.ticket(90)
        self.deliver()
        self.db.close()
        self.db = app.connect(self.file)
        self.addCleanup(self.db.close)
        wecom._prepare(self.db)
        self.clock.time.return_value += 60
        self.deliver()
        self.assertEqual(self.http.request.call_count, 1)
        with self.db:
            self.db.execute("UPDATE tickets SET stage_at='2020-01-01'")
        self.deliver()
        self.assertIn("已逾期 · 待提交", self.message())
        self.clock.time.return_value += 60
        with self.db:
            self.db.execute("UPDATE tickets SET status='completed'")
        self.deliver()
        self.assertIn("待跟款", self.message())
        self.clock.time.return_value += 86400
        with patch("reminders.datetime", wraps=datetime) as tomorrow:
            tomorrow.now.return_value = datetime.now() + timedelta(days=1)
            self.deliver()
            self.clock.time.return_value += 60
            self.deliver()
        self.assertEqual(self.http.request.call_count, 4)

    def test_retry_after_backoff_and_no_stale_resend(self):
        self.ticket(20)
        self.http.request.side_effect = OSError()
        self.deliver()
        self.assertEqual(self.db.execute("SELECT count(*) FROM wecom_sent").fetchone()[0], 0)
        self.http.request.side_effect = None
        self.clock.time.return_value += 14
        self.deliver()
        self.assertEqual(self.http.request.call_count, 1)
        self.clock.time.return_value += 1
        self.deliver()
        self.assertEqual(self.http.request.call_count, 2)
        self.ticket(21)
        self.clock.time.return_value += 10
        self.response.read.return_value = b'{"errcode":1}'
        self.deliver()
        with self.db:
            self.db.execute("UPDATE tickets SET status='closed'")
        self.clock.time.return_value += 900
        self.deliver()
        self.assertEqual(self.http.request.call_count, 3)

    def test_burst_cap_stop_and_rate_limit(self):
        for i in range(100, 175):
            self.ticket(i)
        self.deliver()
        text = self.message()
        self.assertIn("75 项", text)
        self.assertEqual(text.count("、") + 1, wecom.MAX_IDS)
        self.ticket(200)
        self.deliver()
        self.assertEqual(self.http.request.call_count, 1)
        self.clock.time.return_value += 10
        self.deliver()
        self.assertIn("1 项，编号 200", self.message())
        self.stop.set()
        self.ticket(300)
        self.clock.time.return_value += 10
        self.deliver()
        self.assertEqual(self.http.request.call_count, 2)


if __name__ == "__main__":
    unittest.main()
