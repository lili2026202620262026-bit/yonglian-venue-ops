"""永联文体 API。写操作（含身份校验）在同一个 SQLite 事务中完成。"""

import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from common import Problem, field, positive, now
from inventory import create_request, decide, inventory, receive
from migrate import upgrade
from reminders import reminders
from suggestions import suggest
from tickets import advance, callback, edit_worker, get_photo, list_tickets, report, staff_profiles
from intake import draft
from theatre import create_show, record_show, require_started, theatre_state


def connect(path):
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def reserve_database(path):
    """同一数据库只允许一个服务进程或重置脚本。进程退出后操作系统自动解锁。"""
    path = Path(path).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    # 在独立的空文件上保留 SQLite 独占锁，不影响业务库中的并发读写。
    guard = sqlite3.connect(str(path) + ".lock", timeout=0, check_same_thread=False)
    try:
        guard.execute("BEGIN EXCLUSIVE")
    except sqlite3.OperationalError as exc:
        guard.close()
        raise RuntimeError("数据库正在使用中，请先停止永联文体服务") from exc
    return guard


def initialize(path):
    from seed import populate, theatre_examples

    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with closing(connect(path)) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version > 5:
            raise RuntimeError("当前服务版本过低，请使用与数据库匹配的程序")
        if version < 5:
            parts = [f"schema_v{n}.sql" for n in range(max(3, version + 1), 6)]
            if version < 2:
                parts = ["schema.sql", "schema_v2.sql"] + parts
            changes = "\n".join(Path(__file__).with_name(p).read_text(encoding="utf-8") for p in parts)
            db.executescript("BEGIN IMMEDIATE;\n" + changes)
            if version < 2:
                if not db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                    populate(db, password_hash)
                upgrade(db, password_hash)
            pilot = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pilot_mode'").fetchone()
            if version < 3 and not pilot:
                # 仅为演示库中原有的合成档案开放第二个员工账号，不覆盖任何已有凭据。
                db.execute("""UPDATE OR IGNORE users SET username='staff2',password_hash=?
                              WHERE id=3 AND name='周雨桐' AND username IS NULL AND password_hash IS NULL
                              AND job_role='staff'""", (password_hash("123456"),))
            if not pilot:
                theatre_examples(db)
            db.execute("PRAGMA user_version=5")


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 300_000)
    return salt + "." + key.hex()


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def login(db, body):
    client = body.get("client")
    if client not in ("web", "mobile"):
        raise Problem("请选择登录端")
    row = db.execute(
        """SELECT id,name,username,job_role role,department,password_hash FROM users
           WHERE username=? AND enabled=1 AND password_hash IS NOT NULL AND job_role IS NOT NULL""",
        (field(body, "username", "账号", 50),)
    ).fetchone()
    password = body.get("password")
    if (not row or not row["password_hash"] or not isinstance(password, str)
            or not hmac.compare_digest(
                row["password_hash"], password_hash(password, row["password_hash"].split(".")[0])
            )):
        raise Problem("账号或密码错误", 401)
    user = dict(row)
    del user["password_hash"]
    if client == "web" and user["role"] != "admin":
        raise Problem("管理网页仅限仓管登录，请使用移动端", 403)
    token = secrets.token_urlsafe(32)
    seconds = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires <= ?", (seconds,))
    db.execute("INSERT INTO sessions VALUES(?,?,?,?)",
               (digest(token), user["id"], client, seconds + 86400))
    return {"token": token, "user": user}


def authenticate(db, token):
    row = db.execute("""
        SELECT u.id, u.name, u.username, u.job_role role, u.department, s.client
        FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.digest=? AND s.expires > ? AND u.enabled=1 AND u.username IS NOT NULL
              AND u.password_hash IS NOT NULL AND u.job_role IS NOT NULL
    """, (digest(token), int(time.time()))).fetchone()
    if not row:
        raise Problem("登录已失效，请重新登录", 401)
    user = dict(row)
    return user, user.pop("client")


def state(db, user):
    def rows(sql, params=()):
        return [dict(row) for row in db.execute(sql, params)]

    requests = rows("""
        SELECT r.id, r.user_id, u.name user_name, u.department, r.purpose, r.status,
               r.created_at, r.decided_at, a.name decided_by, r.comment
        FROM requests r JOIN users u ON u.id=r.user_id
        LEFT JOIN users a ON a.id=r.decided_by
        WHERE ?='admin' OR r.user_id=? ORDER BY r.created_at DESC, r.id DESC
    """, (user["role"], user["id"]))
    groups = {r["id"]: [] for r in requests}
    for item in db.execute("SELECT * FROM request_items ORDER BY rowid"):
        if item["request_id"] in groups:
            groups[item["request_id"]].append(
                {"material_id": item["material_id"], "qty": item["qty"]}
            )
    for r in requests:
        r["items"] = groups[r["id"]]

    reviews = rows("""
        SELECT r.id, r.user_id, u.name user_name,
               'repair' type,
               repair_id target_id, overall, score2, score3,
               score4, comment, created_at
        FROM reviews r JOIN users u ON u.id=r.user_id WHERE repair_id IS NOT NULL
        ORDER BY created_at DESC, r.id DESC
    """)
    for r in reviews:
        r["scores"] = [r.pop(k) for k in ("overall", "score2", "score3", "score4")]
    return {
        "user": user,
        **inventory(db),
        **theatre_state(db),
        "requests": requests,
        "workers": staff_profiles(db),
        "repairs": rows("""
            SELECT r.id,r.worker_id,r.title,r.location,r.date,r.cost_cents/100.0 cost,r.note,
                   r.feedback_id,u.name user_name,t.id ticket_id,r.category
            FROM repairs r JOIN users u ON u.id=r.user_id LEFT JOIN tickets t ON t.repair_id=r.id
            ORDER BY r.date DESC,r.id DESC
        """),
        "reviews": reviews,
        "tickets": list_tickets(db, user),
        "reminders": reminders(db, user),
    }


