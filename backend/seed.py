"""仅在空数据库首次启动时写入。所有姓名、账号、联系电话及业务均为演示数据。"""

from collections import Counter
from datetime import datetime, timedelta
from random import Random


def theatre_examples(db):
    """只在演示库首升到第 5 版时添加。历史演出和评价保留原样。"""
    from theatre import create_show, record_show

    admin = db.execute("SELECT id FROM users WHERE job_role='admin' ORDER BY id LIMIT 1").fetchone()
    staff = db.execute("SELECT id FROM users WHERE job_role='staff' ORDER BY id LIMIT 1").fetchone()
    if not admin or not staff:
        return
    registrar = {"role": "staff", "id": staff[0]}
    today = datetime.now()
    examples = [
        (32, "水巷越剧团", "水乡旧事", "越剧", 1600, 40, [0, 0, 2, 10, 18], "唱腔清晰，希望增加字幕。", 4),
        (24, "柳岸锡剧社", "桥边人家", "锡剧", 1500, 48, [0, 1, 2, 5, 32], "散场有序，加唱选段很受欢迎。", 5),
        (17, "清音评弹社", "月下归舟", "评弹", 1200, 38, [0, 0, 4, 10, 16], "开场声音偏轻，后排希望提高音量。", 4),
        (9, "水巷越剧团", "一河春水", "越剧", 1800, 46, [0, 0, 1, 7, 32], "观众喜欢互动唱段。", 5),
        (0, "水巷越剧团", "江南春晓", "越剧", 1800, 0, [], "", 0),
    ]
    for days, team, title, category, fee, attendance, votes, note, score in examples:
        start = (today - timedelta(days=days)).replace(hour=14, minute=0, second=0, microsecond=0)
        if start > today:
            start = (today - timedelta(hours=2)).replace(second=0, microsecond=0)
        sid = create_show(db, admin[0], dict(team=team, title=title, category=category, venue="永联戏楼",
                                            date=start.date().isoformat(), time=start.strftime("%H:%M"), fee=fee))
        if not days:
            continue
        ended = (start + timedelta(hours=2)).isoformat(" ")
        record_show(db, registrar, sid, dict(service="引导入座、提供茶水，散场回收评价表",
                                             attendance=attendance, income=attendance * 5,
                                             votes=votes, note=note), at=ended)
        db.execute("""INSERT INTO reviews(user_id,show_id,overall,score2,score3,score4,comment,created_at)
                      VALUES(?,?,?,?,?,?,?,?)""",
                   (admin[0], sid, score, score, 4, 5, "按时到场，配合完成开演前的试音。", ended))


MATERIALS = [
    # 名称、类别、单位、期末库存、预警线
    ("羽毛球", "体育用品", "筒", 6, 8),
    ("乒乓球", "体育用品", "个", 86, 20),
    ("羽毛球拍", "体育用品", "支", 16, 4),
    ("乒乓球拍", "体育用品", "副", 12, 4),
    ("篮球", "体育用品", "只", 11, 3),
    ("矿泉水", "日常耗材", "瓶", 186, 48),
    ("毛巾", "日常耗材", "条", 48, 12),
    ("一次性纸杯", "日常耗材", "包", 25, 8),
    ("抽纸", "日常耗材", "盒", 36, 10),
    ("无线麦克风", "音响设备", "支", 8, 2),
    ("5号电池", "音响设备", "节", 8, 16),
    ("话筒防风罩", "音响设备", "只", 32, 8),
    ("音频线", "音响设备", "根", 14, 5),
    ("插线板", "维修工具", "个", 9, 3),
    ("绝缘胶带", "维修工具", "卷", 18, 5),
    ("垃圾袋", "保洁用品", "卷", 35, 10),
    ("地板清洁剂", "保洁用品", "瓶", 16, 5),
    ("瑜伽垫", "体育用品", "张", 22, 5),
]

WORKERS = [
    ("周建国", "空调", "中央空调与风机盘管，熟悉场馆机房"),
    ("吴海明", "空调", "分体式空调、冷柜和制冰机"),
    ("朱小平", "水电", "淋浴房管线、泵阀与洁具"),
    ("陆师傅", "水电", "配电箱、灯具和照明线路"),
    ("陈志刚", "音响灯光", "调音台、返听音箱、无线话筒"),
    ("丁晓峰", "音响灯光", "场馆灯光和控制系统"),
    ("胡永强", "场馆设施", "木地板、球网和运动器械"),
    ("陶文斌", "其他", "门锁、木工与桌椅修补"),
]

