"""维修工单、时间轴与外协档案。前端不能直接指定状态、操作人或动作时间。"""

import re
from collections import defaultdict

from common import Problem, amount, field, now, photo, positive, timestamp


STEPS = {
    "dispatch": ("reported", "dispatched"),
    "accept": ("dispatched", "accepted"),
    "arrive": ("accepted", "onsite"),
    "complete": ("onsite", "completed"),
    "settle": ("completed", "closed"),
}


def staff_profiles(db):
    skills = defaultdict(list)
    for entry in db.execute("SELECT worker_id,skill FROM worker_skills ORDER BY rowid"):
        skills[entry["worker_id"]].append(entry["skill"])
    return [dict(w, skills=skills[w["id"]]) for w in db.execute("SELECT * FROM workers ORDER BY id DESC")]


def find_worker(db, wid):
    worker = db.execute("SELECT * FROM workers WHERE id=?", (positive(wid, "外协人员编号"),)).fetchone()
    if not worker:
        raise Problem("未找到该外协人员", 404)
    return worker


def edit_worker(db, body, wid=None):
    skills = body.get("skills")
    if not isinstance(skills, list) or not 1 <= len(skills) <= 12:
        raise Problem("请选择 1 至 12 个维修类别")
    skills = list(dict.fromkeys(field({"skill": s}, "skill", "维修类别", 40) for s in skills))
    if wid is None:
        name = field(body, "name", "姓名", 40)
        phone = field(body, "phone", "联系电话", 25)
        if not re.fullmatch(r"[0-9+() -]+", phone) or sum(ch.isdigit() for ch in phone) < 5:
            raise Problem("请填写有效的联系电话")
        note = field(body, "note", "备注", optional=True)
        if db.execute("SELECT 1 FROM workers WHERE name=? AND phone=?", (name, phone)).fetchone():
            raise Problem("该外协人员已有档案，请直接选择", 409)
        wid = db.execute("INSERT INTO workers(name,category,phone,note) VALUES(?,?,?,?)",
                         (name, skills[0], phone, note)).lastrowid
    else:
        find_worker(db, wid)
        db.execute("UPDATE workers SET category=? WHERE id=?", (skills[0], wid))
        db.execute("DELETE FROM worker_skills WHERE worker_id=?", (wid,))
    db.executemany("INSERT INTO worker_skills VALUES(?,?)", [(wid, skill) for skill in skills])
    return wid


def list_tickets(db, user):
    tickets = [dict(row, events=[], callback=None) for row in db.execute("""
        SELECT t.id,t.title,t.location,t.category,t.description,t.photo_id,t.reporter_id,
               r.name reporter_name,o.name owner_name,t.status,t.created_at,t.updated_at,t.stage_at,
               t.external_no,t.worker_id,t.plan,t.scheduled_at,t.arrived_at,t.completed_at,
               t.done_photo_id,t.cost_cents/100.0 cost,t.repair_id,t.finance_note,t.closed_at,
               CASE WHEN m.ticket_id IS NULL THEN 'staff' ELSE 'member' END source
        FROM tickets t JOIN users r ON r.id=t.reporter_id JOIN users o ON o.id=t.owner_id
        LEFT JOIN member_reports m ON m.ticket_id=t.id
        WHERE ?<>'staff' OR t.reporter_id=? ORDER BY t.updated_at DESC,t.id DESC
    """, (user["role"], user["id"]))]
    by_id = {t["id"]: t for t in tickets}
    for entry in db.execute("""
        SELECT e.ticket_id,e.id,CASE WHEN m.ticket_id IS NULL THEN e.action ELSE 'callback' END action,
               e.note,u.name user_name,e.created_at
        FROM ticket_events e JOIN users u ON u.id=e.user_id
        LEFT JOIN member_reports m ON m.callback_event_id=e.id AND m.ticket_id=e.ticket_id
        ORDER BY e.created_at,e.id
    """):
        if entry["ticket_id"] in by_id:
            event = dict(entry)
            ticket = by_id[event.pop("ticket_id")]
            ticket["events"].append(event)
            if event["action"] == "callback":
                ticket["callback"] = {k: event[k] for k in ("note", "user_name", "created_at")}
    return tickets


def get_photo(db, user, pid):
    # 工单附件沿用工单的可见范围。仓库入库凭证随台账共享。
    row = db.execute("""
        SELECT jpeg FROM photos p WHERE p.id=? AND (
            EXISTS (SELECT 1 FROM batches WHERE photo_id=p.id) OR
            EXISTS (SELECT 1 FROM tickets WHERE (photo_id=p.id OR done_photo_id=p.id)
                    AND (?<>'staff' OR reporter_id=?))
        )
    """, (pid, user["role"], user["id"])).fetchone()
    if not row:
        raise Problem("未找到该照片", 404)
    return row[0]


def event(db, tid, uid, action, note, at):
    return db.execute("INSERT INTO ticket_events(ticket_id,user_id,action,note,created_at) VALUES(?,?,?,?,?)",
                      (tid, uid, action, note, at)).lastrowid


