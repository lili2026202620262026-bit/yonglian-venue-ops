"""仅验证临时空库。不会启动试点实例或创建真实账号。"""

from contextlib import closing
from pathlib import Path
import secrets
import tempfile
import unittest

from app import connect, dispatch
from common import Problem
from init_pilot import initialize_pilot
from reset_demo import reset
from server import create_server


class PilotTest(unittest.TestCase):
    def test_isolated_pilot(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "试点库.db"
            first, second = secrets.token_urlsafe(16), secrets.token_urlsafe(16)
            with self.assertRaises(ValueError):
                initialize_pilot(path, first, first)
            self.assertFalse(path.exists())
            initialize_pilot(path, first, second)
            with self.assertRaises(FileExistsError):
                initialize_pilot(path, first, second)
            with create_server("127.0.0.1", 0, path) as httpd:
                self.assertFalse(httpd.demo)
                with self.assertRaises(Problem):
                    dispatch(path, "POST", "/api/login", body={
                        "username": "admin", "password": "123456", "client": "web"})
                login = dispatch(path, "POST", "/api/login", body={
                    "username": "admin", "password": first, "client": "mobile"})
                data = dispatch(path, "GET", "/api/state", login["token"])
                for key in ("materials", "requests", "workers", "tickets", "reminders", "reviews"):
                    self.assertEqual(data[key], [])
                dispatch(path, "POST", "/api/tickets", login["token"], {
                    "title": "试运行", "location": "临时场地", "category": "其他"})
                tech = dispatch(path, "POST", "/api/login", body={
                    "username": "tech", "password": second, "client": "mobile"})
                ticket = dispatch(path, "GET", "/api/state", tech["token"])["tickets"][0]
                self.assertEqual(ticket["owner_name"], tech["user"]["name"])
            with self.assertRaisesRegex(RuntimeError, "试点库"):
                reset(path, port=0)
            with closing(connect(path)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM tickets").fetchone()[0], 1)
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")


if __name__ == "__main__":
    unittest.main()
