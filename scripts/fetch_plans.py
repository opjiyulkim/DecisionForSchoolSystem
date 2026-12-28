#!/usr/bin/env python3
"""학교별 교육과정 편성표 원본을 교육청 누리집에서 내려받습니다. 사용법: python3 scripts/fetch_plans.py <폴더> [gg jb ic sl dg gj bs]

gg 경기: 경기도교육청 고교학점제 지원 누리집 (PDF) / jb 전북: 전북특별자치도교육청 고교학점제 지원센터 (엑셀)
ic 인천: 인천광역시교육청 교육과정편성표 작성시스템 (엑셀) / sl 서울: 서울고교학점제지원센터 (PDF)
dg 대구: 대구광역시교육청 고교학점제지원센터 (PDF) / gj 광주: 전남광주통합특별시교육청 교육과정 누리집 (PDF)
bs 부산: 부산고교학점제 지원센터 (웹 표) / 경남은 scripts/fetch_gyeongnam.cjs 로 받습니다
지역을 적지 않으면 모두 받습니다. 이미 받은 파일은 건너뜁니다. 원본은 레포에 넣지 않습니다."""
import html, json, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

GG, JB, IC = "https://more.goe.go.kr/hagjeomje", "https://www.jbecredit.kr/school/curriculum", "https://ice-curriculum.kr/hs/school/curriculum"
SL, DG = "https://seoulhsc.sen.go.kr/fus", "https://www.dge.go.kr/hakjeom/ec/view"
GJ, BS = "https://cic.jge.go.kr/xboard/board.php", "https://home.pen.go.kr/hscredit/ad/hs"
SINCE = "2026"  # 앱은 2026년 입학생 편성표부터 씁니다. 그 전 해의 파일에는 이 학년의 표가 없습니다


web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor())  # 대구 누리집은 첫 화면에서 받은 쿠키가 있어야 목록을 줍니다


def get(url, form=None):
    data = urllib.parse.urlencode(form).encode() if form else None
    for wait in (2, 5, 0):
        try:
            with web.open(urllib.request.Request(url, data, {"User-Agent": "Mozilla/5.0"}), timeout=40) as r:
                return r.read()
        except OSError:
            if not wait:
                raise
            time.sleep(wait)


def gyeonggi():
    page = get(f"{GG}/subList/30300002494").decode("utf-8", "replace")
    tree, _ = json.JSONDecoder().raw_decode(page[page.index("{", page.index("const SCHOOL_LIST")):])
    out = []

    def walk(x):
        for y in x.values() if isinstance(x, dict) else x:
            if isinstance(y, dict) and "links" in y:
                for year, link in y["links"].items():  # "2026 입학생": "fnFileView('pdf','번호','파일 이름')"
                    m = re.match(r"fnFileView\('pdf','(\d+)'", link)
                    if m:
                        out.append(dict(id=m[1], name=y["name"], year=year[:4]))
            elif isinstance(y, (dict, list)):
                walk(y)
    walk(tree)
    return out


def board(url, name):
    """전북과 인천이 함께 쓰는 목록. url(쪽 번호)를 0쪽부터 읽고, 새것이 없으면 멈춥니다. name은 학교 이름이 적힌 칸"""
    out = {}
    for page in range(100):
        text, before = get(url(page)).decode("utf-8", "replace"), len(out)
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S):
            m = re.search(r"/school/curriculum/excel/(\d+)", row)
            cells = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
            if m and cells[0] >= SINCE:
                out[m[1]] = dict(id=m[1], name=cells[name], year=cells[0], kind=cells[2])
        if len(out) == before:
            break
    return out


def jeonbuk():  # 최근 해부터 나오는 목록
    return list(board(lambda page: f"{JB}/list?page={page}", 4).values())


def incheon():  # 고친 날짜 순서라서 해마다 따로 찾습니다. kind는 "일반", "과학중점"처럼 과정 이름
    found = {}
    for year in range(int(SINCE), int(SINCE) + 3):
        found.update(board(lambda page: f"{IC}/list?fYear={year}&page={page}", 1))
    return list(found.values())


def read(url, form=None):
    return get(url, form).decode("utf-8", "replace")


def each(work, items):
    """items를 넷씩 나란히 처리해 결과를 한 목록으로 잇습니다"""
    with ThreadPoolExecutor(4) as pool:
        return [x for out in pool.map(work, items) for x in out]


def seoul():
    """학교군마다 학교 번호를 모으고, 학교 화면의 표에서 입학 연도마다 파일을 찾습니다. kind는 "일반과정", "과학중점"처럼 과정 이름"""
    top, schools = f"{SL}/MI000000000000000062/hscredit", {}
    for area in dict.fromkeys(re.findall(r'data-value="([^"]+)"', read(f"{top}/highSchool.do"))):
        schools.update(re.findall(r"""fncView\('(\d+)'\)">\s*([^<]+?)\s*<""", read(f"{top}/highSchoolView.do", {"data-value": area})))

    def files(school):
        table = next(t for t in re.findall(r"<table.*?</table>", read(f"{top}/highSchoolView.do?highSchool_seq={school[0]}"), re.S) if "입학</th>" in t)
        years, out = re.findall(r"(\d{4})입학</th>", table), []
        for row in re.findall(r"<tr>(.*?)</tr>", table, re.S):
            for year, cell in zip(years, re.findall(r"<td>(.*?)</td>", row, re.S)):
                m = re.search(r"""title="([^"]*)"[^>]*fileDown\('(\d+)',\s*'(\d+)',\s*'([^']+)'\)""", cell)
                if m and year >= SINCE:
                    out.append(dict(id="-".join(m.groups()[1:]), name=school[1], year=year, kind=m[1]))
        return out
    return each(files, schools.items())


