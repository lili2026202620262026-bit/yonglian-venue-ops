"""可选的企微群机器人。仅使用固定模板及数字编号，不转发待办原文。"""

import json
import re
import sqlite3
import threading
import time
from contextlib import closing
from http.client import HTTPException, HTTPSConnection
from os import getenv

import app
from reminders import STAGES


HOST = "qyapi.weixin.qq.com"
PREFIX = f"https://{HOST}/cgi-bin/webhook/send?key="
HOOK = re.compile(re.escape(PREFIX) + r"[A-Za-z0-9_-]{1,128}")
VARIABLES = {"tech": "YL_WECOM_TECH", "admin": "YL_WECOM_STOCK"}
STOCK = {"request": "领用待审批", "low": "低库存", "stale": "积压"}
POLL_SECONDS = 3
MIN_GAP = 10
MAX_IDS = 12


def _configured():
    hooks = {}
    for role, name in VARIABLES.items():
        url = getenv(name)
        if not url:
            continue
        if not HOOK.fullmatch(url):
            print(f"企微提醒未启用，请检查 {name} 的地址格式。")
            continue
        hooks[role] = url
    if len(hooks) == 2 and hooks["tech"] == hooks["admin"]:
        print("企微提醒未启用，请分别配置维保群和仓库群机器人。")
        return {}
    return hooks


def _post(url, content):
    """仅接受指定 HTTPS 主机，不跟随重定向。异常或返回体不可写入日志。"""
    if not HOOK.fullmatch(url):
        return False
    data = json.dumps({"msgtype": "text", "text": {"content": content}}, ensure_ascii=False).encode()
    try:
        with closing(HTTPSConnection(HOST, timeout=4)) as conn:
            conn.request("POST", url[len("https://" + HOST):], data,
                         {"Content-Type": "application/json; charset=utf-8"})
            response = conn.getresponse()
            if response.status != 200:
                return False
            body = response.read(8193)
            if len(body) > 8192:
                return False
            result = json.loads(body)
            return (isinstance(result, dict) and type(result.get("errcode")) is int
                    and result["errcode"] == 0)
    except (OSError, HTTPException, ValueError, RecursionError):
        return False


def _events(db, role):
    """新报修只发一次。逾期工单按阶段、日期发送。仓库群只接收仓库类提醒。"""
    user = db.execute("""SELECT id FROM users WHERE job_role=? AND enabled=1 AND username IS NOT NULL
                         AND password_hash IS NOT NULL ORDER BY id LIMIT 1""", (role,)).fetchone()
    if not user:
        return
    for item in app.reminders(db, {"role": role, "id": user["id"]}):
        number, kind = item["target_id"], item["type"]
        if type(number) is not int or not 0 < number < 2**63:
            continue
        key, level = item["key"], item["level"]
        if level not in ("urgent", "todo"):
            continue
        if role == "tech" and kind == "ticket":
            match = re.fullmatch(rf"ticket-{number}-([a-z]+)-[0-9]{{8}}", key)
            if not match or match[1] not in STAGES:
                continue
            if level == "urgent":
                label = "已逾期 · " + STAGES[match[1]]
            elif match[1] == "reported":
                # A report at 23:59 stays new until the next day's 23:59 deadline.
                key, label = f"ticket-{number}-reported", "新报修 · 待提交"
            else:
                continue
        elif role == "admin" and kind in STOCK and re.fullmatch(rf"{kind}-{number}-[0-9]{{8}}", key):
            label = STOCK[kind]
        else:
            continue
        yield key + ":" + level, label, number


def _summary(role, events):
    groups = {}
    for label, number in events.values():
        groups.setdefault(label, []).append(number)
    lines = ["永联文体 · " + ("维保待办" if role == "tech" else "仓库待办")]
    remaining = MAX_IDS
    for label, numbers in groups.items():
        shown = numbers[:remaining]
        remaining -= len(shown)
        line = f"{label} {len(numbers)} 项"
        if shown:
            line += "，编号 " + "、".join(map(str, shown))
        lines.append(line)
    lines.append("请在永联文体工作台查看。")
    return "\n".join(lines)


def _prepare(db):
    # 仅在启用机器人后创建。库内不存地址、密钥、待办正文或 HTTP 响应。
    db.executescript("""
        CREATE TABLE IF NOT EXISTS wecom_sent (
            role TEXT, event TEXT, sent_at INTEGER, PRIMARY KEY(role,event)
        );
        CREATE TABLE IF NOT EXISTS wecom_rate (
            role TEXT PRIMARY KEY, next_at INTEGER NOT NULL, failures INTEGER NOT NULL
        );
    """)


def _deliver(db, role, url, stop):
    """每轮重新读取当前状态。失败后退避，已办结事项不会作为历史积压重发。"""
    now = int(time.time())
    with db:
        db.execute("BEGIN IMMEDIATE")
        rate = db.execute("SELECT * FROM wecom_rate WHERE role=?", (role,)).fetchone()
        if rate and now < rate["next_at"]:
            return
        seen = {row[0] for row in db.execute("SELECT event FROM wecom_sent WHERE role=?", (role,))}
        fresh = {key: (label, number) for key, label, number in _events(db, role) if key not in seen}
        if not fresh or stop.is_set():
            return
        failures = rate["failures"] if rate else 0
        # 短暂预留发送窗口后提交，等待网络期间不阻塞工单和审批写入。
        db.execute("INSERT OR REPLACE INTO wecom_rate VALUES(?,?,?)", (role, now + MIN_GAP, failures))
    if stop.is_set():
        return
    ok = _post(url, _summary(role, fresh))
    now = int(time.time())
    with db:
        if ok:
            db.executemany("INSERT OR IGNORE INTO wecom_sent VALUES(?,?,?)",
                           ((role, key, now) for key in fresh))
            db.execute("DELETE FROM wecom_sent WHERE sent_at<?", (now - 8 * 86400,))
            failures, delay = 0, MIN_GAP
        else:
            failures = min(7, failures + 1)
            delay = min(900, 15 * 2**(failures - 1))
        db.execute("UPDATE wecom_rate SET next_at=?, failures=? WHERE role=?", (now + delay, failures, role))


def start(database):
    """未配置时不启线程、不访问数据库。停服时调用返回事件的 set()。"""
    hooks = _configured()
    if not hooks:
        return None
    stop = threading.Event()

    def watch():
        while not stop.is_set():
            try:
                with closing(app.connect(database)) as db:
                    _prepare(db)
                    while not stop.is_set():
                        for role, url in hooks.items():
                            if stop.is_set():
                                return
                            _deliver(db, role, url, stop)
                        stop.wait(POLL_SECONDS)
            except sqlite3.Error:
                stop.wait(15)

    threading.Thread(target=watch, name="work-reminders", daemon=True).start()
    return stop
