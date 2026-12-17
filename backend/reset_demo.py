"""停止服务后运行 python backend/reset_demo.py --confirm，先备份再恢复演示数据。"""

import argparse
import socket
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from app import connect, initialize, reserve_database
from server import DATABASE


def check_port(port):
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("0.0.0.0", port))
    except OSError as exc:
        raise RuntimeError(f"端口 {port} 正在使用，请先停止服务") from exc


def verify(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise RuntimeError("数据库完整性检查失败")
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise RuntimeError("数据库关联检查失败")


def check_progress(status, remaining, total):
    if status in (5, 6):  # SQLITE_BUSY、SQLITE_LOCKED，兼容 Python 3.9
        raise RuntimeError("数据库正被其他程序使用，已取消操作")


def reset(database, port=8765):
    """仅在检查通过且原始备份成功后，使用 SQLite 备份接口原子写入新数据。"""
    path = Path(database)
    if not path.is_file() or path.is_symlink():
        raise RuntimeError("未找到普通数据库文件，请先启动一次服务")
    check_port(port)
    with closing(reserve_database(path)), closing(connect(path)) as live:
        tables = {row[0] for row in live.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "pilot_mode" in tables:
            raise RuntimeError("试点库不能重置为演示数据")
        required = {"users", "materials", "requests", "repairs", "shows", "reviews", "feedback"}
        if not required.issubset(tables):
            raise RuntimeError("未识别到永联文体数据库，已取消操作")
        folder = path.parent / "backups"
        folder.mkdir(exist_ok=True)
        backup = folder / f"{path.stem}-{datetime.now():%Y%m%d-%H%M%S-%f}.db"
        backup.touch(exist_ok=False)
        # SQLite Backup API 会读取已提交但仍在 WAL 中的记录。禁止直接复制或删除数据库文件。
        with closing(connect(backup)) as saved:
            live.backup(saved, progress=check_progress)
            verify(saved)
        print(f"原数据已备份至 {backup}", flush=True)
        with TemporaryDirectory(dir=path.parent) as tmp:
            fresh_path = Path(tmp) / "demo.db"
            initialize(fresh_path)
            with closing(connect(fresh_path)) as fresh:
                verify(fresh)
                fresh.backup(live, progress=check_progress)
        live.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        verify(live)
    return backup


def main():
    parser = argparse.ArgumentParser(description="备份并恢复永联文体演示数据库")
    parser.add_argument("--confirm", action="store_true", help="确认备份并替换默认数据库内容")
    args = parser.parse_args()
    print(f"目标数据库为 {DATABASE}")
    if not args.confirm:
        print("尚未修改数据。请先停止服务。确认将当前数据备份后恢复为演示样例，请运行")
        print("python backend/reset_demo.py --confirm")
        return
    try:
        reset(DATABASE)
    except (RuntimeError, OSError, sqlite3.Error) as exc:
        raise SystemExit(f"重置未完成，{exc}")
    print("演示数据已恢复。重新启动服务后，请在各设备重新登录。")


if __name__ == "__main__":
    main()
