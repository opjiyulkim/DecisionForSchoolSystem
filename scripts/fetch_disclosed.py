#!/usr/bin/env python3
"""학교알리미(https://www.schoolinfo.go.kr)에 공시된 학교 교육과정 문서를 내려받습니다. 사용법: python3 scripts/fetch_disclosed.py <폴더>

모든 학교가 해마다 4월에 "학교교육과정 편성·운영 및 평가에 관한 사항"을 공시합니다. 교육청에 낸 편제표가 없거나 2·3학년 네 학기를 다 채우지 못한
일반고와 자율고의 첨부 파일(hwp, hwpx, pdf, xlsx)만 <폴더>/si/ 에 받고, 학교 목록을 <폴더>/si-list.json 에 적습니다. 이미 받은 학교는 건너뜁니다.
원본은 레포에 넣지 않습니다. 화면에 나오는 작성자 이름 같은 개인 정보는 저장하지 않습니다."""
import csv, http.cookiejar, json, re, sys, time, urllib.parse, urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
SITE, YEAR = "https://www.schoolinfo.go.kr", "2026"
SIDO = {"1100000000": "B10", "2600000000": "C10", "2700000000": "D10", "2800000000": "E10", "3000000000": "G10", "3100000000": "H10", "3611000000": "I10", "4100000000": "J10", "5100000000": "K10",
        "4300000000": "M10", "4400000000": "N10", "5200000000": "P10", "1200000000": "Q10", "4700000000": "R10", "4800000000": "S10", "5000000000": "T10"}  # 1200000000은 전남광주통합특별시
ITEM = dict(GS_HANGMOK_CD="14", GS_HANGMOK_NO="2-가", GS_HANGMOK_NM="학교교육과정 편성ㆍ운영 및 평가에 관한 사항", GS_BURYU_CD="JG100", JG_BURYU_CD="JG020", JG_HANGMOK_CD="05", JG_GUBUN="1",
            JG_YEAR2="", GS_TYPE="Y", JG_YEAR=YEAR, SORT="BR", CHOSEN_JG_YEAR=YEAR, PRE_JG_YEAR=YEAR, LOAD_TYPE="single")
KINDS = [(b"\xd0\xcf\x11\xe0", "hwp"), (b"%PDF", "pdf"), (b"PK", "zip")]


def ask(url, form=None, web=None):
    for wait in (2, 6, 0):
        try:
            request = urllib.request.Request(SITE + url, urllib.parse.urlencode(form).encode() if form else None, {"User-Agent": "Mozilla/5.0", "Referer": f"{SITE}/ei/ss/pneiss_a03_s0.do", "X-Requested-With": "XMLHttpRequest"})
            with (web or urllib.request.build_opener()).open(request, timeout=90) as r:
                return r.read()
        except OSError:
            if not wait:
                raise
            time.sleep(wait)


def text(data):
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("cp949", "replace")


def schools(want):
    """받을 학교 {(교육청, 이름): [줄]}을 학교알리미의 학교와 잇습니다"""
    places = [(sido, office, g["ADDR_CD_ID"], g["ADRCD_ID_LAST_NM"]) for sido, office in SIDO.items() if any(office in k[0] for k in want)
              for g in json.loads(ask("/ei/ss/pneiss_a03_s0_sigungu_json.do", {"SIDO_CODE": sido})) or [dict(ADDR_CD_ID=sido, ADRCD_ID_LAST_NM="")]]
    look = lambda p: json.loads(ask("/ei/ss/pneiss_a03_s0_school_json.do", {"HG_JONGRYU_GB": "04", "SIDO_CODE": p[0], "GUGUN_CODE": p[2]}))
    out = {}
    with ThreadPoolExecutor(4) as pool:
        for (_, office, _, place), found in zip(places, pool.map(look, places)):
            for s in found:
                for o in ("Q10", "F10") if office == "Q10" else (office,):
                    for r in want.get((o, re.sub(r"\s", "", s["SHL_NM"])), []):
                        if not place or r[6].split()[-1] in place or place.split()[-1] in r[6] or len(r[6].split()) < 2:
                            out[r[2]] = dict(id=s["SHL_IDF_CD"], code=r[2], name=r[1], region=re.sub(r"교육청$", "", r[0]))
    return list(out.values())


def save(school, folder):
    """한 학교의 첨부 파일을 <학교 코드>-<차례>.<형식>으로"""
    if school["code"] in {p.name.split("-")[0] for p in folder.glob(f"{school['code']}-*")}:
        return
    web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    page = text(ask("/ei/pp/Pneipp_b14_s0p.do?" + urllib.parse.urlencode(dict(ITEM, HG_NM=school["name"], SHL_IDF_CD=school["id"])), web=web))
    form = re.search(r'<form[^>]*id="eiFileDownForm"[\s\S]*?</form>', page)
    fields = dict(re.findall(r'name="([^"]+)"[^>]*value="([^"]*)"', form[0])) if form else {}
    for number in dict.fromkeys(re.findall(r"getEiFile14\(\s*'?(\d+)'?\s*\)", page)):
        data = ask("/servlets/EiFileDownLoad.do", {**fields, "FILE_SEQ": number}, web)
        (folder / f"{school['code']}-{number}.{next((k for sign, k in KINDS if data.startswith(sign)), 'bin')}").write_bytes(data)
    time.sleep(0.3)  # 누리집에 부담을 주지 않게 천천히


def main(folder):
    with (DATA / "plans.csv").open(encoding="utf-8-sig", newline="") as f:
        done = Counter(r[2] for r in csv.reader(f) if r[3] == YEAR and r[4][0] != "1" and not re.match(r"[0-9a-f]{8}-", r[8]))  # 교육청에 낸 표로 채운 학기 수
    want = {}
    with (DATA / "neis_2026_grade2.csv").open(encoding="utf-8-sig", newline="") as f:
        for r in list(csv.reader(f))[1:]:
            if r[4] in ("일반고", "자율고") and done[r[2]] < 4:
                want.setdefault((r[3], re.sub(r"\s", "", r[1])), []).append(r)
    rows = schools(want)
    (folder / "si").mkdir(parents=True, exist_ok=True)
    (folder / "si-list.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    print("받을 학교", sum(map(len, want.values())), "| 학교알리미에서 찾은 학교", len(rows))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda s: save(s, folder / "si"), rows))


if __name__ == "__main__":
    main(Path(sys.argv[1])) if len(sys.argv) > 1 else sys.exit(__doc__)
