#!/usr/bin/env python3
"""나이스 교육정보 개방 포털에서 받은 고등학교시간표 CSV로 data/neis_2026_grade2.csv 의 빈 학기를 채웁니다.

사용법: python3 scripts/read_neis.py <받은 CSV>...
        python3 scripts/build_data.py            # 웹앱 자료로 바꾸기

포털(https://open.neis.go.kr)의 데이터셋 "고등학교시간표"에서 교육청, 학년도, 학기, 학년(2), 날짜(20260406처럼)를 넣고 찾은 뒤
"파일변환저장"의 "전체"를 누르면 받을 수 있습니다. 받은 파일은 레포에 넣지 않습니다. 이미 채워진 학기는 바꾸지 않습니다."""
import csv, io, re, sys
from collections import Counter, defaultdict
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / "data" / "neis_2026_grade2.csv"
NOT_CLASS = {"", "토요휴업일", "자율·자치활동", "동아리활동", "진로활동", "봉사활동"}


def read(path):
    """받은 CSV의 2학년 줄 -> (교육청 코드, 학교 코드, 학교명, 학기, 수업 이름)"""
    text = Path(path).read_bytes().decode("utf-8-sig", errors="replace")
    for r in csv.DictReader(io.StringIO(text[text.index("시도교육청코드"):])):  # 첫 줄 앞에 깨진 글자가 붙어 있습니다
        name = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", r["수업내용"]).strip()  # "[보강]문학" → "문학"
        if r["학년"] == "2" and name not in NOT_CLASS:
            yield r["시도교육청코드"], r["행정표준코드"], r["학교명"], r["학기"], name


def main(paths):
    with FILE.open(encoding="utf-8-sig", newline="") as f:
        head, *rows = csv.reader(f)
    codes, same = {r[2] for r in rows}, Counter((r[3], r[1]) for r in rows)
    # 전남광주통합특별시교육청이 생기면서(2026년 7월 1일) 학교 코드가 바뀌었는데, 1학기 시간표에는 예전 코드가 적혀 있습니다.
    # 모르는 코드는 같은 교육청에 이름이 하나뿐인 학교로 잇습니다.
    named = {(r[3], r[1]): r[2] for r in rows if same[r[3], r[1]] == 1}
    got = defaultdict(Counter)
    for path in paths:
        for office, code, school, sem, name in read(path):
            got[code if code in codes else named.get((office, school)), sem][name] += 1
    filled, left = Counter(), []
    for r in rows:
        for sem in "12":
            col = 6 + int(sem)
            if not r[col] and got[r[2], sem]:  # 많이 나오는 수업부터 적습니다
                r[col] = "|".join(n for n, _ in sorted(got[r[2], sem].items(), key=lambda p: (-p[1], p[0])))
                filled[r[0], sem] += 1
            elif not r[col]:
                left.append(f"{r[1]} {sem}학기")
    with FILE.open("w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([head, *rows])
    print("채운 학기", dict(filled), "| 아직 빈 학기", left or "없음")


if __name__ == "__main__":
    main(sys.argv[1:]) if len(sys.argv) > 1 else sys.exit(__doc__)
