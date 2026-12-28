#!/usr/bin/env python3
"""교육청에 올라온 학교별 교육과정 편성표를 읽어 data/plans.csv 로 정리합니다.
경기(PDF), 전북·인천(엑셀)은 이 파일에서, 서울·대구·광주·경남(PDF)은 plan_grid.py, 부산(웹 표)은 plan_web.py 로 읽습니다.

사용법: pip install pdfplumber openpyxl
        python3 scripts/fetch_plans.py <폴더>     # 원본 내려받기 (레포에는 넣지 않습니다)
        python3 scripts/read_plans.py <폴더>      # 읽고 확인해서 data/plans.csv 쓰기
        python3 scripts/build_data.py            # 웹앱 자료로 바꾸기

숫자를 어림하지 않습니다. "택 N"을 알 수 없거나 학점 합계가 맞지 않는 학기는 빼고, 뺀 까닭을 세어 보여 줍니다."""
import csv, json, re, sys, unicodedata, warnings
from collections import Counter, defaultdict
from multiprocessing import Pool
from pathlib import Path

from plan_grid import grid_terms, read_grid
from plan_said import conditions, lexicon, unwrap
from plan_web import busan_terms, read_busan

ROOT = Path(__file__).resolve().parent.parent
SEMS = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2"]
YEARS = ("2026", "2027")  # 입학 연도
CREDIT = re.compile(r"[(（\[]\s*(?:각\s*)?(\d+(?:\.\d+)?)\s*(?:학점)?\s*[)）\]]")
TAKE = re.compile(r"택\s*[(（]?\s*(\d+)")
RANGE = re.compile(r"택\s*[(（]?\s*\d+\s*(?:[~∼～-]|또는|,\s*\d+(?!\s*[)학]))")  # "택 3~4", "택0,1"
# 학과나 과정마다 표가 따로 있는 학교 (종합고 등). 첫 표인 보통과(일반계) 것만 읽습니다
MIXED = re.compile(r"종합고(?!등)|보통과(?![목정])|일반계(?!고등)|교육과정-일반(?!고)")
# 2015 개정 교육과정에만 있던 과목. 여럿 보이면 2026·2027년 입학생의 표가 아닙니다
OLD = {"화법과작문", "언어와매체", "미적분", "생활과윤리", "세계지리", "한국지리", "동아시아사", "정치와법", "물리학II", "화학II", "생명과학II", "지구과학II"}
squash = lambda s: re.sub(r"\s+", " ", str(s or "")).strip()
plain = lambda s: unicodedata.normalize("NFKC", re.sub(r"[\s·・ㆍᆞ‧∙•․･.,]", "", s)).upper()


def kept(folder, area, read, pool, chunk=4):
    """원본에서 읽은 칸을 <지역>-cells.json 에 남겨 두고, 새로 받은 파일만 더 읽습니다"""
    saved = folder / f"{area}-cells.json"
    cells = json.loads(saved.read_text(encoding="utf-8")) if saved.exists() else {}
    for name, found in pool.imap_unordered(read, [p for p in sorted((folder / area).glob("*")) if p.stem not in cells], chunk):
        cells[name] = found
    saved.write_text(json.dumps(cells, ensure_ascii=False), encoding="utf-8")
    return cells


listed = lambda folder, area: json.loads((folder / f"{area}-list.json").read_text(encoding="utf-8")) if (folder / f"{area}-list.json").exists() else []


# ---------- 경기: PDF 표의 선 자리를 보고 칸을 나눕니다 ----------
def merge(values, gap=2.0):
    out = []
    for v in sorted(values):
        if out and v - out[-1][-1] <= gap:
            out[-1].append(v)
        else:
            out.append([v])
    return [sum(g) / len(g) for g in out]


def text_in(words, x0, y0, x1, y1):
    lines = []
    for w in sorted((w for w in words if x0 <= (w["x0"] + w["x1"]) / 2 <= x1 and y0 <= (w["top"] + w["bottom"]) / 2 <= y1), key=lambda w: w["top"] + w["bottom"]):
        y = (w["top"] + w["bottom"]) / 2
        if lines and abs(y - lines[-1][0]) <= 4:
            lines[-1][1].append(w)
        else:
            lines.append([y, [w]])
    return " ".join(w["text"] for _, line in lines for w in sorted(line, key=lambda w: w["x0"]))


