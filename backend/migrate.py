"""首次升级。原有业务表、审核记录和编号保持不变，增加工单和批次台账。"""

import re
from datetime import datetime, timedelta
from pathlib import Path

from inventory import allocate, book
from suggestions import specialty
from tickets import advance, report


def sample(db, name):
    file = Path(__file__).resolve().parents[1] / "mobile" / "www" / "samples" / (name + ".jpg")
    if not file.is_file():
        return None
    image = file.read_bytes()
    if len(image) > 1024 * 1024 or not image.startswith(b"\xff\xd8\xff"):
        return None
    return db.execute("INSERT INTO photos(jpeg) VALUES(?)", (image,)).lastrowid


def inventory_history(db, admin, today):
    # 旧版本只记数量。历史单价均为演示估值，以分为单位，绝不改写原库存或原计量单位。
    prices = dict(zip(range(1, 19), [
        5600, 120, 9800, 4990, 8600, 120, 990, 650, 450, 32800, 180,
        350, 2850, 3990, 550, 720, 2590, 4500,
    ]))
    additions = [
        ("拖把", "保洁用品", "把", 8, 3, 2390, 128),
        ("扫帚", "保洁用品", "把", 16, 4, 1250, 388),
        ("防滑提示牌", "场馆用品", "块", 7, 2, 3200, 220),
        ("一次性手套", "保洁用品", "盒", 12, 4, 1880, 1),
    ]
    pingpong = db.execute("SELECT * FROM materials WHERE name='乒乓球'").fetchone()
    if pingpong and pingpong["unit"] != "个":
        prices[pingpong["id"]] = 1800
        additions.append(("乒乓球（单只）", "体育用品", "个", 86, 20, 120, 2))
    stock_sample = sample(db, "stock")
    images = {}
    for name, category, unit, stock, threshold, price, days in additions:
        if db.execute("SELECT 1 FROM materials WHERE name=?", (name,)).fetchone():
            continue
        mid = db.execute("INSERT INTO materials(name,category,unit,stock,threshold) VALUES(?,?,?,?,?)",
                         (name, category, unit, stock, threshold)).lastrowid
        prices[mid] = price
        at = (today - timedelta(days=days)).isoformat(sep=" ")
        key = db.execute("""INSERT INTO movements(material_id,delta,note,user_id,created_at)
                            VALUES(?,?,?,?,?)""", (mid, stock, "仓库采购入库", admin, at)).lastrowid
        if days == 1:
            images[key] = stock_sample
    for row in db.execute("SELECT * FROM movements WHERE delta>0 ORDER BY created_at,id"):
        mid = row["material_id"]
        book(db, row["id"], mid, row["delta"], prices.get(mid, 1000), row["created_at"], images.get(row["id"]))
    for row in db.execute("SELECT * FROM movements WHERE delta<0 ORDER BY created_at,id"):
        allocate(db, row["id"], row["material_id"], -row["delta"])


def upgrade(db, password_hash):
    today = datetime.now().replace(microsecond=0)

    def hours(n):
        return (today - timedelta(hours=n)).isoformat(sep=" ")

    db.execute("UPDATE users SET job_role=role")
    db.execute("""INSERT OR IGNORE INTO users(username,name,department,role,password_hash,job_role)
                  VALUES('tech','张工','设备维保组','staff',?,'tech')""", (password_hash("123456"),))
    ids = {u["username"]: u["id"] for u in db.execute("SELECT * FROM users")}
    admin, tech, staff = ids["admin"], ids["tech"], ids["staff"]
    db.execute("INSERT INTO worker_skills SELECT id,category FROM workers")
    db.execute("""INSERT OR IGNORE INTO worker_skills SELECT id, '水电' FROM workers
                  WHERE name IN ('周建国','丁晓峰')""")
    db.execute("""UPDATE repairs SET category=(SELECT category FROM workers WHERE id=repairs.worker_id)""")
    inventory_history(db, admin, today)

    # 只接续未处理的设施类问题。活动建议等原记录留在旧表，不生成虚构的维修工作。
    migrated = set()
    for old in db.execute("SELECT * FROM feedback WHERE status='open'"):
        text = old["content"]
        category = specialty(text)
        if not category and not re.search("故障|维修|损坏|漏水|松动|报修|断电|堵塞|异响", text):
            continue
        report(db, old["user_id"], dict(title=text[:32], category=category or "其他",
                                        location=old["location"], description=text),
               at=old["created_at"], legacy=old["id"])
        migrated.add(text)

    fault_pic, done_pic = sample(db, "fault"), sample(db, "done")
    # 真实操作与演示工单共用同一条状态流转路径。时间相对首次启动日生成。
    examples = [
        # 时间距现在的小时数依次为报修、登记派单、确认接单、到场、完工、跟款。
        ("中央空调风机异响", "健身房", "空调", staff, 1, [228, 226, 225, 222, 220, 199],
         "风机运转时有异响", "清洗风机并紧固支架", 280),
        ("淋浴间混水阀渗漏", "游泳馆更衣室", "水电", staff, 3, [122, 120, 118, 116, 115],
         "关闭后仍有水滴", "更换阀芯及密封圈", 165),
        ("跑步机皮带打滑", "健身房 3 号机", "场馆设施", admin, 7, [56, 54, 52, 49],
         "设备已暂停使用", "更换皮带并校正跑偏", 0),
        ("照明灯频闪", "场馆北侧通道", "水电", staff, 4, [94, 88, 85],
         "入口两盏灯交替闪烁", "检查电路并更换驱动器", 0),
        ("休息区制冷不足", "文体中心大厅", "空调", admin, 2, [26, 24, 22],
         "空调制冷弱", "检查冷媒和滤网", 0),
        ("无线话筒间歇无声", "多功能厅", "音响灯光", staff, 5, [45, 42],
         "更换电池后仍有杂音", "检查接收机天线", 0),
        ("球网固定扣松动", "羽毛球馆 1 号场", "场馆设施", admin, 7, [37],
         "羽毛球馆一号场的球网固定扣松动。", "", 0),
        ("空调出风量小", "健身房休息区", "空调", staff, 1, [2],
         "休息区空调出风量小，坐在窗边几乎感受不到。", "", 0),
    ]
    for title, loc, cat, reporter, worker, times, desc, plan, cost in examples:
        if desc in migrated:
            continue
        tid = report(db, reporter, dict(title=title, location=loc, category=cat, description=desc),
                     at=hours(times[0]), sample=fault_pic if cat == "空调" else None)
        scheduled = hours(-24 if title == "休息区制冷不足" else times[0] - 6)
        actions = [
            dict(action="dispatch", external_no=f"PD-{today:%y%m}-{tid:04}"),
            dict(action="accept", worker_id=worker, plan=plan, scheduled_at=scheduled),
            dict(action="arrive"),
            dict(action="complete", worker_id=worker, cost=cost, note=plan + "，测试正常。"),
            dict(action="settle", note="已与财务核对，确认款项结清。"),
        ]
        for action, elapsed in zip(actions, times[1:]):
            action["completed_at"] = hours(elapsed)
            advance(db, tech, action, tid, at=hours(elapsed), sample=done_pic or 0)
        if len(times) == 5:
            advance(db, tech, dict(action="follow", note="已交财务核对发票，等待办理结果。"),
                    tid, at=hours(40))
