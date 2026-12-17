"""报修草稿只读预览。地点取自明确的场馆词和楼层，分类与相似案例均在本机计算。"""

import re

from common import field
from suggestions import matcher
from triage_model import infer_category


MEMBER = re.compile(
    r"(?:前台)?(?:收到|接到)?(?:会员|顾客|客人|游客|观众)"
    r"(?:来电|打电话|向前台|刚才)?(?:反馈|反映|反应|报修|投诉|说|表示|提出|来电|[：:])"
)
CONTACT = re.compile(r"(?<!\d)(?:\+?86[ -]?)?(?:\d[ -]?){6,}\d(?!\d)")
PLACE = re.compile(
    r"羽毛球馆|乒乓球馆|篮球馆|网球馆|游泳馆|体育馆|文体中心|健身中心|体育中心|场馆|球馆|戏楼|"
    r"羽毛球场|网球场|篮球场|足球场|健身房|舞蹈室|棋牌室|活动室|多功能厅|会议室|训练厅|"
    r"[男女]?(?:更衣室|洗手间|卫生间|淋浴间|淋浴房|淋浴区|厕所)|"
    r"休息区|大厅|大堂|前台|走廊|通道|机房|入口|出口|门口|舞台(?!灯)|后台|看台|"
    r"[东西南北](?:门|侧|区)|[一二三四五六七八九十两\d]{1,3}(?:楼|层|号场地|号场|号机|号厅|号房|室)|\d{1,2}[fF]"
)


def extract(text):
    # 相邻地名组成完整地点。不同位置均有故障时，不擅自决定提交哪一处。
    content = MEMBER.sub(" ", text).replace("【号码已隐藏】", "，")
    compact = re.sub(r"[ \t]+", "", content)
    places = []
    end = -1
    for match in PLACE.finditer(compact):
        if places and compact[end:match.start()] in ("", "的"):
            places[-1] += compact[end:match.end()]
        else:
            places.append(match.group())
        end = match.end()
    location = places[0] if len(set(places)) == 1 and len(places[0]) <= 80 else ""
    if location:
        compact = compact.replace(location, " ")
        location = location.replace("的", "")
    for part in re.split(r"[\s，。！、；：,:;!？?]+", compact):
        part = re.sub(r"^(?:刚才|发现|报修|巡检|请看一下|请处理|有人|员工|在|的|有个)+", "", part)
        if 2 <= len(part) <= 80 and part not in ("联系", "电话", "联系电话", "手机", "手机号"):
            return location, part
    return location, ""


def duplicates(db, user, location, title, category):
    if not location or not title:
        return []
    # 不将其他员工的未完工反馈用于当前员工的排序、数量或提示。
    candidates = [dict(row) for row in db.execute("""
        SELECT id,title,location,status FROM tickets
        WHERE status NOT IN ('completed','closed') AND (?<>'staff' OR reporter_id=?)
        AND (?='' OR category=?) ORDER BY updated_at DESC,id DESC
    """, (user["role"], user["id"], category, category))
        if re.sub(r"\s+", "", row["location"]) == location]
    similarity = matcher(title, [title] + [item["title"] for item in candidates])
    ranked = sorted(candidates, key=lambda item: similarity(item["title"]), reverse=True)
    return [item for item in ranked if similarity(item["title"]) >= 0.20][:2]


def cases(db, title, category):
    if not category or not title:
        return []
    # 仅复用本来就向所有员工开放的已完工维修记录。
    rows = [dict(row) for row in db.execute("""
        SELECT id,title,category FROM repairs WHERE category=? ORDER BY date DESC,id DESC LIMIT 100
    """, (category,))]
    similarity = matcher(title, [title] + [item["title"] for item in rows])
    ranked = sorted(rows, key=lambda item: similarity(item["title"]), reverse=True)
    return [item for item in ranked if similarity(item["title"]) >= 0.15][:2]


def draft(db, user, body):
    raw = field(body, "text", "故障描述")
    text = CONTACT.sub("【号码已隐藏】", raw)
    source = "member" if MEMBER.search(text) else "staff"
    location, title = extract(text)
    category, reason = infer_category(db, text)
    reasons = []
    if reason:
        reasons.append(reason)
    if not location:
        reasons.append("请补充具体地点")
    if text != raw:
        reasons.append("已隐藏疑似号码，请检查其他个人信息")
    return {
        "title": title, "location": location, "category": category, "description": text,
        "source": source, "reasons": reasons,
        "matches": duplicates(db, user, location, title, category),
        "cases": cases(db, title, category),
    }