def pdf_table(words, edges, box):
    """학년 | 학기 | 지정 과목 | 선택 과목 | 택 N 으로 된 표만 읽습니다. 다른 표면 None"""
    x0, top, x1, bottom = box
    if bottom - top < 40 or not re.search(r"[123]학년", left := text_in(words, x0 - 2, top, x0 + 32, bottom).replace(" ", "")) or "과목" in left:
        return None
    inside = [e for e in edges if e["top"] >= top - 3 and e["bottom"] <= bottom + 3]
    flat, tall = ([e for e in inside if e["orientation"] == o] for o in "hv")
    if not flat or not tall:
        return None
    ys = merge(e["top"] for e in flat)
    head = [w["bottom"] for w in words if w["text"] == "구분" and top - 2 <= w["top"] <= bottom and w["x0"] < x0 + 80]
    start = next((y for y in ys if y > head[0] - 2), ys[0]) if head else ys[0]

    def height(x):
        total, end = 0, -1
        for a, b in sorted((max(e["top"], start), min(e["bottom"], bottom)) for e in tall if abs(e["x0"] - x) <= 2 and e["bottom"] > start):
            total, end = total + max(0, b - max(a, end)), max(b, end)
        return total

    cols, right = [x for x in merge(e["x0"] for e in tall) if height(x) >= 0.75 * (bottom - start)], max(e["x1"] for e in flat)
    if cols and right - cols[-1] < 8:
        cols.pop()
    if len(cols) == 4:  # "택 N" 앞에 선이 없는 표
        marks = [w["x0"] for w in words if re.match(r"택\s*\d", w["text"]) and w["x0"] > right - 60 and start <= w["top"] <= bottom]
        cols.append(min(marks) - 1 if marks else right)
    if len(cols) != 5 or cols[1] - cols[0] > 45 or cols[2] - cols[1] > 80:
        return None
    year_x, sem_x, fix_x, pick_x, take_x = cols

    def rows(a, b):
        """a~b 칸을 가로지르는 선으로 나눈 줄"""
        cuts = []
        for y in (y for y in ys if y >= start - 1):
            spans, reach = 0, a
            for p, q in sorted((e["x0"], e["x1"]) for e in flat if abs(e["top"] - y) <= 2):
                spans, reach = spans + max(0, min(q, b) - (reach if abs(p - reach) <= 3 else max(p, reach))), max(reach, q)
            if spans >= 0.92 * (b - a):
                cuts.append(y)
        if not cuts or cuts[0] - start > 4:
            cuts.insert(0, start)
        if bottom - cuts[-1] > 4:
            cuts.append(bottom)
        return [(p, q) for p, q in zip(cuts, cuts[1:]) if q - p > 5]

    years, picks, out = rows(year_x + 1, sem_x - 1), rows(pick_x + 1, take_x - 1), []
    for a, b in rows(sem_x + 1, fix_x - 1):
        mid = (a + b) / 2
        y = next(((p, q) for p, q in years if p - 3 <= mid <= q + 3), None)
        year = re.search(r"([123])학년", text_in(words, year_x, y[0], sem_x, y[1]).replace(" ", "")) if y else None
        sem = re.search(r"([12])학기", text_in(words, sem_x, a, fix_x, b).replace(" ", ""))
        out.append([f"{year[1] if year else '?'}-{sem[1] if sem else '?'}", text_in(words, fix_x, a, pick_x, b),
                    [[text_in(words, pick_x, p, take_x, q), text_in(words, take_x, p, right + 25, q)] for p, q in picks if a <= (p + q) / 2 <= b]])
    return out


def read_pdf(path):
    """rows: 첫 표의 학기별 칸, year: 제목에 적힌 입학 연도, mixed: 학과나 과정마다 표가 따로 있는 학교인지"""
    import pdfplumber
    out, said, more = [], "", False
    try:
        with pdfplumber.open(path) as pdf:
            for page in pdf.pages:  # 표가 두 쪽에 걸친 학교가 있어 이어 붙입니다
                words, edges = page.extract_words(x_tolerance=1.5, y_tolerance=2), page.edges
                said += "".join(w["text"] for w in words) + "\n"
                for t in sorted(page.find_tables(), key=lambda t: t.bbox[1]):
                    rows = pdf_table(words, edges, t.bbox) or []
                    if any(r[0] == "3-2" for r in out):
                        more = more or sum(r[0] in SEMS for r in rows) > 2
                    else:
                        out += rows
    except Exception as e:  # 글자가 없는 파일 등은 건너뛰고 끝에서 셉니다
        print("읽지 못함", path.name, type(e).__name__, file=sys.stderr)
    year = re.search(r"(20\d\d)(?:학년도|년도|년)?입학생의?3개년", said)
    return path.stem, dict(rows=out, year=year[1] if year else "", mixed=more or bool(MIXED.search(said)))


