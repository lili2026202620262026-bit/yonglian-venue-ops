"""在随机回环端口启动独立演练，沿用真实接口、登录校验与数据库事务。"""

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
import webbrowser

from server import create_server


def main():
    parser = argparse.ArgumentParser(description="仅本机可见的临时演练库")
    parser.add_argument("--no-browser", action="store_true", help="仅打印演练链接")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="venue-demo-") as tmp:
        with create_server("127.0.0.1", 0, Path(tmp) / "practice.db") as server:
            server.practice = True
            url = f"http://127.0.0.1:{server.server_port}/rehearsal.html"
            print(f"三岗位演练  {url}", flush=True)
            print("独立合成数据。按 Ctrl+C 结束并清除本次临时库。", flush=True)
            if not args.no_browser:
                webbrowser.open(url)
            server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("演练已结束。")
