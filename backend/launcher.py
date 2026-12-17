"""仅管理本项目的演示实例。停止请求通过本地文件传递，无远程关停接口。"""
import argparse
import http.client
import json
import os
import sqlite3
import sys
import time
import webbrowser

from server import create_server, local_ips, DATABASE


PORT = 8765
ADDRESS = f"http://127.0.0.1:{PORT}/"
CONTROL = DATABASE.parent / "demo.control"


def running():
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=1)
    try:
        conn.request("GET", "/api/health")
        response = conn.getresponse()
        return (response.status == 200
                and response.getheader("Server", "").startswith("Yonglian/")
                and json.loads(response.read(256)).get("ok") is True)
    except (OSError, ValueError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def stop():
    if not running():
        print("当前没有运行中的永联文体演示服务。")
        return
    CONTROL.write_text("stop", encoding="ascii")
    for _ in range(35):
        time.sleep(0.12)
        if not running():
            print("服务已停止，数据已保留。")
            return
    raise RuntimeError("如使用 server.py 手动启动，请在对应窗口按 Ctrl+C。")


def serve(show_browser):
    existing = running()
    server = None if existing else create_server("0.0.0.0", PORT, DATABASE, notify=True)
    try:
        print("永联文体  |  场馆管理端  " + ADDRESS)
        for ip in local_ips():
            print(f"          |  手机端地址  http://{ip}:{PORT}/mobile/")
        print(f"          |  同屏演练    {ADDRESS}rehearsal.html")
        print(f"          |  数据文件    {DATABASE}")
        if existing:
            if show_browser:
                webbrowser.open(ADDRESS)
            print("演示服务已启动，无需重复运行。")
            return
        print("保持电脑唤醒。可按 Ctrl+C 或双击「停止演示.cmd」停止服务。", flush=True)
        instance = f"running-{os.getpid()}"
        CONTROL.write_text(instance, encoding="ascii")
        server.timeout = 0.6
        if show_browser:
            webbrowser.open(ADDRESS)
        while CONTROL.read_text(encoding="ascii") == instance:
            server.handle_request()
    finally:
        if server:
            server.server_close()
            print("服务已停止。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--stop", action="store_true")
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    try:
        if args.stop:
            stop()
        else:
            serve(args.open)
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError, sqlite3.Error) as exc:
        print(f"操作未完成，请检查 8765 端口及数据库。{exc}", file=sys.stderr)
        sys.exit(1)
