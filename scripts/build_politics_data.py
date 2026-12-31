# -*- coding: utf-8 -*-
"""
合并考研政治五大科目 26 章必背考点数据，自动规范化并增强标注：
- 重点选择题考点 (isChoiceKey) + 选择题避坑提示
- 重点问答题/分析题考点 (isEssayKey) + 问答题踩分指引
生成移动端离线 JSON：www/data/politics_chapters.json
"""
import json
import os
import re
from data_part1 import CHAPTERS_PART1
from data_part2 import CHAPTERS_PART2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "www", "data")
os.makedirs(OUT_DIR, exist_ok=True)

SUBJECTS = [
    {"id": "mayuan", "name": "马克思主义基本原理", "short": "马原", "score": "约24分", "color": "#2563EB"},
    {"id": "maozhongte", "name": "毛中特概论", "short": "毛中特", "score": "约20分", "color": "#DC2626"},
    {"id": "xishixiang", "name": "习近平新时代中国特色社会主义思想概论", "short": "新思想", "score": "约22分", "color": "#EA580C"},
    {"id": "shigang", "name": "中国近现代史纲要", "short": "史纲", "score": "约14分", "color": "#7C3AED"},
    {"id": "sixiu", "name": "思想道德与法治", "short": "思修法基", "score": "约16分", "color": "#059669"},
]

# 按科目提供针对性的问答题/分析题踩分模板指引
ESSAY_GUIDES_BY_SUBJECT = {
    "mayuan": "问答题答题套路：①先亮明原理名称与核心内容；②紧扣材料分析该原理如何体现（结合关键词）；③落脚方法论（我们在实践中应当如何按规律办事/坚持辩证思维）。",
    "maozhongte": "问答题答题套路：①点明理论提出的历史背景与核心论断；②阐述该理论对当时革命/建设/改革的决定性意义；③联系新时代实践说明其当代价值。",
    "xishixiang": "问答题答题套路：①总述核心战略定位与“为什么”（时代意义）；②分点列出关键举措与制度优势（“怎么办”）；③结合材料热点回扣中国式现代化与人民立场。",
    "shigang": "问答题答题套路：①交代关键历史节点与背景对比（为何必须如此选择）；②概括党和人民的伟大实践与历史性转折意义；③升华至“历史和人民的选择”及新时代启示。",
    "sixiu": "问答题答题套路：①阐述思想道德/法治核心原理与价值内涵；②结合材料中青年榜样或社会现象剖析意义；③落脚当代青年应当如何践行（把小我融入大我/尊法学法守法用法）。",
}

# 明确标为必考问答题的补充重点 ID（确保各科问答题高频核心全覆盖）
EXTRA_ESSAY_IDS = {
    "p7_2", "p8_1", "p8_4", "p9_4", "p10_1", "p12_1", "p13_1",
    "p14_1", "p14_4", "p15_1", "p15_4", "p17_1", "p20_4", "p21_3",
    "p22_2", "p24_1", "p24_3", "p25_2", "p26_2"
}


def classify_point(point: dict, subject_id: str):
    tag = point.get("tag", "")
    pid = point["id"]

    # 识别重点问答题（分析题）考点
    is_essay = (
        ("分析" in tag)
        or ("问答" in tag)
        or ("王炸" in tag)
        or (pid in EXTRA_ESSAY_IDS)
    )

    # 识别重点选择题考点（单选、多选、帽子、对比、时间轴、核心概念均高频出选择题）
    is_choice = (
        ("单选" in tag)
        or ("多选" in tag)
        or ("选择" in tag)
        or ("帽子" in tag)
        or ("对比" in tag)
        or ("时间轴" in tag)
        or ("计算" in tag)
        or ("必背" in tag)
        or ("高频" in tag)
        or ("开篇" in tag)
        or (not is_essay)
    )

    # 某些纯分析题大段表述可突出为“问答题为主”，其余双考词条明确双标注
    if tag in ("分析题必背", "分析题王炸", "当代压轴分析题", "分析题常用", "分析题通用"):
        # 这些仍可能在多选出现，但若想区分清晰，保留“重点问答题”主身份，部分兼顾双考
        if pid in ("p1_4", "p2_2", "p3_3", "p12_2", "p12_3", "p13_2", "p16_4", "p19_4", "p21_2", "p21_4", "p22_3", "p22_4", "p23_2", "p23_4"):
            is_choice = pid in ("p2_2", "p12_2", "p12_3", "p13_2", "p19_4", "p21_2", "p22_3")

    exam_types = []
    if is_choice:
        exam_types.append("choice")
    if is_essay:
        exam_types.append("essay")

    point["isChoiceKey"] = is_choice
    point["isEssayKey"] = is_essay
    point["examTypes"] = exam_types
    if is_essay:
        point["essayGuide"] = ESSAY_GUIDES_BY_SUBJECT.get(subject_id, "")
    return is_choice, is_essay


def build():
    chapters = CHAPTERS_PART1 + CHAPTERS_PART2
    seen_ids = set()
    total_points = 0
    total_blanks = 0
    total_choice_keys = 0
    total_essay_keys = 0
    total_both_keys = 0
    subject_counts = {s["id"]: 0 for s in SUBJECTS}

    for ch in chapters:
        assert ch["id"] not in seen_ids, f"Duplicate chapter id {ch['id']}"
        seen_ids.add(ch["id"])
        subject_counts[ch["subjectId"]] += 1

        point_map = {}
        ch_choice = 0
        ch_essay = 0

        for p in ch["points"]:
            point_map[p["id"]] = p
            total_points += 1
            blanks = re.findall(r"\{\{([^}]+)\}\}", p["content"])
            assert len(blanks) >= 1, f"Point {p['id']} has no {{{{keyword}}}} cloze blanks"
            total_blanks += len(blanks)

            is_c, is_e = classify_point(p, ch["subjectId"])
            if is_c:
                ch_choice += 1
                total_choice_keys += 1
            if is_e:
                ch_essay += 1
                total_essay_keys += 1
            if is_c and is_e:
                total_both_keys += 1

        ch["choiceKeyCount"] = ch_choice
        ch["essayKeyCount"] = ch_essay

        assert ch["mindmap"]["root"] and len(ch["mindmap"]["branches"]) >= 3
        for b in ch["mindmap"]["branches"]:
            assert b["pointId"] in point_map, f"Mindmap branch references unknown pointId {b['pointId']}"
            ref_p = point_map[b["pointId"]]
            # 将选择题/问答题考点标识同步到脉络图分支节点
            b["isChoiceKey"] = ref_p["isChoiceKey"]
            b["isEssayKey"] = ref_p["isEssayKey"]

        assert len(ch["skeletonQuiz"]) >= 2

    payload = {
        "version": "2027.1",
        "title": "考研政治五大科目必背考点与脉络图",
        "subjects": SUBJECTS,
        "stats": {
            "chapters": len(chapters),
            "points": total_points,
            "blanks": total_blanks,
            "choiceKeys": total_choice_keys,
            "essayKeys": total_essay_keys,
            "bothKeys": total_both_keys,
            "bySubject": subject_counts,
        },
        "chapters": chapters,
    }

    out_path = os.path.join(OUT_DIR, "politics_chapters.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    kb = os.path.getsize(out_path) / 1024
    print(f"Built {out_path} ({kb:.1f} KB)")
    print("Stats:", json.dumps(payload["stats"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    build()
