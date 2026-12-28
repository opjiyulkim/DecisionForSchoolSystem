#!/usr/bin/env python3
"""나이스 교육정보 개방 포털의 1학년 시간표를 받아, 학교마다 모든 반이 배우는 과목을 data/neis_2026_grade1.csv 에 적습니다.

사용법: python3 scripts/first_year.py <폴더> [교육청 코드 …]   # 교육청 코드를 적으면 그 교육청만 받습니다
        python3 scripts/build_data.py                         # 웹앱 자료로 바꾸기

포털(https://open.neis.go.kr)의 데이터셋 "고등학교시간표"를 두 학기에서 한 주씩 받습니다. 같은 한 주가 되풀이되므로 한 주면 됩니다.
서울과 경기는 한꺼번에 받으면 응답이 없어서, 편제표가 없는 일반고와 자율고만 학교마다 받습니다.
이미 받은 파일은 건너뛰고, 받은 파일은 레포에 넣지 않습니다."""
import csv, io, re, sys, time, urllib.parse, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from plan_names import key
from read_neis import NOT_CLASS

DATA = Path(__file__).resolve().parent.parent / "data"
PORTAL = "https://open.neis.go.kr/portal/data"
YEAR, WEEKS = "2026", {"1": ["20260406", "20260407", "20260408", "20260409", "20260410"], "2": ["20261019", "20261020", "20261021", "20261022", "20261023"]}
BIG = {"B10", "J10"}
COMMON = re.compile(r"(공통|기본)(국어|수학|영어)|통합(사회|과학)|과학탐구실험|한국사")  # 모두가 배우는 공통 과목은 적지 않습니다
EVENT = re.compile(r"휴업|기념일|체험|자기주도|야영|수련|활동|고사|행사|방학|자습|재량")
web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor())


def rows(path):
    text = path.read_bytes().decode("utf-8-sig", errors="replace")
    return list(csv.DictReader(io.StringIO(text[text.index("시도교육청코드"):]))) if "시도교육청코드" in text else []


def fetch(job):
    """job: (저장할 파일, 교육청 코드, 학교명 또는 "", 학기, 첫날, 끝날)"""
    path, office, school, sem, first, last = job
    if path.exists() and path.stat().st_size > 100:
        return ""
    form = [("rows", "100"), ("infId", "OPEN18620200826103326268120"), ("infSeq", "1"), ("downloadType", "C"), ("ATPT_OFCDC_SC_CODE", office), ("SCHUL_NM", school), ("AY", YEAR), ("SEM", sem),
            ("ALL_TI_YMD", first), ("ALL_TI_YMD", last), ("ALL_TI_YMD_DAYS", "365"), ("DGHT_CRSE_SC_NM", ""), ("ORD_SC_NM", ""), ("DDDEP_NM", ""), ("GRADE", "1"), ("CLRM_NM", ""), ("CLASS_NM", ""), ("PERIO", "")]
    ask = urllib.request.Request(f"{PORTAL}/sheet/downloadSheetData.do", urllib.parse.urlencode(form).encode(), {"User-Agent": "Mozilla/5.0", "Referer": f"{PORTAL}/service/selectServicePage.do"})
    for wait in (3, 10, 0):
        try:
            with web.open(ask, timeout=120) as r:
                body = r.read()
            if "시도교육청코드".encode() in body:
                path.write_bytes(body)
                return ""
        except OSError:
            pass
        time.sleep(wait)
    return path.name


def main(folder, offices):
    folder.mkdir(parents=True, exist_ok=True)
    with (DATA / "neis_2026_grade2.csv").open(encoding="utf-8-sig", newline="") as f:
        schools = [dict(office=r[3], name=r[1], code=r[2], kind=r[4]) for r in list(csv.reader(f))[1:]]
    with (DATA / "plans.csv").open(encoding="utf-8-sig", newline="") as f:
        planned = {r[2] for r in csv.reader(f) if r[4][:1] == "1"}  # 편제표에 1학년이 있는 학교
    jobs = [(folder / f"{o}-1-{sem}-{day}.csv", o, "", sem, day, day) for sem, days in WEEKS.items() for day in days for o in sorted({s["office"] for s in schools} - BIG)]
    jobs += [(folder / f"{s['office']}-{s['code']}-1-{sem}.csv", s["office"], s["name"], sem, days[0], days[-1]) for s in schools
             if s["office"] in BIG and s["kind"] in ("일반고", "자율고") and s["code"] not in planned for sem, days in WEEKS.items()]
    jobs = [j for j in jobs if not offices or j[1] in offices]
    web.open(f"{PORTAL}/service/selectServicePage.do?infId=OPEN18620200826103326268120&infSeq=1", timeout=60).read()  # 쿠키를 받습니다
    with ThreadPoolExecutor(3) as pool:
        missed = [m for m in pool.map(fetch, jobs) if m]
    print("받지 못한 파일", missed or "없음")

    # 시간표의 학교 코드가 예전 것이면 같은 교육청에 이름이 하나뿐인 학교로 잇습니다 (scripts/read_neis.py 와 같음)
    codes, same = {s["code"] for s in schools}, Counter((s["office"], s["name"]) for s in schools)
    named = {(s["office"], s["name"]): s["code"] for s in schools if same[s["office"], s["name"]] == 1}
    rooms, taught, spell = defaultdict(set), defaultdict(lambda: defaultdict(set)), defaultdict(Counter)
    for path in sorted(folder.glob("*.csv")):
        for r in rows(path):
            code = r["행정표준코드"] if r["행정표준코드"] in codes else named.get((r["시도교육청코드"], r["학교명"]))
            name, room = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", r["수업내용"]).strip(), (r["학과명"], r["학급명"])
            if not code or r["학년"] != "1" or name in NOT_CLASS or EVENT.search(name):
                continue
            if COMMON.search(name):
                rooms[code].add(room)  # 공통 과목을 듣는 반만 셉니다
            else:
                taught[code][key(name)].add(room)
                spell[key(name)][name] += 1
    out = []
    for s in schools:  # 반 이름이 빈 줄은 이동수업입니다. 어느 반인지 알 수 없어 세지 않고, 반이 하나뿐인 학교에서만 그 반의 수업으로 봅니다
        named_rooms = {c for c in rooms[s["code"]] if c[1]}
        if len(named_rooms) == 1:
            for c in taught[s["code"]].values():
                c |= named_rooms if any(not x[1] for x in c) else set()
        rooms[s["code"]] = named_rooms or rooms[s["code"]]
        n = len(rooms[s["code"]])
        found = sorted(((len(c & rooms[s["code"]]), spell[k].most_common(1)[0][0]) for k, c in taught[s["code"]].items()), key=lambda x: (-x[0], x[1]))
        if n:
            out.append([s["office"], s["code"], s["name"], n, "|".join(name for c, name in found if c >= 0.9 * n), "|".join(f"{name}:{c}" for c, name in found if 0 < c < 0.9 * n)])
    with (DATA / "neis_2026_grade1.csv").open("w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["교육청코드", "표준학교코드", "학교명", "1학년 반 수", "모든 반이 배우는 과목", "일부 반의 시간표에만 있는 과목:반 수"], *out])
    print("1학년 시간표가 있는 학교", len(out), "/", len(schools), dict(sorted(Counter(r[0] for r in out).items())))


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:]) if len(sys.argv) > 1 else sys.exit(__doc__)
