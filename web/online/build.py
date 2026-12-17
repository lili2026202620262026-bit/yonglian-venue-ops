"""生成可放在任意 URL 前缀下的纯静态演练站。仅打包指定的公开源码。"""

import argparse
import gzip
import hashlib
import json
import shutil
import tarfile
import urllib.request
import zipfile
from pathlib import Path

from frames import build_frames

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
VERSION = "0.28.3"
ARCHIVE = "pyodide-" + VERSION + ".tgz"
ASSETS = {
    ARCHIVE: (
        "https://registry.npmjs.org/pyodide/-/" + ARCHIVE,
        "bc3accb122c2c5d840b26ce56b100a21ab94aea4fe387a5b5c072ec6a88b7a62"),
    "LICENSE-pyodide.txt": (
        "https://raw.githubusercontent.com/pyodide/pyodide/0.28.3/LICENSE",
        "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5"),
    "LICENSE-CPython.txt": (
        "https://raw.githubusercontent.com/python/cpython/v3.13.2/LICENSE",
        "78b12c3a81360b357002334f0e70ea0e92eebf7a9b358805c03c48484945f3bb"),
    "LICENSE-OpenSSL.txt": (
        "https://raw.githubusercontent.com/openssl/openssl/OpenSSL_1_1_1w/LICENSE",
        "c32913b33252e71190af2066f08115c69bc9fddadf3bf29296e20c835389841c"),
}
BACKEND = (
    "app.py", "common.py", "inventory.py", "migrate.py", "reminders.py",
    "suggestions.py", "tickets.py", "intake.py", "triage_model.py", "theatre.py",
    "seed.py", "schema.sql", "schema_v2.sql", "schema_v3.sql", "schema_v4.sql",
    "schema_v5.sql",
)


def checked(cache, name, url, digest):
    target = cache / name
    if target.exists():
        data = target.read_bytes()
    else:
        print("Downloading", name, flush=True)
        with urllib.request.urlopen(url, timeout=120) as res:
            data = res.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"文件校验失败 {name}")
    if not target.exists():
        target.write_bytes(data)
    return data


def runtime(cache, dest):
    dest.mkdir(exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    for name, (url, digest) in ASSETS.items():
        data = checked(cache, name, url, digest)
        if name != ARCHIVE:
            (dest / name).write_bytes(data)
    with tarfile.open(cache / ARCHIVE) as archive:
        for name in ("pyodide.js", "pyodide.asm.js", "pyodide-lock.json", "python_stdlib.zip"):
            (dest / name).write_bytes(archive.extractfile("package/" + name).read())
        wasm = archive.extractfile("package/pyodide.asm.wasm").read()
        (dest / "pyodide.asm.wasm.bin").write_bytes(gzip.compress(wasm, compresslevel=6, mtime=0))

    # 官方版本自带的锁文件固定扩展版本和每个文件的 SHA-256。
    packages = json.loads((dest / "pyodide-lock.json").read_bytes())["packages"]
    for key in ("sqlite3", "hashlib", "libopenssl"):
        item = packages[key]
        name = item["file_name"]
        url = "https://cdn.jsdelivr.net/pyodide/v" + VERSION + "/full/" + name
        (dest / name).write_bytes(checked(cache, name, url, item["sha256"]))


def bundle(out):
    with zipfile.ZipFile(out / "venue.zip", "w") as dest:
        def add(file, name):
            info = zipfile.ZipInfo(name)
            source = file.read_bytes()
            if file.suffix != ".jpg":
                source = source.replace(b"\r\n", b"\n")
            dest.writestr(info, source, compress_type=zipfile.ZIP_DEFLATED)
        for filename in BACKEND:
            add(ROOT / "backend" / filename, "backend/" + filename)
        add(HERE / "online_demo.py", "backend/online_demo.py")
        for sample in ("done", "fault", "stock"):
            name = f"mobile/www/samples/{sample}.jpg"
            add(ROOT / name, name)


def build(out, cache):
    if out.exists() and any(out.iterdir()):
        raise ValueError("请选择新目录，避免将无关文件发布到演练站")
    out.mkdir(parents=True, exist_ok=True)
    runtime(cache, out / "runtime")
    bundle(out)
    build_frames(ROOT, out)
    for name in ("index.html", "desk.css", "desk.js", "engine.js", "worker.js"):
        shutil.copyfile(HERE / name, out / name)
    (out / ".nojekyll").touch()
    (out / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    print("Built", out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--cache", type=Path, default=Path.home() / ".cache" / "yonglian-pyodide")
    args = parser.parse_args()
    build(args.out.resolve(), args.cache.resolve())
