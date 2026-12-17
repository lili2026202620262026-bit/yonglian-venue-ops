"""岗位开通、停用和密码管理。在调用方事务中修改会话与未结工单。"""
import hmac
import re

from common import Problem, field, now
from tickets import event


def list_accounts(db):
    return [dict(u, enabled=bool(u["enabled"])) for u in db.execute("""
        SELECT id,username,name,department,job_role role,enabled FROM users
        WHERE username IS NOT NULL AND password_hash IS NOT NULL ORDER BY id DESC
    """)]


def new_hash(body, password_hash):
    value = body.get("password")
    if (not isinstance(value, str) or not 8 <= len(value) <= 64
            or not value.strip() or "\0" in value):
        raise Problem("新密码须为 8 至 64 位，不能全为空格")
    return password_hash(value)


def change_password(db, uid, body, password_hash):
    old = body.get("old_password")
    saved = db.execute("SELECT password_hash FROM users WHERE id=?", (uid,)).fetchone()[0]
    if not isinstance(old, str) or not hmac.compare_digest(password_hash(old, saved.split(".")[0]), saved):
        raise Problem("当前密码不正确")
    if old == body.get("password"):
        raise Problem("新密码不能与旧密码相同")
    db.execute("UPDATE users SET password_hash=? WHERE id=?", (new_hash(body, password_hash), uid))
    db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    return uid


def transfer(db, operator, source):
    other = db.execute("""
        SELECT id,name FROM users WHERE enabled=1 AND job_role='tech' AND id<>?
        AND username IS NOT NULL AND password_hash IS NOT NULL ORDER BY username='tech' DESC,id LIMIT 1
    """, (source,)).fetchone()
    if not other:
        raise Problem("请先开通或启用另一位维保员，再停用此账号", 409)
    at = now()
    rows = db.execute("SELECT id FROM tickets WHERE owner_id=? AND status<>'closed'", (source,)).fetchall()
    for row in rows:
        db.execute("UPDATE tickets SET owner_id=?,updated_at=? WHERE id=?", (other["id"], at, row["id"]))
        event(db, row["id"], operator, "follow", "原账号已停用，工单交由" + other["name"] + "继续跟进", at)


def manage(db, uid, body, password_hash, account_id=None):
    if account_id is None:
        username = field(body, "username", "登录账号", 32)
        if not re.fullmatch(r"[a-zA-Z0-9_-]{3,32}", username):
            raise Problem("请用 3 至 32 位英文字母、数字、下划线或短横线设置账号")
        if db.execute("SELECT 1 FROM users WHERE username=? COLLATE NOCASE", (username,)).fetchone():
            raise Problem("登录账号已存在", 409)
        role = field(body, "role", "岗位", 10)
        if role not in ("staff", "admin", "tech"):
            raise Problem("无效的岗位")
        return db.execute("""
            INSERT INTO users(username,name,department,role,job_role,password_hash)
            VALUES(?,?,?,?,?,?)
        """, (username, field(body, "name", "姓名", 30), field(body, "department", "部门", 30),
              "admin" if role == "admin" else "staff", role, new_hash(body, password_hash))).lastrowid
    if account_id == uid:
        raise Problem("不可在此管理自己的账号，请使用修改密码功能", 403)
    user = db.execute("""
        SELECT job_role,enabled FROM users WHERE id=? AND username IS NOT NULL AND password_hash IS NOT NULL
    """, (account_id,)).fetchone()
    if not user:
        raise Problem("该账号不存在", 404)
    if set(body) == {"enabled"} and type(body["enabled"]) is bool:
        if bool(user["enabled"]) == body["enabled"]:
            raise Problem("状态已变化，请刷新账号列表", 409)
        if not body["enabled"] and user["job_role"] == "tech":
            transfer(db, uid, account_id)
        db.execute("UPDATE users SET enabled=? WHERE id=?", (int(body["enabled"]), account_id))
    elif set(body) == {"password"}:
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (new_hash(body, password_hash), account_id))
    else:
        raise Problem("每次只可重置密码或修改启用状态")
    db.execute("DELETE FROM sessions WHERE user_id=?", (account_id,))
    return account_id
