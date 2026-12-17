"""创建独立试点库。初始仅有仓管和维保两个账号，没有示例业务或默认密码。"""

import argparse
import getpass
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from app import connect, password_hash
from server import create_server, local_ips

ROOT = Path(__file__).resolve().parent
PILOT = ROOT / "data" / "pilot.db"


def initialize_pilot(path, admin_password, tech_password):
    if admin_password == tech_password:
        raise ValueError("两个账号请使用不同的密码")
    for passwd in (admin_password, tech_password):
        if not 10 <= len(passwd) <= 64 or passwd.isspace() or "\0" in passwd:
            raise ValueError("请使用 10 到 64 位非空密码")
    schema = "\n".join((ROOT / part).read_text(encoding="utf-8")
                       for part in ("schema.sql", "schema_v2.sql", "schema_v3.sql", "schema_v4.sql", "schema_v5.sql"))
    path.parent.mkdir(parents=True, exist_ok=True)
    # 排他创建，任何已有文件均不覆盖。
    path.touch(exist_ok=False)
    with closing(connect(path)) as db, db:
        db.executescript("BEGIN IMMEDIATE;\n" + schema + "\nCREATE TABLE pilot_mode (version INTEGER);")
        db.execute("INSERT INTO pilot_mode VALUES (1)")
        db.executemany("""
            INSERT INTO users(username, name, department, role, job_role, password_hash)
            VALUES (?,?,?,?,?,?)""", [
                ("admin", "仓管负责人", "物资仓库", "admin", "admin", password_hash(admin_password)),
                ("tech", "值班维保员", "设备维保组", "staff", "tech", password_hash(tech_password)),
            ])
        db.execute("PRAGMA user_version=5")


def run_pilot(path, host, port):
    if not path.is_file():
        raise ValueError("请先运行 python backend/init_pilot.py 完成初始化")
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='pilot_mode' AND type='table'").fetchone():
            raise ValueError("未识别到试点库，已停止启动")
    with create_server(host, port, path, notify=True) as server:
        print(f"试点库  {path}")
        for address in (["127.0.0.1"] + local_ips() if host == "0.0.0.0" else [host]):
            print(f"网页  http://{address}:{port}/    手机  http://{address}:{port}/mobile/")
        print("按 Ctrl+C 停止服务", flush=True)
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser(description="独立试点环境")
    parser.add_argument("--serve", action="store_true", help="运行已初始化的试点库")
    parser.add_argument("--lan", action="store_true", help="允许可信局域网访问，使用明文 HTTP")
    args = parser.parse_args()
    if args.serve:
        return run_pilot(PILOT, "0.0.0.0" if args.lan else "127.0.0.1", 8766)
    if PILOT.exists():
        raise ValueError("试点库已存在，保留原文件。请使用 --serve 启动")
    if not sys.stdin.isatty():
        raise ValueError("请在交互式终端初始化，密码不通过命令行传入")
    print("设置两个不同的 10 至 64 位密码。输入时不会显示。")

    def password(label):
        value = getpass.getpass(label + " 的初始密码  ")
        if value != getpass.getpass("再次输入确认  "):
            raise ValueError("两次密码不一致，未创建数据库")
        return value

    initialize_pilot(PILOT, password("仓管 admin"), password("维保 tech"))
    print("试点库已创建。请执行 python backend/init_pilot.py --serve")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("已停止")
    except (OSError, sqlite3.Error, ValueError, RuntimeError) as err:
        raise SystemExit(f"操作未完成，{err}")
