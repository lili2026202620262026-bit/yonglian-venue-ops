"""根据工单描述在本地匹配同类维修人员，不向外发送业务数据。"""

import math
import re
from collections import Counter, defaultdict


# 仅分析问题描述，地点中出现“球场”等词不单独触发推荐。
SPECIALTIES = {
    "空调": "空调 中央空调 制冷 制热 风机盘管 出风 冷气 暖气 冷柜 制冰机",
    "场馆设施": "场馆设施 球场设施 球网 网柱 球架 篮筐 篮板 地胶 木地板 跑步机 健身器械",
    "音响灯光": "音响 音箱 话筒 麦克风 调音台 返听 舞台灯 摇头灯 灯光 音频",
    "水电": "水电 水管 水龙头 下水 淋浴 花洒 喷头 热水器 水阀 马桶 便池 台盆 插座 照明 电灯 感应灯 配电 跳闸",
}


def specialty(text):
    matches = [(max((len(word) for word in words.split() if word in text), default=0), name)
               for name, words in SPECIALTIES.items()]
    matches.sort(reverse=True)
    return matches[0][1] if matches[0][0] > matches[1][0] else ""


def grams(text):
    return Counter(word[i:i+n] for word in re.findall(r"[\w]+", text.lower())
                   for n in (2, 3) for i in range(len(word) - n + 1))


def matcher(query, documents):
    # 混合二、三元字串。平滑 IDF 减少“空调”等同类通用词对排序的影响。
    frequencies = Counter()
    for document in documents:
        frequencies.update(grams(document).keys())
    idf = {term: 1 + math.log((len(documents) + 1) / (count + 1))
           for term, count in frequencies.items()}

    def vector(text):
        values = {term: (1 + math.log(count)) * idf[term]
                  for term, count in grams(text).items() if term in idf}
        norm = math.sqrt(sum(v*v for v in values.values())) or 1
        return {term: v / norm for term, v in values.items()}

    target = vector(query)

    def similarity(text):
        return sum(value * target.get(term, 0) for term, value in vector(text).items())

    return similarity


def suggest(db, ticket):
    from tickets import staff_profiles

    query = ticket["title"] + " " + ticket["description"]
    category = ticket["category"]
    if category == "其他":
        category = specialty(query) or category
    profiles = {w["id"]: " ".join(w["skills"]) + " " + w["note"] for w in staff_profiles(db)
                if any(s == category or specialty(s) == category for s in w["skills"])}
    if not profiles:
        return {"category": category, "workers": []}
    history = defaultdict(list)
    documents = list(profiles.values())
    for job in db.execute("""
        SELECT r.worker_id, r.title, r.note, COUNT(v.id) votes, COALESCE(SUM(v.overall), 0) stars
        FROM repairs r LEFT JOIN reviews v ON v.repair_id=r.id
        WHERE r.category=? GROUP BY r.id ORDER BY r.date DESC, r.id DESC
    """, (category,)):
        if job["worker_id"] in profiles:
            history[job["worker_id"]].append(job)
            documents.append(job["title"] + " " + job["note"])
    similarity = matcher(query, documents)
    ranked = []
    for wid, profile in profiles.items():
        jobs = history[wid]
        examples = [(similarity(j["title"]), similarity(j["title"] + " " + j["note"]), j["title"])
                    for j in jobs]
        # 展示时优先选标题直接命中的工单，排序时也考虑仅备注命中的经验。
        direct, context, title = max(examples, key=lambda item: item[:2], default=(0, 0, ""))
        best = max((max(a, b) for a, b, _ in examples), default=0)
        # 给新师傅保留中性起评分，并限制历史数量带来的加分。
        rating = (8 + sum(j["stars"] for j in jobs)) / (2 + sum(j["votes"] for j in jobs))
        relevance = max(similarity(profile), best)
        score = 0.65 * relevance + 0.25 * rating / 5 + 0.10 * min(len(jobs) / 5, 1)
        ranked.append((score, {"id": wid, "example": title if direct or context else ""}))
    ranked.sort(key=lambda item: (-item[0], item[1]["id"]))
    return {"category": category, "workers": [item for _, item in ranked[:2]]}
