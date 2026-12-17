"""本地维修分类。仅使用人工编写的短句与已完工的分类标题，不持久化模型。"""

import math
import re
from collections import Counter

from suggestions import SPECIALTIES, grams


# 每条短句为独立合成样本，按类计算字符片段的出现次数。
EXAMPLES = {
    "空调": (
        "空调内机漏水", "中央空调不制冷", "风机盘管有异响", "冷气开了还是闷热",
        "出风口往下滴水", "遥控器打不开空调", "室外机噪音大", "制热没有暖风",
        "冷凝水管堵塞", "室内机结冰", "制冰机不出冰", "暖气没有温度",
    ),
    "水电": (
        "淋浴喷头没热水", "马桶堵住无法冲水", "台盆水龙头一直滴水", "淋浴房花洒漏水",
        "配电箱反复跳闸", "插座没有电", "走廊感应灯不亮", "水管爆裂",
        "洗手池下水很慢", "灯泡频闪", "照明线路断电", "排水口返水",
    ),
    "场馆设施": (
        "球网松脱", "跑步机皮带打滑", "球场地胶开裂", "篮筐松动",
        "球架歪了", "健身器械钢索断掉", "木地板翘起", "网柱倒了",
        "篮板出现裂缝", "乒乓球台破损", "杠铃架螺丝松了", "羽毛球网有破洞",
    ),
    "音响灯光": (
        "麦克风断断续续", "音箱没有声音", "无线话筒啸叫", "调音台接口接触不良",
        "音响杂音很大", "舞台灯熄灭", "返听声音太小", "摇头灯失灵",
        "音频线损坏", "功放没有声音", "喇叭一直有电流声", "麦克风无法扩音",
    ),
}


def classify(text, history=()):
    """先检查明确设备和跨类冲突，再用多项式朴素贝叶斯处理省略设备名的描述。"""
    text = re.sub(r"\s+", "", text.lower())
    # “淋浴房空调”中的淋浴房指地点。把地点当设备会造成跨类误判。
    text = re.sub(r"淋浴(?:房|间|区)", " ", text)
    hits = {}
    for name, words in SPECIALTIES.items():
        found = [w for w in words.split() if w in text]
        if found:
            hits[name] = max(found, key=len)
    if len(hits) > 1:
        return "", "涉及多类设备，请分别核对报修类别"
    if hits:
        name, device = next(iter(hits.items()))
        return name, f"设备词「{device}」匹配{name}"

    by_class = {name: Counter() for name in EXAMPLES}
    for name, samples in EXAMPLES.items():
        for sample in samples:
            by_class[name].update(grams(sample))
    for name, title in history:
        if name in by_class:
            by_class[name].update(grams(title))
    vocab = set().union(*by_class.values())
    # 过滤无信息片段与词表外片段，避免靠地点或长描述硬猜。
    features = {k for k in grams(text) if k in vocab and
                k not in {"场馆", "球场", "羽毛", "毛球", "羽毛球", "乒乓", "乓球", "乒乓球",
                          "健身", "舞台", "更衣", "游泳", "设备", "大厅", "二楼", "一楼"}}
    if len(features) < 2:
        return "", ""
    scores = []
    for name, counts in by_class.items():
        denominator = sum(counts.values()) + len(vocab)
        score = sum(math.log((counts[f] + 1) / denominator) for f in sorted(features))
        scores.append((score, name))
    scores.sort(reverse=True)
    score, winner = scores[0]
    # 这里比较两个类别的似然比，不将它当成真实准确率。
    if score - scores[1][0] < math.log(4):
        return "", ""
    signals = sorted(features & by_class[winner].keys(), key=lambda k: (-len(k), text.find(k)))
    if not signals:
        return "", ""
    return winner, f"本地分类模型根据「{signals[0]}」等片段建议{winner}，请核对"


def infer_category(db, text):
    # 每类最多使用近期 40 个不同标题，避免单个高频故障垄断词表。
    def history():
        for category in EXAMPLES:
            for row in db.execute("""SELECT title FROM repairs WHERE category=?
                                      GROUP BY title ORDER BY MAX(id) DESC LIMIT 40""", (category,)):
                yield category, row[0]
    return classify(text, history())