def split_names(text, slash=False):
    """'문학, 대수(4) 영어Ⅰ(3)' → [(문학, 4), (대수, 4), (영어Ⅰ, 3)]. 학점이 없으면 바로 뒤에 나오는 학점을 따릅니다."""
    text = re.sub(r"[(（]\s*(↔[^()（）]+)[)）]", r"\1", re.sub(r"<-+>|⇔|⟷|⬄|<=>", "↔", squash(text)))  # "음악(↔미술)"
    text = re.sub(CREDIT.pattern + r"\s*↔\s*", "↔", text)  # "음악(2)↔미술(2)"는 한 학기에 2학점
    every = re.search(r"[\[(（]?\s*모두\s*(\d)\s*학점\s*[\])）]?", text)
    if every:
        text = f"{text[:every.start()]} {text[every.end():]}"
    out, at = [], 0
    for m in [*CREDIT.finditer(text), None]:
        for n in re.split(r"[,，、/／]" if slash else r"[,，、]", text[at:m.start() if m else None]):
            if re.search(r"[가-힣A-Za-z]", n):
                out.append((squash(n).strip("/ "), float(m[1]) if m else float(every[1]) if every else None))
        at = m.end() if m else at
    if not slash and any(c for _, c in out):  # 지정 과목 뒤에 붙은 "-집중이수" 같은 설명
        out = [x for x in out if x[1]]
    return out


def groups_of(cells):
    """선택 과목 칸들 → [(고르는 수, [(이름, 학점)])]. 알 수 없으면 ValueError"""
    cells = [[squash(a), squash(b)] for a, b in cells if re.search(r"[가-힣]{2}|택\s*\d", f"{a} {b}")]
    if any(RANGE.search(x) for c in cells for x in c):
        raise ValueError("고르는 수가 하나로 정해지지 않음")
    out, i = [], 0
    while i < len(cells):
        text, take = cells[i]
        # 한 묶음이 여러 줄로 나뉜 표: 학점으로 끝나는 줄까지 이어 붙입니다
        while i + 1 < len(cells) and not re.search(CREDIT.pattern + r"[)\s]*(택\s*\d+\s*)?$", text) and not (take and cells[i + 1][1]):
            i += 1
            text, take = f"{text} {cells[i][0]}", take or cells[i][1]
        i += 1
        if not re.search(r"[가-힣]", text):  # 빈 칸에 "택1"만 남은 표. 빠진 과목이 있으면 학점 합계에서 걸립니다
            continue
        inline = [m for m in re.finditer(r"[(（]?\s*택\s*[(（]?\s*(\d+)\s*[)）]*", text)]
        if len(inline) > 1:  # "가/나(4)(택1) 다/라(3)(택1)"
            at = 0
            for m in inline:
                out.append((int(m[1]), split_names(text[at:m.start()], True)))
                at = m.end()
            continue
        if inline and not TAKE.search(take):
            text, take = text[:inline[0].start()] + text[inline[0].end():], inline[0][0]
        takes, parts = [int(n) for n in TAKE.findall(take)], []
        if re.search(r"각\s*택", take) or len(takes) > 1:  # "각 택1" 또는 한 칸에 "택3 택3 택1"
            at = 0
            for m in CREDIT.finditer(text):
                if re.match(r"\s*(,|/)", text[m.end():]):
                    continue
                parts.append(split_names(text[at:m.end()], True))
                at = m.end()
            takes = takes * len(parts) if len(takes) == 1 else takes
            if len(takes) != len(parts):
                raise ValueError("택이 여럿")
            out += zip(takes, parts)
            continue
        if not takes:
            raise ValueError("택 없음")
        names, said = split_names(text, True), re.search(r"[(（]\s*(\d)\s*(?:학점)?\s*[)）]|(\d)\s*(?:학점|[)）]$)", take)
        out.append((takes[0], [(n, c if c is not None else float(said[1] or said[2]) if said else None) for n, c in names]))
    return out


def tidy_rows(rows):
    """쪽마다 되풀이된 머리줄과 표 아래 설명을 빼고 학기 이름을 확인합니다."""
    out = []
    for sem, fix, cells in rows:
        body = f"{fix} " + " ".join(a for a, _ in cells)
        if not CREDIT.search(body.replace("(학점)", "")) and ("지정" in fix or sem == "?-?"):
            continue
        out.append([sem, fix, cells])
    names = [r[0] for r in out]
    if len(out) == 6 and sum(a == b for a, b in zip(names, SEMS)) >= 4:  # 학년 칸을 잘못 적은 표. 줄은 언제나 학기 순서입니다
        return [[s, *r[1:]] for s, r in zip(SEMS, out)]
    return [r for r in out if r[0] in SEMS and names.count(r[0]) == 1]


