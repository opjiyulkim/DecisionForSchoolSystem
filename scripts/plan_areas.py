#!/usr/bin/env python3
"""안내서에 없는 과목이 어느 교과인지, 편성표 원본의 교과(군) 칸에서 세어 data/plan_areas.csv 에 적습니다. 사용법: python3 scripts/plan_areas.py <원본 폴더>

read_plans.py 가 원본 폴더에 남긴 *-cells.json 을 읽으므로 그다음에 돌립니다. 교과 칸을 함께 읽는 서울, 대구, 부산, 광주, 경남 표만 봅니다.
이름으로 짐작하지 않습니다. 두 번 이상 나오고 열에 여덟 이상 한 교과로 모인 과목만 적습니다. 안내서에 교과가 있는 과목으로 재 보면 틀린 것이 없었습니다."""
import csv, json, re, sys, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
AREAS = [("기타", "기술|가정|정보|외국어|한문|교양"), ("사회", "사회|역사|도덕"), ("국어", "국어"), ("수학", "수학"), ("영어", "영어"), ("과학", "과학"), ("체육", "체육"), ("예술", "예술|음악|미술")]
key = lambda s: re.sub(r"[‧∙•․･⋅ᆞㆍ・·*★☆■◆●○◎※#]", "", unicodedata.normalize("NFKC", re.sub(r"\s", "", s))).upper()


def area(text):
    """교과(군) 칸의 글이 가리키는 교과 하나. "국어·영어·수학"처럼 여럿이면 None"""
    text = re.sub(r"\s", "", text or "")
    found = [name for name, words in AREAS if len(text) <= 30 and re.search(words, text if name == "기타" else text.replace("외국어", ""))]
    return found[0] if len(found) == 1 else None


def count(folder):
    votes, cells = defaultdict(Counter), lambda z: json.loads((folder / f"{z}-cells.json").read_text(encoding="utf-8")).values()
    for d in cells("bs"):
        for r in d["rows"]:
            if len(r) > 4 and area(r[2]):
                votes[key(r[4])][area(r[2])] += 1
    for z in ("sl", "dg", "gj", "gn"):
        for d in cells(z):
            for r in d["rows"] if isinstance(d, dict) else []:
                left = r.get("left") or []
                a = next((x for x in map(area, left[1:2] + left[:1]) if x), None)
                if a and r.get("name"):
                    votes[key(r["name"])][a] += 1
    return votes


def main(folder):
    ref = json.loads((DATA.parent / "assets" / "data" / "reference.json").read_text(encoding="utf-8"))
    votes, known = count(folder), {"국어", "수학", "영어", "과학", "체육", "예술", "사회"}
    wrong = [s["name"] for s in ref["subjects"] if key(s["name"]) in votes and votes[key(s["name"])].most_common(1)[0][0] != (s["group"] if s["group"] in known else "기타")]
    assert not wrong, f"안내서와 교과가 다른 과목: {wrong}"
    rows = []
    for name in ref["extras"]:
        seen = votes.get(key(name))
        top, n = seen.most_common(1)[0] if seen else ("", 0)
        if n >= 2 and n >= 0.8 * sum(seen.values()):
            rows.append([name, top, n])
    with (DATA / "plan_areas.csv").open("w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["과목", "교과", "그 교과로 적힌 표의 수"], *sorted(rows, key=lambda r: (-r[2], r[0]))])
    print("안내서에 없는 과목", len(ref["extras"]), "| 교과를 확인한 것", len(rows))


if __name__ == "__main__":
    main(Path(sys.argv[1])) if len(sys.argv) > 1 else sys.exit(__doc__)