def add_review(db, uid, body):
    kind = body.get("type")
    if kind not in ("repair", "show"):
        raise Problem("评价类型无效")
    target = positive(body.get("target_id"), "评价对象")
    scores = body.get("scores")
    if (not isinstance(scores, list) or len(scores) != 4 or
            any(type(s) is not int or not 1 <= s <= 5 for s in scores)):
        raise Problem("请为四个维度分别打 1 到 5 分")
    comment = field(body, "comment", "评价内容", optional=True)
    if kind == "show":
        require_started(db, target)
    elif not db.execute("SELECT 1 FROM repairs WHERE id=?", (target,)).fetchone():
        raise Problem("未找到对应的维修记录", 404)
    column = "show_id" if kind == "show" else "repair_id"
    if db.execute(f"SELECT 1 FROM reviews WHERE user_id=? AND {column}=?", (uid, target)).fetchone():
        raise Problem("您已评价过本次记录", 409)
    return db.execute(f"""INSERT INTO reviews(user_id,{column},overall,score2,score3,score4,comment,created_at)
                          VALUES(?,?,?,?,?,?,?,?)""", (uid, target, *scores, comment, now())).lastrowid


def get_data(db, route, user, client):
    if route == "/api/accounts":
        if client != "mobile" or user["role"] != "admin":
            raise Problem("仅手机端仓管可查看账号", 403)
        from accounts import list_accounts
        return {"accounts": list_accounts(db)}
    if route == "/api/state":
        return state(db, user)
    if route == "/api/reminders":
        return {"reminders": reminders(db, user)}
    picture = re.fullmatch(r"/api/photos/([0-9]{1,19})", route)
    if picture:
        return get_photo(db, user, positive(int(picture[1]), "照片编号"))
    lookup = re.fullmatch(r"/api/tickets/([0-9]{1,19})/suggestions", route)
    if lookup:
        tid = positive(int(lookup[1]), "工单编号")
        ticket = db.execute("SELECT * FROM tickets WHERE id=? AND (?<>'staff' OR reporter_id=?)",
                            (tid, user["role"], user["id"])).fetchone()
        if not ticket:
            raise Problem("未找到该工单", 404)
        return suggest(db, ticket)
    raise Problem("接口不存在", 404)


def write_data(db, route, user, client, body):
    uid, role = user["id"], user["role"]
    decision = re.fullmatch(r"/api/requests/([0-9]{1,19})/decision", route)
    if (decision or route == "/api/stock") and role != "admin":
        raise Problem("仅仓库管理员可执行此操作", 403)
    if decision:
        return decide(db, uid, body, positive(int(decision[1]), "申请编号"))
    if client != "mobile":
        raise Problem("管理网页仅支持审批和查看汇总", 403)
    if route == "/api/password":
        from accounts import change_password
        return change_password(db, uid, body, password_hash)
    account = re.fullmatch(r"/api/accounts/([0-9]{1,19})", route)
    if account or route == "/api/accounts":
        if role != "admin":
            raise Problem("仅手机端仓管可管理账号", 403)
        from accounts import manage
        aid = positive(int(account[1]), "账号编号") if account else None
        return manage(db, uid, body, password_hash, aid)
    if route == "/api/stock":
        return receive(db, uid, body)
    if route == "/api/requests":
        return create_request(db, uid, body)
    if route == "/api/tickets":
        return report(db, uid, body)
    reply = re.fullmatch(r"/api/tickets/([0-9]{1,19})/callback", route)
    if reply:
        return callback(db, uid, body, positive(int(reply[1]), "工单编号"))
    if route == "/api/reviews":
        return add_review(db, uid, body)
    if route == "/api/shows":
        if role != "admin":
            raise Problem("仅管理员可新建演出场次", 403)
        return create_show(db, uid, body)
    record = re.fullmatch(r"/api/shows/([0-9]{1,19})/records", route)
    if record:
        return record_show(db, user, positive(int(record[1]), "演出场次"), body)
    progress = re.fullmatch(r"/api/tickets/([0-9]{1,19})/advance", route)
    skills = re.fullmatch(r"/api/workers/([0-9]{1,19})/skills", route)
    if progress or skills or route == "/api/workers":
        if role != "tech":
            raise Problem("仅设备维保员可推进工单或维护外协人员档案", 403)
        if progress:
            return advance(db, uid, body, positive(int(progress[1]), "工单编号"))
        wid = positive(int(skills[1]), "外协人员编号") if skills else None
        return edit_worker(db, body, wid)
    raise Problem("接口不存在", 404)


def dispatch(path, method, route, token="", body=None):
    # 草稿包含反馈原文，使用 POST 避免进入 URL 和访问日志，但无需占用写锁。
    preview = method == "POST" and route == "/api/intake"
    write = method == "POST" and not preview
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        if write and route == "/api/login":
            return login(db, body)
        user, client = authenticate(db, token)
        if preview:
            if client != "mobile":
                raise Problem("仅手机端可整理报修草稿", 403)
            return draft(db, user, body)
        if method == "GET":
            return get_data(db, route, user, client)
        if write and route == "/api/logout":
            db.execute("DELETE FROM sessions WHERE digest=?", (digest(token),))
            return {"ok": True}
        if write:
            return {"id": write_data(db, route, user, client, body)}
        raise Problem("接口不存在", 404)