def gyeonggi(folder, pool):
    cells = kept(folder, "gg", read_pdf, pool, 8)
    for f in listed(folder, "gg"):
        if f["id"] not in cells:
            continue
        found, terms = cells[f["id"]], {}
        for sem, fix, picks in tidy_rows(found["rows"]):
            try:
                terms[sem] = (split_names(fix), groups_of(picks))
            except ValueError as e:
                terms[sem] = str(e)
        yield "경기도", f["name"], f["year"], f["id"], terms, found["mixed"], found["year"] in ("", f["year"]), None


# ---------- 전북: 엑셀. 과목마다 "지정" 또는 "선택N"과 고르는 수가 적혀 있습니다 ----------
def read_xlsx(path):
    import openpyxl
    warnings.filterwarnings("ignore")
    book, out = openpyxl.load_workbook(path, data_only=True), {}
    for ws in book.worksheets:
        year = re.match(r"(20\d\d) ?입학생", ws.title)
        rows = [[re.sub(r"\s+", " ", str(c if c is not None else "")).strip() for c in r] for r in ws.iter_rows(values_only=True)]
        at = next((i for i, r in enumerate(rows[:12]) if "과목" in r and "선택 그룹" in " ".join(r).replace("선택그룹", "선택 그룹")), None)
        if not year or at is None:
            continue
        head = [c.replace(" ", "") for c in rows[at]]
        col = {n: head.index(n) for n in ("과목", "선택그룹", "선택과목수", "1학년")}
        state = next((i for i, c in enumerate(head) if c.startswith("개설여부")), None)
        out[year[1]] = [[r[col["과목"]], r[col["선택그룹"]].replace(" ", ""), r[col["선택과목수"]], r[col["1학년"]:col["1학년"] + 6], r[state] if state else ""]
                        for r in rows[at + 1:] if r[col["과목"]] and r[col["선택그룹"]]]
    return path.stem, out


def jeonbuk(folder, pool):
    cells = kept(folder, "jb", read_xlsx, pool)
    number = lambda s: float(s) if re.fullmatch(r"\d+(\.\d+)?", s) else 0.0
    newest = {}  # 해마다 새 파일이 올라오므로 같은 입학 연도는 가장 최근 것
    for f in listed(folder, "jb"):
        for year in cells.get(f["id"], {}):
            if f["year"] >= newest.get((f["name"], year), {"year": ""})["year"]:
                newest[f["name"], year] = f
    for (school, year), f in sorted(newest.items()):
        terms = {}
        for k, sem in enumerate(SEMS):
            fix, picks, bad = [], defaultdict(list), ""
            for name, group, n, credits, state in cells[f["id"]][year]:
                c = number(credits[k]) if k < len(credits) else 0
                if not c or state in ("미개설", "온라인학교", "공동개설"):  # 학교에서 열지 않는 과목
                    continue
                if group == "지정":
                    fix.append((name, c))
                else:
                    picks[group].append((name, c, number(n)))
            for g, list_ in picks.items():
                if len({n for *_, n in list_}) != 1 or not list_[0][2]:
                    bad = "고르는 수가 여럿"
            terms[sem] = bad or (fix, [(int(v[0][2]), [(a, b) for a, b, _ in v]) for v in picks.values()])
        yield "전북특별자치도", school, year, f["id"], terms, False, True, None


# ---------- 인천: 엑셀. 그룹마다 "택(4)"와 학기별 학점이, 맨 아래에 학기별 학점 합계가 적혀 있습니다 ----------
EXTRA = re.compile(r"^\[(공동\()?순증")  # 희망자만 더 듣는 과목. 학교도 학점 합계에 넣지 않습니다