def daegu():
    read(f"{DG}/selectSchlList.do?mi=10510")  # 처음에는 로그인 확인 화면이 나오고 쿠키를 받습니다
    schools = set(re.findall(r'<li class="(?:all|man|girl)"[^>]*data-sn="(\d+)"[^>]*data-val="([^"]+)"', read(f"{DG}/selectSchlList.do?mi=10510")))

    def files(school):
        try:
            found = json.loads(read(f"{DG}/selectSchlRgnViewInfo.do", dict(zip(("schlSn", "schlRgnSe"), school))))["fileInfo"]
        except (KeyError, ValueError):  # 파일을 올리지 않은 학교
            return []
        return [dict(id=f"{f['fileKey']}-{f['schlSn']}", name=f["schlNm"], year=f["fileYear"]) for f in found if f["fileSize"] and f["fileYear"] >= SINCE]
    return each(files, sorted(schools))


def gwangju():
    """해마다 게시판이 따로 있습니다. 글 하나에 입학 연도별 파일이 함께 붙어 있어, 같은 입학 연도는 가장 새 글의 것을 씁니다"""
    boards = {year: n for n, year in re.findall(r"tbnum=(\d+)\"[^>]*>[^<]*교육과정 편성표\((\d\d)년도\)", read(f"{GJ}?tbnum=55")) if "20" + year >= SINCE}
    posts = []
    for year, n in sorted(boards.items()):
        first = read(f"{GJ}?mode=list&tbnum={n}&page=1")
        pages = [first, *each(lambda k: [read(f"{GJ}?mode=list&tbnum={n}&page={k}")], range(2, max(map(int, re.findall(r"page=(\d+)", first))) + 1))]
        for row in re.findall(r"<tr.*?</tr>", "".join(p[p.find("<tbody"):] for p in pages), re.S):
            cells = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<td.*?</td>", row, re.S)]
            m = re.search(r"mode=view&(?:amp;)?number=(\d+)", row)
            if m and "고등학교" in cells[1]:
                posts.append((int(m[1]), n, cells[1]))

    def files(post):
        out = []
        for m in re.finditer(rf'mode=downpost[^"]*number={post[0]}&amp;file_num=(\d+)"[^>]*>(.*?)</a>', read(f"{GJ}?mode=view&number={post[0]}&tbnum={post[1]}"), re.S):
            name = html.unescape(re.sub(r"<[^>]+>|\s", "", m[2]))
            year = re.search(r"(20\d\d)(?:학년도|년도|년)?입학생", name)
            if year and year[1] >= SINCE and ".pdf" in name.lower() and "직업" not in name:
                out.append(dict(id=f"{post[1]}-{post[0]}-{m[1]}", name=post[2], year=year[1], post=post[0]))
        return out
    newest = {}
    for f in sorted(each(files, sorted(set(posts))), key=lambda f: f["post"]):
        newest[f["name"], f["year"]] = f
    return list(newest.values())


def busan():
    """학교를 고르면 표가 나오는 화면입니다. kind는 "통합교육과정"처럼 학교가 붙인 과정 이름"""
    return [dict(id=f"{x['ecusSchlCd']}_{x['fdPartCode']}", name=x["schlNm"], year=str(year), kind=x["fdPartName"])
            for year in range(int(SINCE), int(SINCE) + 3) for x in json.loads(read(f"{BS}/selectEcusSchlListAjax.do", {"fdWorkYear": year}))]


SITES = {"sl": (seoul, lambda f: "{}/file/down0010f.do?attach_file_id={}&file_seq={}&alias_name={}&menuFlag=highUniv".format(SL, *f["id"].split("-")), "pdf", b"%PDF"),
         "dg": (daegu, lambda f: "{}/fileDown.do?fileKey={}&schlSn={}".format(DG, *f["id"].split("-")), "pdf", b"%PDF"),
         "gj": (gwangju, lambda f: "{}?mode=downpost&tbnum={}&number={}&file_num={}".format(GJ, *f["id"].split("-")), "pdf", b"%PDF"),
         "bs": (busan, lambda f: "{}/currList.do?mi=17418&fdChasu=1&fdWorkYear={}&fdSchoolCode={}&fdPartCode={}".format(BS, f["year"], *f["id"].split("_")), "html", "학교지정".encode()),
         "gg": (gyeonggi, lambda f: f"{GG}/module/upload/file/fileDown.do?atchFileId={f['id']}&fileSn=0", "pdf", b"%PDF"),
         "jb": (jeonbuk, lambda f: f"{JB}/excel/{f['id']}", "xlsx", b"PK\x03\x04"), "ic": (incheon, lambda f: f"{IC}/excel/{f['id']}", "xlsx", b"PK\x03\x04")}


def main(folder, only):
    for name in only or SITES:
        rows, url, ext, sign = SITES[name][0](), *SITES[name][1:]
        (folder / name).mkdir(parents=True, exist_ok=True)
        (folder / f"{name}-list.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")

        def save(row):
            path = folder / name / f"{row['id']}.{ext}"
            if path.exists():
                return "있음"
            data = get(url(row))
            if not data.startswith(sign) and not (ext == "html" and sign in data):
                return f"파일이 아님 {row}"
            path.write_bytes(data)
            time.sleep(0.2)  # 누리집에 부담을 주지 않게 천천히
            return "받음"

        with ThreadPoolExecutor(4) as pool:
            done = list(pool.map(save, rows))
        print(name, len(rows), {k: done.count(k) for k in sorted(set(done))})


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])
