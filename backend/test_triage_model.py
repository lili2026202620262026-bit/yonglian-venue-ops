"""固定的合成回归用例。直接运行本文件可查看每个样例及误差。"""

import unittest

from triage_model import classify, EXAMPLES
from suggestions import specialty


# 这些例句未用于训练。数据量很小且与训练短句同源，不推断线上准确率。
CHECKS = {
    "空调": ("会员说淋浴房空调不工作", "舞蹈室风机盘管漏水", "二楼冷气不够",
           "室外机今天噪音太大", "大厅室内机开始往下滴水", "客人反映温控面板报错"),
    "水电": ("洗手间的花洒掉了", "通道照明一直暗着", "女浴室热水器开不了",
           "洗手池水下不去", "走廊尽头的灯泡频闪", "二楼排水口在往外冒水"),
    "场馆设施": ("篮球架断裂", "三号场的网柱有点歪", "跑步机停住了",
             "健身区杠铃架变形", "教室乒乓球台有裂口", "球场塑胶跑道开胶"),
    "音响灯光": ("话筒开关坏了", "返听有杂音", "调音台上的推子卡住了",
             "多功能厅喇叭没声", "舞台边功放突然没有声音", "功放一直在响电流声"),
    "": ("场馆二楼有个东西坏了", "会员反馈需要帮助", "音箱和插座都坏了", "空调和花洒需要一起检查"),
}


def compare():
    known = sum(len(samples) for name, samples in CHECKS.items() if name)
    for caption, predictor in [("已有设备词匹配", specialty), ("设备词与分类模型", lambda s: classify(s)[0])]:
        good = wrong = missed = deferred = 0
        print(caption)
        for name, samples in CHECKS.items():
            for text in samples:
                label = predictor(text)
                print(f"  {text} → {label or '请确认'} （期望 {name or '请确认'}）")
                if not name:
                    deferred += int(not label)
                elif label == name:
                    good += 1
                elif label:
                    wrong += 1
                else:
                    missed += 1
        print(f"{caption} | 明确类别 {known} 例，命中 {good}，错分 {wrong}，未判 {missed}"
              f" | 模糊或跨类正确留空 {deferred}/{len(CHECKS[''])}")


class TriageTest(unittest.TestCase):
    def test_human_review(self):
        for text in CHECKS[""]:
            with self.subTest(text=text):
                self.assertEqual(classify(text)[0], "")

    def test_equipment_and_location(self):
        self.assertEqual(classify("淋浴房空调漏水")[0], "空调")
        self.assertEqual(classify("羽毛球馆的花洒坏了")[0], "水电")

    def test_cold_start_and_completed_history(self):
        self.assertEqual(classify("二层的室外机响得厉害")[0], "空调")
        self.assertEqual(classify("泳池隔离浮标又断开了")[0], "")
        prior = [("场馆设施", "修补泳池隔离浮标")]
        self.assertEqual(classify("泳池隔离浮标又断开了", prior)[0], "场馆设施")

    def test_no_identical_training_examples(self):
        self.assertTrue(set().union(*EXAMPLES.values()).isdisjoint(set().union(*CHECKS.values())))


if __name__ == "__main__":
    compare()
    unittest.main()