def read_incheon(path):
    import openpyxl
    warnings.filterwarnings("ignore")
    out = {}
    for ws in openpyxl.load_workbook(path, data_only=True).worksheets:
        year = re.match(r"(20\d\d) ?입학생", ws.title)
        rows = [[c if isinstance(c, (int, float)) else squash(c) for c in r] for r in ws.iter_rows(values_only=True)]
        end = next((i for i, r in enumerate(rows) if re.match(r"이수 ?학점 ?소계", str(r[0]))), None)
        if not year or end is None or "세부과목명" not in rows[3] or len(rows[3]) < 17:
            continue
        spans = {(m.min_col, m.min_row - 1): m.max_row for m in ws.merged_cells.ranges if m.min_col == m.max_col}
        notes, blocks, i = {}, [], 4
        for r in range(4, end):  # 비고는 합쳐진 칸의 첫 줄에만 있습니다
            for k in range(r, spans.get((17, r), r + 1)):
                notes[k] = rows[r][16] or notes.get(k, "")
        while i < end:
            j = spans.get((6, i), i + 1)
            blocks.append([rows[i][5], [[rows[k][4], rows[k][7], [x or 0 for x in rows[k][8:14]], notes[k]] for k in range(i, j) if rows[k][4]]])
            i = j
        out[year[1]] = dict(blocks=blocks, total=rows[end][8:14])
    return path.stem, out


def pair(a, b):
    """두 과목을 1·2학기에 반마다 번갈아 듣는지. 학점이 같고 같은 학년의 다른 학기에 하나씩 적혀 있습니다"""
    at = [[k for k, c in enumerate(x[2]) if c] for x in (a, b)]
    return "교차" in f"{a[3]}{b[3]}" and all(len(k) == 1 for k in at) and at[0] != at[1] and at[0][0] // 2 == at[1][0] // 2 and a[2][at[0][0]] == b[2][at[1][0]]


def incheon_terms(table):
    """{학기: (지정 과목, 그룹) 또는 까닭}, 학교가 적은 합계와 똑같은 학기"""
    fix, picks, bad = defaultdict(list), defaultdict(list), {}
    for take, names in table["blocks"]:
        names = [n for n in names if not EXTRA.match(n[0])]
        sems = sorted({k for n in names for k, c in enumerate(n[2]) if c})
        if not sems:
            continue
        i = 0
        if not take:  # 지정 과목
            while i < len(names):
                a, b = names[i], names[i + 1] if i + 1 < len(names) else None
                both = b and pair(a, b)
                for k in sorted(k for n in ((a, b) if both else (a,)) for k, c in enumerate(n[2]) if c):
                    fix[k].append((f"{a[0]}↔{b[0]}" if both else a[0], max(a[2][k], b[2][k] if both else 0)))
                i += 2 if both else 1
            continue
        take, own, unit = [int(n) for n in re.findall(r"\d+", str(take))], [n for n in names if any(n[2])], {n[1] for n in names}
        if len(names) == 2 and len(own) == 2 and pair(*names):  # 학기를 하나씩 적은 교차 수강
            for k in sems:
                fix[k].append((f"{names[0][0]}↔{names[1][0]}", max(n[2][k] for n in names)))
        elif len(own) > 1 and take == [len(names)] and all(sum(map(bool, n[2])) == 1 for n in names):  # 모두 듣는 그룹. 과목마다 학기가 적혀 있습니다
            for n in names:
                fix[next(k for k, c in enumerate(n[2]) if c)].append((n[0], max(n[2])))
        else:
            many = {k: names[0][2][k] / names[0][1] if names[0][1] else 0 for k in sems}
            whole = len(own) == 1 and own[0] is names[0] and len(unit) == 1 and all(n == int(n) and 1 <= n <= len(names) for n in many.values()) and len(names) >= len(sems)
            # 한 학기면 적힌 수와, 여러 학기면 합이나 학기마다의 수와 같아야 합니다. 과목 수보다 큰 "택"은 잘못 적은 것이라 학점을 믿습니다
            fits = len(take) == 1 and (sum(many.values()) == take[0] or len(sems) > 1 and set(many.values()) == {take[0]} or len(sems) == 1 and take[0] > len(names))
            if not whole or not fits:
                bad.update({k: "고르는 수가 분명하지 않음" for k in sems})
            elif len(names) == 2 and len(sems) == 2 and sems[0] // 2 == sems[1] // 2 and "교차" in names[0][3] + names[1][3]:
                for k in sems:
                    fix[k].append((f"{names[0][0]}↔{names[1][0]}", names[0][1]))
            else:
                for k in sems:
                    picks[k].append((int(many[k]), [(n[0], n[1]) for n in names]))
    # 학교가 학점을 다른 학기 칸에 적으면 합계도 함께 틀어지므로, 한 학기에 들을 만한 학점(25~32)일 때만 믿습니다
    same = {k for k in range(6) if k not in bad and 25 <= (table["total"][k] or 0) <= 32 and abs(sum(c for _, c in fix[k]) + sum(n * g[0][1] for n, g in picks[k]) - table["total"][k]) < 0.01}
    return {SEMS[k]: bad.get(k) or (fix[k], picks[k]) for k in range(6)}, {SEMS[k] for k in same}