def report(db, uid, body, at=None, legacy=None, sample=None):
    at = at or now()
    source = body.get("source", "staff")
    if source not in ("staff", "member"):
        raise Problem("请确认报修来源")
    title = field(body, "title", "故障标题", 80)
    location = field(body, "location", "故障地点", 80)
    category = field(body, "category", "维修类别", 40)
    description = field(body, "description", "故障描述", optional=True)
    pid = sample or photo(db, body, optional=True)
    candidate = db.execute("""
        SELECT id FROM users WHERE job_role='tech' AND enabled=1 AND username IS NOT NULL
        AND password_hash IS NOT NULL ORDER BY username='tech' DESC,id LIMIT 1
    """).fetchone()
    if not candidate:
        raise Problem("暂无可用的维保账号，请联系仓管开通", 409)
    owner = candidate[0]
    tid = db.execute("""
        INSERT INTO tickets(title,location,category,description,photo_id,reporter_id,owner_id,
                            status,created_at,updated_at,stage_at,legacy_feedback)
        VALUES(?,?,?,?,?,?,?,'reported',?,?,?,?)
    """, (title, location, category, description, pid, uid, owner, at, at, at, legacy)).lastrowid
    event(db, tid, uid, "report", description or title, at)
    if source == "member":
        db.execute("INSERT INTO member_reports(ticket_id) VALUES(?)", (tid,))
    return tid


def callback(db, uid, body, tid):
    """原报修人记录已回复会员。与维保跟款并行，不改变阶段或重置催办时间。"""
    ticket = db.execute("""
        SELECT t.status,m.ticket_id,m.callback_event_id FROM tickets t
        LEFT JOIN member_reports m ON m.ticket_id=t.id WHERE t.id=? AND t.reporter_id=?
    """, (tid, uid)).fetchone()
    if not ticket:
        raise Problem("仅原报修人可登记回访", 403)
    if not ticket["ticket_id"]:
        raise Problem("仅会员反馈工单需要回访", 409)
    if ticket["status"] not in ("completed", "closed"):
        raise Problem("维修尚未完工，暂不能登记回访", 409)
    if ticket["callback_event_id"]:
        raise Problem("本单已经登记回访，请刷新查看", 409)
    note = field(body, "note", "回访记录")
    at = now()
    eid = event(db, tid, uid, "follow", note, at)
    db.execute("UPDATE member_reports SET callback_event_id=? WHERE ticket_id=?", (eid, tid))
    db.execute("UPDATE tickets SET updated_at=? WHERE id=?", (at, tid))
    return tid


def advance(db, uid, body, tid, at=None, sample=None):
    at = at or now()
    ticket = db.execute("SELECT * FROM tickets WHERE id=?", (tid,)).fetchone()
    if not ticket:
        raise Problem("未找到该工单", 404)
    action = field(body, "action", "处理动作", 20)
    if ticket["status"] == "closed":
        raise Problem("工单已结清", 409)
    if action == "follow":
        note = field(body, "note", "跟进记录")
        db.execute("UPDATE tickets SET updated_at=? WHERE id=?", (at, tid))
        event(db, tid, uid, action, note, at)
        return tid
    if action not in STEPS:
        raise Problem("不支持该处理动作")
    previous, target = STEPS[action]
    if ticket["status"] != previous:
        raise Problem("当前节点不支持该操作，请刷新工单进度", 409)

    if action == "dispatch":
        number = field(body, "external_no", "内部派单号", 80)
        if db.execute("SELECT 1 FROM tickets WHERE external_no=?", (number,)).fetchone():
            raise Problem("内部派单号已使用，请核对", 409)
        db.execute("UPDATE tickets SET external_no=? WHERE id=?", (number, tid))
        note = "已提交内部派单系统，单号 " + number
    elif action == "accept":
        worker = find_worker(db, body.get("worker_id"))
        plan = field(body, "plan", "维修方案")
        scheduled = timestamp(body, "scheduled_at", "预约时间")
        if scheduled[:16] < ticket["stage_at"][:16]:
            raise Problem("预约时间不能早于内部派单时间")
        db.execute("UPDATE tickets SET worker_id=?,plan=?,scheduled_at=? WHERE id=?",
                   (worker["id"], plan, scheduled, tid))
        note = f'{worker["name"]} 接单，预约 {scheduled[:16]} 上门。{plan}'
    elif action == "arrive":
        db.execute("UPDATE tickets SET arrived_at=? WHERE id=?", (at, tid))
        note = "已到场，开始维修"
    elif action == "complete":
        worker = find_worker(db, body.get("worker_id"))
        cost = amount(body.get("cost"))
        done = timestamp(body, "completed_at", "完工时间")
        if done[:16] < ticket["arrived_at"][:16] or done > at:
            raise Problem("完工时间不能早于到场时间或晚于现在")
        done = max(done, ticket["arrived_at"])
        # 只允许迁移脚本为缺少配图文件的历史样例保留空照片。
        pid = photo(db, body) if sample is None else sample or None
        text = field(body, "note", "完工说明", optional=True)
        repair = db.execute("""
            INSERT INTO repairs(worker_id,title,location,date,cost_cents,note,user_id,category)
            VALUES(?,?,?,?,?,?,?,?)
        """, (worker["id"], ticket["title"], ticket["location"], done[:10], cost, text, uid,
              ticket["category"])).lastrowid
        db.execute("""UPDATE tickets SET worker_id=?,completed_at=?,done_photo_id=?,cost_cents=?,
                       repair_id=? WHERE id=?""", (worker["id"], done, pid, cost, repair, tid))
        note = f'{worker["name"]} 完成维修，费用 {cost / 100:.2f} 元。{text}'
    else:
        note = field(body, "note", "财务办理结果")
        db.execute("UPDATE tickets SET finance_note=?,closed_at=? WHERE id=?", (note, at, tid))
    db.execute("UPDATE tickets SET status=?,stage_at=?,updated_at=?,owner_id=? WHERE id=?",
               (target, at, at, uid, tid))
    event(db, tid, uid, action, note, at)
    return tid
