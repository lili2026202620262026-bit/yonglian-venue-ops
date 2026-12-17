"""按场次登记戏楼服务、收费和纸质票数。观众票与内部员工评价分开统计。"""

from datetime import datetime

from common import Problem, amount, field, now, positive


def create_show(db, uid, body):
    team = " ".join(field(body, "team", "戏班名称", 80).split())
    title = field(body, "title", "演出剧目", 80)
    category = field(body, "category", "剧种", 40)
    venue = " ".join(field(body, "venue", "演出地点", 80).split())
    day = field(body, "date", "演出日期", 10)
    clock = field(body, "time", "开演时间", 5)
    try:
        parsed = datetime.strptime(day + " " + clock, "%Y-%m-%d %H:%M")
    except ValueError:
        raise Problem("请填写有效的演出日期和开演时间")
    if parsed.isoformat(" ", "minutes") != day + " " + clock:
        raise Problem("请使用 YYYY-MM-DD 日期和 HH:MM 时间")
    fee = amount(body.get("fee"))
    if db.execute("SELECT 1 FROM shows WHERE venue=? AND date=? AND start_time=?", (venue, day, clock)).fetchone():
        raise Problem("这个场地同一时间已有演出，请核对场次", 409)
    return db.execute("""INSERT INTO shows(team,title,category,venue,date,start_time,fee_cents,user_id,service)
                          VALUES(?,?,?,?,?,?,?,?,'')""",
                      (team, title, category, venue, day, clock, fee, uid)).lastrowid


def require_started(db, sid):
    show = db.execute("SELECT date,start_time FROM shows WHERE id=?", (sid,)).fetchone()
    if not show:
        raise Problem("未找到该演出场次", 404)
    if show["date"] + " " + show["start_time"] > now()[:16]:
        raise Problem("演出尚未开始，请在开演后登记或评价", 409)


def record_show(db, user, sid, body, at=None):
    require_started(db, sid)
    current = db.execute("""SELECT MAX(id) latest, MIN(id) first FROM show_records
                            WHERE show_id=?""", (sid,)).fetchone()
    previous = body.get("replace_id")
    if previous is not None:
        previous = positive(previous, "原总表编号")
    if previous != current["latest"]:
        raise Problem("本场总表已变更，请刷新并核对后再登记", 409)
    if previous:
        owner = db.execute("SELECT user_id FROM show_records WHERE id=?", (current["first"],)).fetchone()[0]
        if user["role"] != "admin" and user["id"] != owner:
            raise Problem("仅原登记人或管理员可更正本场总表", 403)
    service = field(body, "service", "现场服务")
    note = field(body, "note", "纸质意见摘要", optional=True)
    attendance = body.get("attendance")
    if type(attendance) is not int or not 0 <= attendance <= 99999:
        raise Problem("到场人数需为 0 至 99999 的整数")
    income = amount(body.get("income"))
    votes = body.get("votes")
    if not isinstance(votes, list) or len(votes) != 5 or any(type(v) is not int or v < 0 for v in votes):
        raise Problem("请按一星到五星分别填写非负整数票数")
    if sum(votes) > attendance:
        raise Problem("纸质票数不能超过到场人数")
    return db.execute("""INSERT INTO show_records(show_id,replace_id,service,attendance,income_cents,
                           one,two,three,four,five,note,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                      (sid, previous, service, attendance, income, *votes, note, user["id"], at or now())).lastrowid


def theatre_state(db):
    minute = now()[:16]
    shows = {}
    for row in db.execute("""SELECT s.id,s.team,s.title,s.category,s.venue,s.date,s.start_time time,
                           s.fee_cents,s.service,u.name user_name FROM shows s JOIN users u ON u.id=s.user_id
                           ORDER BY s.date DESC,s.start_time DESC,s.id DESC"""):
        started = row["date"] + " " + row["time"] <= minute
        shows[row["id"]] = dict(row, can_record=started, records=[], reviews=[])

    for row in db.execute("""SELECT r.*,u.name user_name,orig.user_id original_user_id
             FROM show_records r JOIN users u ON u.id=r.user_id
             JOIN show_records orig ON orig.show_id=r.show_id AND orig.replace_id IS NULL
             WHERE NOT EXISTS (SELECT 1 FROM show_records newer WHERE newer.replace_id=r.id)"""):
        record = dict(row)
        record["votes"] = [record.pop(k) for k in ("one", "two", "three", "four", "five")]
        shows[record.pop("show_id")]["records"].append(record)
    for row in db.execute("""SELECT v.id,v.show_id,v.user_id,u.name user_name,v.overall,v.score2,v.score3,
                            v.score4,v.comment,v.created_at FROM reviews v JOIN users u ON u.id=v.user_id
                            WHERE v.show_id IS NOT NULL ORDER BY v.created_at DESC,v.id DESC"""):
        review = dict(row)
        review["scores"] = [review.pop(k) for k in ("overall", "score2", "score3", "score4")]
        shows[review.pop("show_id")]["reviews"].append(review)

    teams = {}
    for show in shows.values():
        cents = show.pop("fee_cents")
        show["fee"] = cents / 100
        if not show["can_record"]:
            continue
        team = show["team"]
        group = teams.setdefault(team, dict(team=team, count=0, fee=0, income=0, attendance=0,
                                           ballots=0, points=0, review_count=0, stars=0))
        group["count"] += 1
        group["fee"] += cents
        for rec in show["records"]:
            paid = rec.pop("income_cents")
            rec["income"] = paid / 100
            group["attendance"] += rec["attendance"]
            group["income"] += paid
            group["ballots"] += sum(rec["votes"])
            group["points"] += sum(stars * n for stars, n in enumerate(rec["votes"], 1))
        for review in show["reviews"]:
            group["review_count"] += 1
            group["stars"] += review["scores"][0]
    # 按原始票均分排序，避免对各场均分取平均或按四舍五入后的展示值排序。
    ranked = sorted(teams.values(), key=lambda g: (-g["points"] / (g["ballots"] or 1),
                                                   -g["ballots"], g["team"]))
    for team in ranked:
        team["fee"] /= 100
        team["income"] /= 100
        points, stars = team.pop("points"), team.pop("stars")
        team["paper_avg"] = round(points / team["ballots"], 2) if team["ballots"] else None
        team["staff_avg"] = round(stars / team["review_count"], 2) if team["review_count"] else None
    return {"shows": list(shows.values()), "show_teams": ranked}