def incheon(folder, pool):
    cells = kept(folder, "ic", read_incheon, pool)
    newest, count = {}, Counter()  # 같은 입학 연도는 가장 최근 해의 파일을, 과정마다 표가 다르면 일반 과정의 표를 씁니다
    for f in listed(folder, "ic"):
        count[f["name"], f["year"]] += 1
        for year in cells.get(f["id"], {}):
            old = newest.get((f["name"], year))
            if not old or (f["year"], f["kind"] == "일반") > (old["year"], old["kind"] == "일반"):
                newest[f["name"], year] = f
    for (school, year), f in sorted(newest.items()):
        terms, same = incheon_terms(cells[f["id"]][year])
        yield "인천광역시", school, year, f["id"], terms, count[school, f["year"]] > 1, True, same


# ---------- 서울·대구·광주·경남: 과목이 한 줄씩 적힌 PDF, 부산: 웹 표 ----------
SAID = {}  # {원본 파일 번호: (지역, 학교가 표 옆이나 아래에 적은 글)}
GRIDS = {"sl": "서울특별시", "dg": "대구광역시", "gj": "광주", "gn": "경상남도"}


def swapped(found):
    """"음악 2 [2] / 미술 [2] 2"처럼 반마다 순서를 바꿔 듣는 두 과목을 두 학기 모두 "음악↔미술"로 적습니다"""
    out = {sem: [list(t[0]), list(t[2])] for sem, t in found.items()}
    for g in "123":
        a, b = found.get(f"{g}-1"), found.get(f"{g}-2")
        if a and b:
            rest = [x for x in a[1] if x in b[0]]  # 1학기에 [2]로 적힌, 2학기에 듣는 과목
            for x in [x for x in b[1] if x in a[0]]:
                y = next((y for y in rest if y[1] == x[1]), None)
                if y:
                    rest.remove(y)
                    for sem, z in ((f"{g}-1", x), (f"{g}-2", y)):
                        out[sem][0][out[sem][0].index(z)] = (f"{x[0]}↔{y[0]}", x[1])
    return {sem: found[sem][3] or tuple(t) for sem, t in out.items()}


def grids(folder, pool):
    for area, region in GRIDS.items():
        rows, cells = listed(folder, area), kept(folder, area, read_grid, pool, 2) if listed(folder, area) else {}
        count = Counter((f["name"], f["year"]) for f in rows)
        for f in rows:
            table = cells.get(f["id"])
            if not table or not table["terms"] or f.get("kind", "일반과정") != "일반과정":  # 과학중점처럼 과정마다 파일이 따로면 일반 과정만
                continue
            for r in table["rows"]:
                for c in r["cells"]:
                    c[2] = tuple(c[2]) if c[2] else None
            courses = list(dict.fromkeys(t[1] for t in table["terms"]))
            found, same, left = grid_terms(table, next((c for c in courses if "일반" in c), courses[0]))
            if len(left) > 2:
                print("뺌", f["name"], f["year"], f["id"], "묶음에 들지 못한 과목", left[:6])
                continue
            same = {s for s in same if 22 <= found[s][4] <= 34}  # 학점을 다른 학기 칸에 적은 표는 합계도 함께 틀어집니다
            year = re.findall(r"(20\d\d)(?:학년도|년도|년)?(?:신입생|입학|\S{2,14}고등학교입학)", table["title"])
            SAID[f["id"]] = (area, table["said"])
            yield region, f["name"], f["year"], f["id"], swapped(found), len(table["terms"]) > 6 or count[f["name"], f["year"]] > 1, not year or f["year"] in year, same


def busan(folder, pool):
    rows, cells = listed(folder, "bs"), kept(folder, "bs", read_busan, pool) if listed(folder, "bs") else {}
    chosen, count = {}, Counter((f["name"], f["year"]) for f in rows)
    for f in rows:  # 과정이 여럿이면 일반 과정
        if (f["name"], f["year"]) not in chosen or re.search("일반|통합|공통", f["kind"]):
            chosen.setdefault((f["name"], f["year"]), f) if not re.search("일반|통합|공통", f["kind"]) else chosen.update({(f["name"], f["year"]): f})
    for (school, year), f in chosen.items():
        found = busan_terms(cells[f["id"]])
        SAID[f["id"]] = ("bs", [cells[f["id"]]["remark"]])
        yield "부산광역시", school, year, f["id"], swapped(found), count[school, year] > 1, True, {s for s, t in found.items() if not t[3] and (t[0] or t[2])}


