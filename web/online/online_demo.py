"""在当前标签页的虚拟文件系统中复用本地版的业务逻辑和权限检查。"""

import base64
import json

import app
from app import Problem, dispatch, initialize

DATABASE = "/venue/session.db"
def boot(keys):
    cached = dict(json.loads(keys))
    pending = list(cached)
    fallback = app.password_hash

    def sample_hash(password, salt=None):
        if password == "123456":
            if salt is None and pending:
                salt = pending.pop()
            if salt in cached:
                return salt + "." + cached[salt]
        return fallback(password, salt)

    app.password_hash = sample_hash
    initialize(DATABASE)
    return handle


def handle(method, route, token, raw):
    try:
        if route in ("/api/password", "/api/accounts") or route.startswith("/api/accounts/"):
            raise Problem("演练账号仅供本次体验，不能修改", 403)
        if len(raw) > 1536 * 1024:
            raise Problem("提交内容过长", 413)
        body = json.loads(raw)
        if not isinstance(body, dict):
            raise Problem("请输入有效的内容")
        response = dispatch(DATABASE, method, route, token, body)
        status = 200
    except Problem as exc:
        response = {"error": str(exc)}
        status = exc.status
    if isinstance(response, bytes):
        return json.dumps(dict(status=status, photo=True, content=base64.b64encode(response).decode()))
    content = json.dumps(response, ensure_ascii=False, separators=(",", ":"))
    return json.dumps(dict(status=status, content=content), ensure_ascii=False)