# 距今日天数、师傅编号、事项、场地、费用、完工记录、两位经办人的评价。
REPAIRS = [
    (27, 1, "清洗风机盘管", "文体中心二楼", 360, "清洗回风口和滤网，出风恢复正常。",
     ("5555", "拆下来的滤网都清洗干净了。"), ("5554", "复测每个包厢的出风温度，记录很细。")),
    (24, 7, "更换跑步机皮带", "健身房", 420, "更换 2 号机皮带，校正跑偏。",
     ("4544", "试跑十分钟，皮带没有再打滑。"), ("4445", "提醒了日常润滑的周期。")),
    (22, 4, "修复走廊感应灯", "游泳馆", 120, "更换两处感应开关。",
     ("4444", "亮灯范围比原来大了一些。"), ("4335", "第一次带错了配件，下午换好。")),
    (20, 2, "检修空调漏水", "舞蹈室", 180, "疏通冷凝水排水管。",
     ("4445", "很快就上门了，地面也帮忙擦干了。"), ("3444", "疏通后需要再观察一段时间。")),
    (18, 8, "调整木门合页", "健身房更衣室", 80, "加固螺丝，调平门扇。",
     ("4444", "关门顺畅了。"), ("4544", "顺手修好了隔壁的门把手。")),
    (15, 5, "排查音响底噪", "多功能厅", 260, "更换接头，调平各通道增益。",
     ("5555", "把培训和讲座两套参数都保存好了。"), ("5554", "讲座时没再听到杂音。")),
    (12, 3, "更换淋浴混水阀", "游泳馆男更衣室", 230, "更换阀芯，试水温度稳定。",
     ("5554", "避开了客流高峰，没耽误使用。"), ("4555", "旧配件和费用解释得很清楚。")),
    (10, 6, "维修摇头灯", "多功能厅", 550, "更换驱动板，重新编程。",
     ("4544", "培训前修好，灯位还需要微调。"), ("5455", "配合流程试了三遍。")),
    (8, 2, "更换空调遥控接收板", "棋牌室", 150, "测试制冷、制热和定时。",
     ("4444", "故障排除，响应恢复了。"), ("4554", "新配件有保修，已登记。")),
    (6, 7, "修补羽毛球场地胶", "羽毛球馆 3 号场", 380, "重新粘合两处接缝并压实。",
     ("5554", "拼缝平整，颜色也很接近。"), ("4555", "完工后把场地打扫干净了。")),
    (4, 3, "更换洗手台下水管", "场馆一层洗手间", 95, "更换软管和密封圈，已试水。",
     ("5555", "材料费明细齐全。"), ("5554", "修好后又检查了另外两个台盆。")),
    (2, 5, "更换话筒接收天线", "多功能厅", 210, "更换天线并调整备用频段。",
     ("5555", "带了备机，保障了当天比赛。"), ("4555", "讲解了更换频段的操作。")),
    (1, 1, "排查中央空调异响", "文体中心大厅", 320, "更换风机轴承，运行半小时无异响。",
     ("5555", "到场快，定位到具体风机，修后大厅安静了。"), ("5555", "开机复测很仔细，还标注了下次保养时间。")),
]