# ---------- 확인하고 쓰기 ----------
def credits(fix, groups):
    """한 학기 학점 합계의 (최소, 최대). 알 수 없으면 None"""
    if not fix and not groups or any(c is None for _, c in fix):
        return None
    low = high = sum(c for _, c in fix)
    blank = 0  # 학점을 적지 않은 그룹에서 고르는 과목 수
    for n, names in groups:
        seen = {c for _, c in names if c}
        if not seen:
            blank += n
            continue
        each = sorted(c or min(seen) for _, c in names)  # 한 그룹은 대개 학점이 모두 같습니다
        low, high = low + sum(each[:n]), high + sum(each[-n:])
    if blank:  # 모두 같은 학점이라고 볼 때 딱 29학점이 되면 맞게 읽은 것으로 봅니다
        return (29, 29) if low == high and any(low + blank * c == 29 for c in (2, 3, 4)) else None
    return low, high


def problem(fix, groups):
    if not fix and not groups:
        return "빈 학기"
    if any(n < 1 or n > len(names) for n, names in groups):
        return "택이 과목 수보다 큼"
    return ""


def settled(sem, totals):
    """학점 합계로 표를 맞게 읽었는지 확인합니다. 한 학기는 보통 29학점이고 한 과목은 3~4학점이라,
    2학점 넘게 벗어나면 빠진 과목이 있을 수 있습니다. 다만 한 해 58학점, 2·3학년 116학점, 세 해 174학점이 딱 맞으면 인정합니다."""
    if not totals.get(sem):
        return False
    low, high = totals[sem]
    if low <= 31 and high >= 27:
        return True
    full = lambda sems, want: all(totals.get(s) and totals[s][0] == totals[s][1] for s in sems) and sum(totals[s][0] for s in sems) == want
    return full([s for s in SEMS if s[0] == sem[0]], 58) or full(SEMS[2:], 116) or full(SEMS, 174)


OFFICE = {"광주": "전남광주통합특별시교육청(광주)"}  # 교육청 이름이 "지역 + 교육청"이 아닌 곳
ALIAS = {"건대부고": "건국대학교사범대학부속고등학교", "단대부고": "단국대학교사범대학부속고등학교", "동대부고": "동국대학교사범대학부속고등학교", "동대부여고": "동국대학교사범대학부속여자고등학교",
         "상명대부여고": "상명대학교사범대학부속여자고등학교", "서울사대부고": "서울대학교사범대학부설고등학교", "이화부고": "이화여자대학교사범대학부속이화금란고등학교", "중대부고": "중앙대학교사범대학부속고등학교",
         "홍대부고": "홍익대학교사범대학부속고등학교", "홍대부여고": "홍익대학교사범대학부속여자고등학교", "부산사범대학부설고등학교": "부산대학교사범대학부설고등학교"}
SHORT = [(r"여고$", "여자고등학교"), (r"외고$", "외국어고등학교"), (r"예고$", "예술고등학교"), (r"공고$", "공업고등학교"),
         (r"외대부설고$", "외국어대학교부설고등학교"), (r"동대사대", "동국대학교사범대학"), (r"고$", "고등학교")]


