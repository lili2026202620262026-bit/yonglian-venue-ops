"""实时计算待办。以每天的日期和工单阶段生成稳定的去重键。"""

from datetime import datetime, timedelta


STAGES = {
    "reported": "待提交",
    "dispatched": "待接单",
    "accepted": "待上门",
    "onsite": "待完工",
    "completed": "待跟款",
}


def reminders(db, user):
    if user["role"] not in ("tech", "admin"):
        return []
    current = datetime.now()
    result = []

    def add(kind, key, title, body, days, due=None, stage="", urgent=False):
        level = "urgent" if urgent or (due and current >= due) else "todo"
        result.append({
            "key": f"{kind}-{key}{stage}-{current:%Y%m%d}",
            "type": kind, "target_id": key, "title": title, "body": body, "level": level,
            "days": days, "due_at": due.isoformat(sep=" ") if due else None,
        })

    for row in db.execute("SELECT * FROM tickets WHERE status <> 'closed' ORDER BY stage_at DESC, id DESC"):
        stage = row["status"]
        at = datetime.fromisoformat(row["stage_at"])
        due = at + timedelta(hours=24)
        if stage == "accepted" and row["scheduled_at"]:
            due = max(due, datetime.fromisoformat(row["scheduled_at"]))
        code = f'WX{row["id"]:05}'
        days = (current-at).days
        notice = f" · 已等待 {days} 天，请跟进" if current >= due else ""
        add("ticket", row["id"], f'{code} · {STAGES[stage]}',
            f'{row["location"]} · {row["title"]}{notice}', days, due, "-" + stage)

    if user["role"] == "admin":
        for row in db.execute("""SELECT r.id,r.purpose,r.created_at,u.name FROM requests r
                                  JOIN users u ON u.id=r.user_id WHERE status='pending'
                                  ORDER BY created_at DESC,r.id DESC"""):
            at = datetime.fromisoformat(row["created_at"])
            add("request", row["id"], row["name"] + "的领用申请", row["purpose"], (current-at).days)
        for row in db.execute("SELECT * FROM materials WHERE stock<=threshold"):
            add("low", row["id"], row["name"] + "库存偏低",
                f'剩余 {row["stock"]}{row["unit"]}，预警线 {row["threshold"]}{row["unit"]}', 0, urgent=True)
        cutoff = (current.date() - timedelta(days=90)).isoformat()
        for row in db.execute("""
            SELECT m.id,m.name,m.unit,MIN(b.created_at) oldest,SUM(b.remaining) qty
            FROM materials m JOIN batches b ON b.material_id=m.id
            WHERE b.remaining>0 AND substr(b.created_at,1,10)<=? GROUP BY m.id
        """, (cutoff,)):
            days = (current.date() - datetime.fromisoformat(row["oldest"]).date()).days
            add("stale", row["id"], row["name"] + "积压提醒",
                f'库龄达 90 天的物资剩余 {row["qty"]}{row["unit"]}，最长 {days} 天', days, urgent=days >= 365)
    result.sort(key=lambda r: (r["level"] != "urgent", r["due_at"] is None, r["due_at"] or ""))
    return result
