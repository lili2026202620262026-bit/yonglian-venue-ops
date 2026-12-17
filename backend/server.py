"""本地演示服务器。启动后管理网页和手机端与 API 同源，无需另启前端。"""

import argparse
import ipaddress
import json
import socket
import sqlite3
import threading
import traceback
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from app import Problem, dispatch, initialize, reserve_database


ROOT = Path(__file__).resolve().parent.parent
DATABASE = ROOT / "backend" / "data" / "yonglian.db"
STATIC = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
}


def local_ips():
    """优先给出默认出口，保留热点网卡供手动选择。UDP 查询路由不发送数据包。"""
    candidates = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
            udp.connect(("192.0.2.1", 9))
            candidates.append(udp.getsockname()[0])
    except OSError:
        pass
    # 热点离线时部分 Windows 主机名解析需数秒。即使没有 DNS，也先返回出口地址。
    extra = []
    def other_adapters():
        try:
            extra.extend(socket.gethostbyname_ex(socket.gethostname())[2])
        except OSError:
            pass
    lookup = threading.Thread(target=other_adapters, daemon=True)
    lookup.start()
    lookup.join(0.4)
    candidates.extend(extra)
    ips = []
    for address in dict.fromkeys(candidates):
        ip = ipaddress.IPv4Address(address)
        if not (ip.is_loopback or ip.is_link_local or ip.is_unspecified):
            ips.append(address)
    return ips


class Handler(BaseHTTPRequestHandler):
    server_version = "Yonglian/2"
    sys_version = ""
    timeout = 12

    def reply(self, status, content, content_type="application/json; charset=utf-8"):
        if not isinstance(content, bytes):
            content = json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    def static_file(self, route):
        if route == "/mobile":
            self.send_response(302)
            self.send_header("Location", "/mobile/")
            self.end_headers()
            return
        if route.startswith("/mobile/"):
            base, name = ROOT / "mobile" / "www", route[len("/mobile/"):]
        else:
            base, name = ROOT / "web", route[1:]
        if "\\" in name or ":" in name or "\0" in name or ".." in name.split("/"):
            raise Problem("无效的路径", 400)
        try:
            file = (base / (name or "index.html")).resolve()
            mime = STATIC.get(file.suffix.lower())
            if not (mime and file.is_relative_to(base) and file.is_file()):
                raise Problem("页面不存在", 404)
            self.reply(200, file.read_bytes(), mime)
        except OSError:
            raise Problem("文件暂不可用", 404)

    def read_body(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            # 压缩后的 1 MiB JPEG 使用 Base64 后约占 1.34 MiB。
            if not 0 <= size <= 1536 * 1024:
                raise Problem("提交内容过长", 413)
            if not size:
                return {}
            data = json.loads(self.rfile.read(size).decode("utf-8-sig"))
            if not isinstance(data, dict):
                raise ValueError
            # 排除非法代理字符，防止数据库写入失败。
            json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
            return data
        except (ValueError, RecursionError):
            raise Problem("请提交有效的 JSON 对象")

    def handle_request(self):
        try:
            route = unquote(urlsplit(self.path).path)
            method = "GET" if self.command == "HEAD" else self.command
            if method == "GET":
                if route == "/api/health":
                    return self.reply(200, {"ok": True})
                if route == "/runtime.js":
                    flags = b"window.YL_DEMO=" + (b"true;" if self.server.demo else b"false;")
                    if self.server.demo and self.server.practice:
                        flags += b"window.YL_PRACTICE=true;"
                    return self.reply(200, flags, "text/javascript; charset=utf-8")
                if route == "/api/network":
                    return self.reply(200, {"ips": local_ips(), "port": self.server.server_port})
                if not route.startswith("/api/"):
                    return self.static_file(route)
            auth = self.headers.get("Authorization", "")
            token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
            body = self.read_body() if method == "POST" else {}
            result = dispatch(self.server.database, method, route, token, body)
            if isinstance(result, bytes):
                return self.reply(200, result, "image/jpeg")
            self.reply(200, result)
        except Problem as exc:
            self.reply(exc.status, {"error": str(exc)})
        except (ConnectionError, TimeoutError):
            return
        except sqlite3.OperationalError:
            traceback.print_exc()
            self.reply(503, {"error": "数据库暂不可用，请稍后再试"})
        except Exception:
            traceback.print_exc()
            self.reply(500, {"error": "服务异常，请检查服务器日志"})

    do_GET = do_HEAD = do_POST = handle_request

    def log_request(self, code="-", size="-"):
        if code != 200 or self.command == "POST":
            super().log_request(code, size)


class AppServer(ThreadingHTTPServer):
    # 关闭时等待进行中的请求提交后再释放数据库锁。
    daemon_threads = False
    guard = None
    stop_notifications = None
    practice = False

    def server_close(self):
        if self.stop_notifications is not None:
            self.stop_notifications.set()
            self.stop_notifications = None
        super().server_close()
        if self.guard is not None:
            self.guard.close()
            self.guard = None


def create_server(host, port, database, *, notify=False):
    httpd = AppServer((host, port), Handler)
    try:
        httpd.database = database
        httpd.guard = reserve_database(database)
        initialize(database)
        with closing(sqlite3.connect(database)) as db:
            httpd.demo = not db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='pilot_mode'"
            ).fetchone()
        if notify:
            import wecom
            httpd.stop_notifications = wecom.start(database)
    except BaseException:
        httpd.server_close()
        raise
    return httpd


def main():
    parser = argparse.ArgumentParser(description="永联文体演示服务")
    parser.add_argument("--host", default="0.0.0.0", help="默认允许局域网连接")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=DATABASE, help="SQLite 数据库路径")
    args = parser.parse_args()
    with create_server(args.host, args.port, args.db, notify=True) as httpd:
        port = httpd.server_port
        print(f"永联文体  |  场馆管理端  http://{args.host if args.host != '0.0.0.0' else '127.0.0.1'}:{port}/")
        for ip in local_ips() if args.host == "0.0.0.0" else [args.host]:
            print(f"          |  手机端  http://{ip}:{port}/mobile/")
        print(f"数据文件  |  {args.db.resolve()}\n按 Ctrl+C 停止服务", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n服务已停止")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, sqlite3.Error) as exc:
        raise SystemExit(f"启动失败，检查端口与数据库是否已被占用。{exc}")