def main(folder):
    with open(ROOT / "data" / "neis_2026_grade2.csv", encoding="utf-8-sig", newline="") as f:
        neis = [r for r in csv.reader(f)][1:]
    schools = {(r[0], re.sub(r"\s", "", r[1])): r for r in neis}  # 교육청과 이름. 소재지는 "인천"처럼 줄여 적은 곳이 있습니다

    def find(region, name):
        name, office = re.sub(r"\s", "", name), OFFICE.get(region, region + "교육청")
        name = ALIAS.get(name, name)
        for a, b in [("^", ""), *SHORT]:
            name = re.sub(a, b, name)
            if (office, name) in schools:
                return schools[office, name]

    why, out, count, many = Counter(), [], Counter(), set()
    with Pool() as pool:
        # same: 표에 적힌 학점 합계와 똑같이 읽은 학기. 합계가 적혀 있지 않은 지역은 None
        for region, name, year, source, terms, mixed, titled, same in [*gyeonggi(folder, pool), *jeonbuk(folder, pool), *incheon(folder, pool), *grids(folder, pool), *busan(folder, pool)]:
            school = find(region, name)
            if year not in YEARS or not school or school[4] not in ("일반고", "자율고"):  # 특성화고·특목고는 학과마다 표가 달라 넣지 않습니다
                why[f"{region}: " + ("앱에 없는 학교" if not school else "특성화고·특목고" if year in YEARS else "다른 입학 연도")] += 1
                continue
            if mixed:
                many.add(school[2])
            old = max((sum(plain(n) in OLD for n, _ in t[0] + [x for _, g in t[1] for x in g]) for t in terms.values() if not isinstance(t, str)), default=0)
            if not titled or old > 2:
                why[f"{region}: " + ("예전 교육과정 과목이 들어 있음" if titled else "제목의 입학 연도가 다름")] += 1
                print("뺌", name, year, source, "예전 교육과정" if titled else "제목의 입학 연도가 다름")
                continue
            good, broken = {}, 0
            totals = {sem: credits(*t) for sem, t in terms.items() if not isinstance(t, str)}
            for sem in SEMS:
                t = terms.get(sem, "학기를 찾지 못함")
                bad = t if isinstance(t, str) else problem(*t)
                broken += bool(bad) and sem[0] != "1"
                if not bad and sem[0] == "2":  # 나이스 시간표와 견주어 거의 다른 표면 넣지 않습니다
                    seen = {plain(re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", s)) for s in school[7 if sem == "2-1" else 8].split("|")}
                    mine = [plain(n) for n, _ in t[0] + [x for _, g in t[1] for x in g]]
                    if region == "부산광역시":  # 열 수 있는 과목을 모두 적은 표라서, 시간표의 과목이 표에 들어 있는지 거꾸로 봅니다
                        mine = [plain(p) for n in mine for p in n.split("↔")]
                        few = sum(any(x.startswith(n) for n in mine) for x in seen) < len(seen) * 0.5
                    else:
                        few = sum(any(x.startswith(n) for x in seen) for n in mine) < len(mine) * 0.5  # "경제A경제"처럼 반이 붙은 이름이 있습니다
                    if len(seen) >= 10 and few:
                        bad, broken = "시간표와 많이 다름", broken + 1
                if not bad and (sem not in same if same is not None else not settled(sem, totals)):
                    bad = "학점 합계가 맞지 않음"
                if bad:
                    why[f"{region} {sem}: {bad}"] += 1
                else:
                    good[sem] = t
            upper = sum(s[0] != "1" for s in good)
            if broken > 1 and same is None or not upper:  # 2·3학년 네 학기 가운데 둘 이상 읽지 못했으면 표 전체를 믿기 어렵습니다
                why[f"{region}: 두 학기 이상 읽지 못함"] += 1
                continue
            count[region, year, f"{upper}학기"] += 1
            for sem, (fix, groups) in good.items():
                low, high = totals[sem]
                out.append([region, school[1], school[2], year, sem, "|".join(n for n, _ in fix), ";".join(f"{n}:" + "|".join(x for x, _ in g) for n, g in groups),
                            f"{low:g}" if low == high else "", source])
    out = [[*r, "예" if r[2] in many else ""] for r in out]
    out.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4]))
    with open(ROOT / "data" / "plans.csv", "w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["지역", "학교", "학교 코드", "입학 연도", "학기", "지정 과목", "선택 그룹(고르는 수:과목)", "학점", "원본 파일 번호", "학과·과정이 여럿"], *out])
    # 학교가 적은 고르는 조건. 대구는 비고 칸이 좁아 끊긴 낱말을 다른 학교 글을 보고 잇습니다
    words, rows = lexicon([t for area, l in SAID.values() for t in l for t in (t.split("\n") if area == "dg" else [t])]), []
    for source, school, year in sorted({(r[8], r[1], r[3]) for r in out if r[8] in SAID}, key=lambda x: (x[1], x[2])):
        area, l = SAID[source]
        note = conditions([unwrap(t, words) if area == "dg" else t for t in l])
        if note:
            rows.append([source, school, year, note])
    with open(ROOT / "data" / "plan_said.csv", "w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["원본 파일 번호", "학교", "입학 연도", "학교가 적은 조건 (원문에서 추림)"], *rows])
    print("조건을 옮긴 표", len(rows))
    print("쓴 줄", len(out), "| 학교", len({r[2] for r in out}), "| 학과·과정이 여럿인 학교", len({r[1] for r in out if r[-1]}), sorted({r[1] for r in out if r[-1]}))
    for k, v in sorted(count.items()):
        print("  ", *k, v)
    print("뺀 까닭")
    for k, v in sorted(why.items()):
        print("  ", k, v)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