def populate(db, password_hash):
    anchor = datetime.now().replace(microsecond=0)

    def stamp(days, minute):
        # 将今天的示例业务按比例放在已过去的时间内，清晨启动也不产生未来记录。
        start = (anchor - timedelta(days=days)).replace(hour=0, minute=0, second=0)
        seconds = (minute + 8 * 60) * 60
        if days == 0:
            elapsed = int((anchor - start).total_seconds())
            offset = min(8 * 3600, elapsed // 2)
            seconds = min(seconds, offset + int((elapsed - offset) * minute / 750))
        return (start + timedelta(seconds=seconds)).isoformat(sep=" ")

    users = [
        ("staff", "姚小满", "前台服务组", "staff", password_hash("123456")),
        ("admin", "顾明远", "物资仓库", "admin", password_hash("123456")),
        (None, "周雨桐", "文体服务部", "staff", None),
        (None, "许嘉宁", "文体服务部", "staff", None),
        (None, "李伟", "场馆保障组", "staff", None),
        (None, "沈青", "文体服务部", "staff", None),
        (None, "孙晓燕", "会员服务组", "staff", None),
        (None, "陈宇", "场馆保障组", "staff", None),
    ]
    db.executemany("INSERT INTO users(username,name,department,role,password_hash) VALUES(?,?,?,?,?)", users)
    stock_history(db, stamp)
    db.executemany("INSERT INTO workers(name,category,phone,note) VALUES(?,?,?,?)",
                   [(n, c, f"1000000{i:04}", text) for i, (n, c, text) in enumerate(WORKERS, 1)])

    def reviews(rid, days, items):
        reviewers = [3, 4, 5, 6, 7, 8] if days < 8 else [1, 2, 3, 4, 5, 6, 7, 8]
        for i, (scores, comment) in enumerate(items):
            uid = reviewers[(days + i) % len(reviewers)]
            db.execute("""INSERT INTO reviews(user_id,repair_id,overall,score2,score3,score4,comment,created_at)
                           VALUES(?,?,?,?,?,?,?,?)""",
                       (uid, rid, *map(int, scores), comment, stamp(days, 610 + 30 * i)))

    for days, wid, title, location, cost, note, *ratings in REPAIRS:
        rid = db.execute("""INSERT INTO repairs(worker_id,title,location,date,cost_cents,note,user_id)
                            VALUES(?,?,?,?,?,?,5)""",
                         (wid, title, location, stamp(days, 0)[:10], cost * 100, note)).lastrowid
        reviews(rid, days, ratings)


def stock_history(db, stamp):
    db.executemany("INSERT INTO materials(name,category,unit,stock,threshold) VALUES(?,?,?,?,?)", MATERIALS)
    rng = Random(22)
    entries = []
    balance = Counter()
    templates = [
        (3, "羽毛球馆晚间训练补给", [(1, 2), (6, 12)]),
        (7, "会员活动日签到处物料", [(8, 2), (9, 4), (6, 16)]),
        (1, "乒乓球公益课教学用球", [(2, 12), (4, 1)]),
        (5, "游泳馆更衣室日常消耗", [(7, 6), (9, 2)]),
        (4, "文体中心会议设备调试", [(11, 8), (12, 2)]),
        (6, "篮球场周末训练用水", [(6, 24)]),
        (8, "文体中心闭馆清洁", [(16, 2), (17, 1)]),
        (1, "会员休息区茶水服务", [(8, 3), (6, 12)]),
        (4, "多功能厅设备维护", [(13, 1), (15, 1)]),
        (5, "团体健身课程物料配备", [(18, 2), (7, 4)]),
    ]

    def request(uid, purpose, items, day, minute, status):
        time = stamp(day, minute + 35) if status != "pending" else None
        reason = "请优先使用库房上次结余的物资" if status == "rejected" else ""
        rid = db.execute("""INSERT INTO requests(user_id,purpose,status,created_at,decided_at,decided_by,comment)
                            VALUES(?,?,?,?,?,?,?)""",
                         (uid, purpose, status, stamp(day, minute), time, 2 if time else None, reason)).lastrowid
        for mid, qty in items:
            db.execute("INSERT INTO request_items VALUES(?,?,?)", (rid, mid, qty))
            if status == "approved":
                entries.append((mid, -qty, purpose, rid, time))
                balance[mid] -= qty

    for day in range(29, -1, -1):
        daily = rng.sample(templates, rng.choice([1, 2, 2, 3]))
        # 合并当日同一种物资的采购，补货频率随场馆排期变化。
        demand = Counter()
        for _, _, items in daily:
            for mid, qty in items:
                demand[mid] += qty
        count = min(len(demand), [2, 3, 1, 2, 4, 1, 3][day % 7])
        for index, mid in enumerate(rng.sample(list(demand), count)):
            delivery = rng.randint(1, demand[mid])
            entries.append((mid, delivery, "日常采购补货", None, stamp(day, 10 + index)))
            balance[mid] += delivery
        for i, template in enumerate(daily):
            request(*template, day, 40 + 135 * i + rng.randint(0, 40), "approved")
        if day % 6 == 2:
            request(*rng.choice(templates), day, 470, "rejected")
    request(5, "场馆夜间巡检工具补充", [(14, 2), (15, 1)], 1, 535, "pending")
    request(1, "周末亲子乒乓球体验赛", [(2, 3), (4, 2)], 0, 360, "pending")
    request(7, "会员接待区饮用水补充", [(6, 24)], 0, 470, "pending")
    request(4, "球馆团体赛开幕式准备", [(10, 2), (11, 4), (12, 2)], 0, 590, "pending")
    opening = [(mid, mat[3] - balance[mid], "期初盘点", None, stamp(35, 45))
               for mid, mat in enumerate(MATERIALS, 1)]
    db.executemany("""INSERT INTO movements(material_id,delta,note,request_id,created_at,user_id)
                      VALUES(?,?,?,?,?,2)""", opening + entries)
