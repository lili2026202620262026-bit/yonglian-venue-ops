"""仅验证临时空库。不会启动试点实例或创建真实账号。"""

from contextlib import closing
from pathlib import Path
import secrets
import tempfile
import unittest

from app import connect, dispatch, initialize, password_hash
from common import Problem
from init_pilot import initialize_pilot
from reset_demo import reset
from server import create_server
from tickets import report


class PilotTest(unittest.TestCase):
    def test_v3_upgrade_preserves_pilot_records(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "原试点库.db"
            password = secrets.token_urlsafe(16)
            with closing(connect(path)) as db, db:
                for name in ("schema.sql", "schema_v2.sql", "schema_v3.sql"):
                    db.executescript(Path(__file__).with_name(name).read_text(encoding="utf-8"))
                db.execute("PRAGMA user_version=3")
                db.execute("CREATE TABLE pilot_mode(version INTEGER)")
                db.execute("INSERT INTO pilot_mode VALUES(1)")
                db.execute("""INSERT INTO users(username,name,department,role,job_role,password_hash)
                              VALUES('duty','值班员','维保','staff','tech',?)""", (password_hash(password),))
                old = report(db, 1, {"title": "待检修", "category": "其他", "location": "大厅"})
            initialize(path)
            initialize(path)
            token = dispatch(path, "POST", "/api/login", body={
                "username": "duty", "password": password, "client": "mobile"})["token"]
            state = dispatch(path, "GET", "/api/state", token)
            self.assertEqual(state["materials"], [])
            self.assertEqual(state["shows"], [])
            self.assertEqual(state["show_teams"], [])
            self.assertEqual(len(state["tickets"]), 1)
            item = state["tickets"][0]
            self.assertEqual((item["id"], item["source"], item["callback"]), (old, "staff", None))
            self.assertEqual(item["events"][0]["note"], "待检修")
            with closing(connect(path)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM users").fetchone()[0], 1)
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 5)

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
                self.assertFalse(httpd.practice)
                with self.assertRaises(Problem):
                    dispatch(path, "POST", "/api/login", body={
                        "username": "admin", "password": "123456", "client": "web"})
                login = dispatch(path, "POST", "/api/login", body={
                    "username": "admin", "password": first, "client": "mobile"})
                data = dispatch(path, "GET", "/api/state", login["token"])
                for key in ("materials", "requests", "workers", "tickets", "reminders", "reviews", "shows", "show_teams"):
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
