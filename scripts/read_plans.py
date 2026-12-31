#!/usr/bin/env python3
"""교육청에 올라온 학교별 교육과정 편성표를 읽어 data/plans.csv 로 정리합니다.
경기(PDF), 전북·인천(엑셀)은 이 파일에서, 서울·대구·광주·경남(PDF)은 plan_grid.py, 부산(웹 표)은 plan_web.py 로 읽습니다.
나머지 시도와 교육청에 편제표가 없는 학교는 학교알리미에 공시된 문서(한글, PDF, 엑셀)를 plan_doc.py 로 읽습니다.

사용법: pip install pdfplumber openpyxl olefile
        python3 scripts/fetch_plans.py <폴더>     # 원본 내려받기 (레포에는 넣지 않습니다)
        python3 scripts/fetch_disclosed.py <폴더> # 학교알리미 문서 내려받기
        python3 scripts/read_plans.py <폴더>      # 읽고 확인해서 data/plans.csv 쓰기
        python3 scripts/build_data.py            # 웹앱 자료로 바꾸기

숫자를 어림하지 않습니다. "택 N"을 알 수 없거나 학점 합계가 맞지 않는 학기는 빼고, 뺀 까닭을 세어 보여 줍니다."""
import csv, json, re, sys, unicodedata, warnings
from collections import Counter, defaultdict
from multiprocessing import Pool
from pathlib import Path

from plan_doc import doc_terms, items_of, plain as short, plans_of
from plan_grid import grid_terms, read_grid
from plan_said import conditions, lexicon, unwrap
from plan_web import busan_terms, read_busan
from plan_why import NOW, both, last, odd_sum, those, why, wrong_sum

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


def term(fix, groups, bad=None, told=None, care=""):
    """한 학기. fix: [(과목, 학점)], groups: [(고르는 수, [(과목, 학점)])] (모르면 0), bad: 까닭 (종류, 과목, 자세한 것), told: 학교가 적은 학점 합계, care: 채우되 함께 알려 줄 말"""
    if any(n and not names for n, names in groups):
        bad = bad or ("bare", [n for n, _ in fix], next(n for n, names in groups if not names))
    for n, names in groups:
        if n > len(names):
            bad = bad or ("over", [x for x, _ in names], n)
    return dict(fix=fix, groups=[(n if n <= len(names) else 0, names) for n, names in groups if names], bad=bad, told=told, care=care)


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
    """표 하나를 읽습니다. 한 표 안에 머리글("구분 | 학교 지정 과목 | 학생 선택 과목")이 다시 나와 제대로 읽지 못한 표는 머리글마다 나눠 읽습니다.
    국제 바칼로레아(IB) 과정은 뺍니다"""
    x0, top, x1, bottom = box
    whole = one_table(words, edges, box)
    terms = lambda rows: len({r[0] for r in tidy_rows([list(r) for r in rows or []])})
    again = [w for w in words if re.match("구분", w["text"]) and w["x0"] < x0 + 80 and top + 20 < w["top"] < bottom and any(v["text"] == "지정" and abs(v["top"] - w["top"]) < 12 for v in words)]
    if terms(whole) > 3:
        return whole
    whole = max(whole, one_table(words, edges, box, True), key=terms)
    if terms(whole) > 3 or not again:
        return whole
    marks, parts = [w["top"] - 4 for w in again] + [bottom], []
    for w, a, b in zip(again, marks, marks[1:]):
        if "IB" not in w["text"]:
            parts += one_table([v for v in words if a <= v["top"] < b], [e for e in edges if a - 3 <= e["top"] and e["bottom"] <= b + 12], (x0, a, x1, min(b + 8, bottom))) or []
    return parts if terms(parts) > terms(whole) else whole


def one_table(words, edges, box, short=False):
    """학년 | 학기 | 지정 과목 | 선택 과목 | 택 N 으로 된 표만 읽습니다. 다른 표면 None. short: 3학년 2학기 아래에 더 적은 줄은 떼고 봅니다"""
    x0, top, x1, bottom = box
    if bottom - top < 40 or not re.search(r"[123]학년|학년\D*[123]|^구분\D*[23]", left := text_in(words, x0 - 2, top, x0 + 32, bottom).replace(" ", "")) or "과목" in left:
        return None
    inside = [e for e in edges if e["top"] >= top - 3 and e["bottom"] <= bottom + 3]
    flat, tall = ([e for e in inside if e["orientation"] == o] for o in "hv")
    if not flat or not tall:
        return None
    ys = merge(e["top"] for e in flat)
    label = [w["bottom"] for w in words if re.fullmatch(r"[12]?학기", w["text"]) and w["x0"] < x0 + 80 and top < w["top"] < bottom]
    wide = lambda y: sum(e["x1"] - e["x0"] for e in flat if abs(e["top"] - y) <= 2) >= 0.9 * (x1 - x0)
    floor = next((y for y in ys if label and y > max(label) and wide(y)), bottom)
    if short and bottom - floor > 40:  # 3학년 2학기 아래에 학과별 전공 과목을 더 적은 표
        bottom = floor
        flat, tall = [e for e in flat if e["top"] <= bottom + 3], [e for e in tall if e["top"] < bottom]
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
        said = text_in(words, year_x, y[0], sem_x, y[1]).replace(" ", "") if y else ""
        year = re.search(r"([123])학년", said) or re.fullmatch(r"([123])", said)
        said = text_in(words, sem_x, a, fix_x, b).replace(" ", "")
        sem = re.search(r"([12])학기", said) or re.fullmatch(r"([12])", said)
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


EXTRA_CELL = re.compile(r"공동\s*교육과정|추가\s*이수|소인수")  # 희망하는 학생만 더 듣는 강좌


def groups_of(cells):
    """선택 과목 칸들 → [(고르는 수, [(이름, 학점)])], 까닭, 함께 알려 줄 말. 고르는 수를 알 수 없는 묶음은 0으로 두고, 첫 까닭을 plan_why.why 에 넘길 모양으로 돌려줍니다"""
    cells = [[squash(a), squash(b)] for a, b in cells if re.search(r"[가-힣]{2}|택\s*\d", f"{a} {b}") and not EXTRA_CELL.search(f"{a} {b}")]
    out, bad, i, faults, ranged = [], None, 0, 0, []

    def unclear(kind, names, detail=""):
        nonlocal bad, faults
        bad, faults = bad or (kind, [n for n, _ in names], detail), faults + 1
        out.append((0, names))

    while i < len(cells):
        text, take = cells[i]
        # 한 묶음이 여러 줄로 나뉜 표: 학점으로 끝나는 줄까지 이어 붙입니다
        while i + 1 < len(cells) and not re.search(CREDIT.pattern + r"[)\s]*(택\s*\d+\s*)?$", text) and not (take and cells[i + 1][1]):
            i += 1
            text, take = f"{text} {cells[i][0]}", take or cells[i][1]
        i += 1
        if not re.search(r"[가-힣]", text):  # 빈 칸에 "택1"만 남은 표. 빠진 과목이 있으면 학점 합계에서 드러납니다
            continue
        if RANGE.search(text) or RANGE.search(take):  # "택 3~4"
            said = take if RANGE.search(take) else re.search(r"택[\s\d(（~∼～,또는-]+", text)[0]
            unclear("many", split_names(re.sub(r"[(（]?\s*택[\s\d(（~∼～,또는-]+[)）]?", " ", text), True), said.strip(" (（"))
            ranged.append((len(out) - 1, *map(int, re.findall(r"\d+", said)[:2])))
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
        takes = [int(n) for n in TAKE.findall(take)]
        if re.search(r"각\s*택", take) or len(takes) > 1:  # "각 택1" 또는 한 칸에 "택3 택3 택1"
            def chop(loose):
                parts, at = [], 0
                for m in CREDIT.finditer(text):
                    if loose or not re.match(r"\s*(,|/)", text[m.end():]):
                        parts.append(split_names(text[at:m.end()], True))
                        at = m.end()
                return parts
            parts = chop(False)
            if len(takes) > 1 and len(parts) != len(takes):  # 묶음 사이에 쉼표가 있는 표
                parts = chop(True)
            takes = takes * len(parts) if len(takes) == 1 else takes
            if len(takes) == len(parts):
                out += zip(takes, parts)
            else:
                unclear("mixed", split_names(text, True), ", ".join(f"택{n}" for n in takes))
            continue
        names, said = split_names(text, True), re.search(r"[(（]\s*(\d)\s*(?:학점)?\s*[)）]|(\d)\s*(?:학점|[)）]$)", take)
        names = [(n, c if c is not None else float(said[1] or said[2]) if said else None) for n, c in names]
        if takes:
            out.append((takes[0], names))
        elif not all(re.match(r"[◯○]", n) for n, _ in names):  # "◯소드론콘텐츠 제작": 소인수 강좌
            unclear("none", names)
    # "택3~4"와 "택0~1"처럼 짝을 이룬 두 묶음은 합해서 고르는 수가 하나로 정해지므로 한 묶음으로 넣고, 나누는 방법을 알려 줍니다
    if len(ranged) == faults == 2 and ranged[0][1] + ranged[1][2] == ranged[0][2] + ranged[1][1]:
        (a, low, high, *_), (b, less, more, *_) = ranged
        one, two = out[a][1], out[b][1]
        unit = {c for _, c in one + two if c}
        if len(unit) == 1 and not {plain(n) for n, _ in one} & {plain(n) for n, _ in two}:
            out[a] = (low + more, [(n, *unit) for n, _ in one + two])
            del out[b]
            return out, None, both([n for n, _ in one], (low, high), [n for n, _ in two], (less, more))
    return out, bad, ""


def tidy_rows(rows):
    """쪽마다 되풀이된 머리줄과 표 아래 설명을 빼고 학기 이름을 확인합니다."""
    out = []
    for sem, fix, cells in rows:
        body = f"{fix} " + " ".join(a for a, _ in cells)
        if sem == "?-?" and not fix.strip() and out and out[-1][2] and re.search(r"[가-힣]{2}", body):  # 쪽이 바뀌며 끊긴 칸은 앞 학기의 마지막 묶음에 잇습니다
            tail, rest = out[-1][2][-1], [list(c) for c in cells]
            if not re.search(CREDIT.pattern + r"\s*$", tail[0]):
                a, b = rest.pop(0)
                out[-1][2] = [*out[-1][2][:-1], [f"{tail[0]} {a}", tail[1] or b]]
            out[-1][2] = [*out[-1][2], *rest]
            continue
        if not CREDIT.search(body.replace("(학점)", "")) and ("지정" in fix or sem == "?-?"):
            continue
        if sem == "?-2" and out and out[-1][0].endswith("-1"):  # 학년 칸이 비었어도 바로 앞이 1학기면 같은 학년입니다
            sem = out[-1][0][:-1] + "2"
        out.append([sem, fix, cells])
    names = [r[0] for r in out]
    ib = lambda r: "IB" in r[1] + " ".join(a for a, _ in r[2])
    out = [r for r in out if not (names.count(r[0]) > 1 and ib(r))]  # 같은 학기에 일반 과정과 IB 과정이 따로 있는 학교
    names = [r[0] for r in out]
    if len(set(names)) == 6 and all(names.count(s) == 2 for s in SEMS):  # 일반 과정과 직업 과정을 번갈아 적은 학교: 먼저 나오는 것이 일반 과정입니다
        out = [r for k, r in enumerate(out) if r[0] not in names[:k]]
        names = [r[0] for r in out]
    if len(out) == 6 and sum(a == b or "?" in a for a, b in zip(names, SEMS)) >= 4:  # 학년 칸을 잘못 적은 표. 줄은 언제나 학기 순서입니다
        return [[s, *r[1:]] for s, r in zip(SEMS, out)]
    return [r for r in out if r[0] in SEMS and names.count(r[0]) == 1]


def gyeonggi(folder, pool):
    cells = kept(folder, "gg", read_pdf, pool, 8)
    for f in listed(folder, "gg"):
        if f["id"] not in cells:
            continue
        found, terms = cells[f["id"]], {}
        for sem, fix, picks in tidy_rows(found["rows"]):
            groups, bad, care = groups_of(picks)
            terms[sem] = term(split_names(fix), groups, bad, care=care)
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
            fix, picks, bad = [], defaultdict(list), None
            for name, group, n, credits, state in cells[f["id"]][year]:
                c = number(credits[k]) if k < len(credits) else 0
                if not c or state in ("미개설", "온라인학교", "공동개설"):  # 학교에서 열지 않는 과목
                    continue
                if group == "지정":
                    fix.append((name, c))
                else:
                    picks[group].append((name, c, n))
            groups = []
            for list_ in picks.values():
                many = sorted({int(number(n)) for *_, n in list_})
                names = [(a, b) for a, b, _ in list_]
                range_ = next((n for *_, n in list_ if re.fullmatch(r"\d+\s*[~∼～-]\s*\d+", n)), None)
                if range_:
                    bad = bad or ("many", [n for n, _ in names], f"택{range_}")
                elif len(many) > 1 or not many[0]:
                    bad = bad or ("mixed" if len(many) > 1 else "none", [n for n, _ in names], ", ".join(f"택{n}" for n in many))
                groups.append((many[0] if len(many) == 1 else 0, names))
            terms[sem] = term(fix, groups, bad)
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
                for k in sems:
                    bad.setdefault(k, ("clash" if take else "none", [n[0] for n in names], "/".join(map(str, take))))
                    picks[k].append((0, [(n[0], n[1]) for n in names]))
            elif len(names) == 2 and len(sems) == 2 and sems[0] // 2 == sems[1] // 2 and "교차" in names[0][3] + names[1][3]:
                for k in sems:
                    fix[k].append((f"{names[0][0]}↔{names[1][0]}", names[0][1]))
            else:
                for k in sems:
                    picks[k].append((int(many[k]), [(n[0], n[1]) for n in names]))
    # 학교가 학점을 다른 학기 칸에 적으면 합계도 함께 틀어지므로, 한 학기에 들을 만한 학점(25~32)일 때만 믿습니다
    same = {k for k in range(6) if k not in bad and 25 <= (table["total"][k] or 0) <= 32 and abs(sum(c for _, c in fix[k]) + sum(n * g[0][1] for n, g in picks[k]) - table["total"][k]) < 0.01}
    return {SEMS[k]: term(fix[k], picks[k], bad.get(k), table["total"][k] or None) for k in range(6)}, {SEMS[k] for k in same}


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
    near = lambda read, told: min(told, key=lambda x: abs(x - read)) if told else None  # 합계 칸이 여럿이면 읽은 것과 가장 가까운 것
    return {sem: term(t[0], [*t[1], *found[sem][6]], found[sem][3], near(found[sem][4], found[sem][5])) for sem, t in out.items()}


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
            LEFT[f["id"]] = left
            if len(left) > 6:
                yield region, f["name"], f["year"], f["id"], "shape", False, True, set()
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


# ---------- 나머지 시도: 학교알리미에 공시된 문서 ----------
LEFT = {}  # {원본 파일 번호: 어느 묶음인지 알 수 없는 과목}
KNOWN = {}  # 과목 이름. 문서에서 과목 칸을 찾고, 한 칸에 이어 적은 이름을 나눌 때 씁니다
COURSE = re.compile(r"중점|예술|음악|미술|체육|영어과|특수|직업|대안|영재|IB|거점|전문|(?<![1·,~] )2학년 교육과정 편제표\(")  # 여러 과정의 표가 있으면 이런 말이 없는 표를 먼저 봅니다
TRADE = re.compile(r"((?<!보통)(?<!일반)(?<![교학성결효])과|계열)\s*[)\]〉>》]*\s*$")  # "전기·전자과", "(체육계열)": 다른 표가 있으면 쓰지 않습니다


def read_document(path):
    """문서 하나 → [[입학 연도, 제목, {학기: [지정, 교대, 그룹, 까닭, …]}, [합계가 맞는 학기], [남은 과목]]]. 올해 전학년 표의 연도는 "전"입니다"""
    if not KNOWN:
        ref = json.loads((ROOT / "assets" / "data" / "reference.json").read_text(encoding="utf-8"))
        KNOWN.update({short(n): n for n in [s["name"] for s in ref["subjects"]] + ref["extras"]})
    try:
        plans = plans_of(items_of(path, KNOWN), KNOWN)
    except Exception as e:  # 암호가 걸렸거나 깨진 파일
        return path.stem, [["", f"{type(e).__name__}: {e}"[:80], {}, [], []]]
    return path.stem, [[p["year"], p["title"][-80:], terms, sorted(same), left] for p in plans for terms, same, left in [doc_terms(p)]]


def first_year():
    """올해 1학년이 모두 배우는 과목 {학교 코드: {과목}} (scripts/first_year.py)"""
    with open(ROOT / "data" / "neis_2026_grade1.csv", encoding="utf-8-sig", newline="") as f:
        return {r["표준학교코드"]: {plain(n) for n in r["모든 반이 배우는 과목"].split("|") if n} for r in csv.DictReader(f)}


def from_document(plans):
    """한 학교의 같은 입학 연도 표들 → (학기, 표가 여럿인지, 합계가 맞는 학기). 과정마다 표가 다르면 일반 과정의 표를 씁니다"""
    kinds = {json.dumps([p[2][s][:3] for s in SEMS], ensure_ascii=False) for p in plans if len(p[3]) == 6}
    plans = [p for p in plans if not TRADE.search(p[1])] or plans
    general = lambda p: not COURSE.search(p[1][-50:])
    good = lambda p: len(p[3]) >= 3 and len(p[4]) <= 6  # 쓸 만하게 읽힌 표
    _, _, terms, same, left = max(plans, key=lambda p: (good(p), good(p) and general(p), len(p[3]) - 9 * (len(p[4]) > 6), -len(p[4]) > -3, general(p)))
    clear = set(same) | {s for s in SEMS if terms[s][3]}  # 합계가 맞거나, 고르는 수를 왜 알 수 없는지 분명한 학기
    if len(left) > 6 or len(same) < 3 and len(clear) < 6:  # 합계가 거의 맞지 않거나 묶음에 들지 못한 과목이 많으면 표의 모양을 잘못 읽은 것입니다
        return None, len(kinds) > 1, set(), []
    return terms, len(kinds) > 1, set(same), left


def disclosed(folder, pool):
    rows, cells = listed(folder, "si"), kept(folder, "si", read_document, pool, 2) if listed(folder, "si") else {}
    first, found = first_year(), defaultdict(list)
    for stem, plans in sorted(cells.items()):
        found[stem.split("-")[0]] += [p for p in plans if p[2]]
    upper = lambda p: any(p[2][s][0] or p[2][s][2] for s in ("3-1", "3-2"))  # 3학년이 빈 표는 올해 운영하는 1·2학년 표입니다
    for f in rows:
        mine = [p for p in found[f["code"]] if p[0] == YEARS[0] and upper(p)]
        terms, many, same, left = from_document(mine) if mine else (None, False, set(), [])
        region, right = REGION.get(f["region"], f["region"]), True
        if not terms:
            yield region, f["name"], YEARS[0], f["id"], "shape" if mine else "grades" if any(p[0] == "전" for p in found[f["code"]]) else "nothing", many, True, same
            continue
        # 입학 연도를 잘못 안 표를 거릅니다: 올해 1학년이 모두 배우는 과목이 이 표의 1학년에 절반도 없으면 다른 해의 표입니다
        year1 = {plain(n) for s in ("1-1", "1-2") for l in (terms[s][0], terms[s][1], *(g for _, g in terms[s][2])) for x, _ in l for n in x.split("↔")}
        seen = first.get(f["code"], set())
        right = not {"1-1", "1-2"} <= same or len(seen) < 3 or sum(any(n.startswith(x) or x.startswith(n) for n in year1) for x in seen) >= len(seen) / 2
        right &= not any(short(n) in ("공통국어I", "공통수학I", "공통영어I") for s in SEMS[2:] for n, _ in terms[s][0])  # 학기 칸을 잘못 짚은 표
        LEFT[f["id"]] = left
        yield region, f["name"], YEARS[0], f["id"], swapped(terms), many, right, same


def chungbuk(folder, pool):
    """충북: 교육청 게시판의 파일. 입학 연도는 글에 적힌 것이고, 고쳐 올린 글이 있으면 나중 것만 씁니다"""
    rows, cells, posts = listed(folder, "cb"), kept(folder, "cb", read_document, pool, 2) if listed(folder, "cb") else {}, defaultdict(list)
    for f in rows:
        posts[f["name"], f["year"]].append(f)
    for (school, year), files in sorted(posts.items()):
        newest = max(int(f["id"].split("-")[0]) for f in files)
        mine = [(p, f["id"]) for f in files if int(f["id"].split("-")[0]) == newest for p in cells.get(f["id"], []) if p[2] and p[0] in (year, "", "전")]
        terms, many, same, left = from_document([p for p, _ in mine]) if mine else (None, False, set(), [])
        source = next((i for p, i in mine if p[2] is terms), files[0]["id"])
        LEFT[source] = left
        yield "충청북도", school, year, source, swapped(terms) if terms else "shape", many, True, same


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


def coins(fix, groups):
    """과목마다의 학점을 이름과 같은 차례로 적습니다. "4|4|1;3;3|2"는 지정 과목이 4, 4, 1학점, 첫 묶음은 모두 3학점, 다음 묶음은 3학점과 2학점입니다. 모르는 학점은 비웁니다"""
    say = lambda names: "|".join(f"{c:g}" if c else "" for _, c in names)
    return ";".join([say(fix), *(say(g[:1]) if len({c for _, c in g}) == 1 else say(g) for _, g in groups)])


def copied_coins(hand, read):
    """눈으로 보고 옮긴 학기의 학점. 프로그램이 읽은 것과 이름이 맞고, 더한 값이 옮겨 적은 합계와 똑같을 때만 씁니다"""
    if not read:
        return ""
    known = {plain(n): c for n, c in [*read[0], *(x for _, g in read[1] for x in g)]}
    price = lambda text: [(n, known.get(plain(n))) for n in text.split("|") if n]
    fix, groups = price(hand[0]), [(int(n), price(names)) for n, names in (g.split(":", 1) for g in hand[1].split(";") if g)]
    groups = [(n, [(x, c or (next(iter(all_)) if len(all_ := {c for _, c in g if c}) == 1 else None)) for x, c in g]) for n, g in groups]  # 한 묶음의 학점이 모두 같으면 이름을 바로잡은 과목도 같은 학점입니다
    total = credits(fix, groups)
    return coins(fix, groups) if total and total[0] == total[1] and f"{total[0]:g}" == hand[2] and all(c for _, c in [*fix, *(x for _, g in groups for x in g)]) else ""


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


NO_TABLE = {  # 표를 아예 쓰지 못한 까닭
    "nothing": "학교가 공시한 문서에서 이 입학 연도의 3년 편제표를 글자로 찾지 못했어요. 표가 그림으로 들어 있거나 빠져 있어요.",
    "blank": "올라온 파일에서 2·3학년 과목이 적힌 표를 글자로 찾지 못했어요.",
    "grades": f"학교가 공시한 문서에 {NOW} 1·2·3학년이 배우는 과목만 있고, 이 입학 연도의 3년 편제표는 없어요.",
    "shape": "표의 모양이 보통과 달라서, 앱이 어떤 과목이 한 묶음인지 제대로 읽지 못했어요."}
WRONG_YEAR = "올라온 파일의 제목이나 내용이 {}년 입학생의 것이 아니에요. 학교가 다른 해의 파일을 올린 것 같아요."
OLD_BOOK = "올라온 표에 예전 교육과정 과목({})이 들어 있어서, {}년 입학생의 표가 아닌 것 같아요."
OFFICE = {"광주": "전남광주통합특별시교육청(광주)", "전남": "전남광주통합특별시교육청(전남)"}  # 교육청 이름이 "지역 + 교육청"이 아닌 곳
REGION = {office: region for region, office in OFFICE.items()}
ALIAS = {"건대부고": "건국대학교사범대학부속고등학교", "단대부고": "단국대학교사범대학부속고등학교", "동대부고": "동국대학교사범대학부속고등학교", "동대부여고": "동국대학교사범대학부속여자고등학교",
         "상명대부여고": "상명대학교사범대학부속여자고등학교", "서울사대부고": "서울대학교사범대학부설고등학교", "이화부고": "이화여자대학교사범대학부속이화금란고등학교", "중대부고": "중앙대학교사범대학부속고등학교",
         "홍대부고": "홍익대학교사범대학부속고등학교", "홍대부여고": "홍익대학교사범대학부속여자고등학교", "부산사범대학부설고등학교": "부산대학교사범대학부설고등학교"}
SHORT = [(r"여고$", "여자고등학교"), (r"외고$", "외국어고등학교"), (r"예고$", "예술고등학교"), (r"공고$", "공업고등학교"),
         (r"외대부설고$", "외국어대학교부설고등학교"), (r"동대사대", "동국대학교사범대학"), (r"고$", "고등학교")]


def judge(terms, same):
    """학기마다 채울지, 채우되 조심할 점을 적을지, 비워 두고 까닭을 적을지. same: 학교가 적은 학점 합계와 똑같은 학기, 합계가 적혀 있지 않은 지역은 None.
    → {학기: (지정, 그룹, 학점, 조심할 점)}, {학기: (까닭, 표에 적힌 대로의 지정과 그룹)}"""
    good, gaps = {}, {}
    totals = {sem: credits(t["fix"], [g for g in t["groups"] if g[0]]) for sem, t in terms.items()}
    exact = [totals[s][0] for s in SEMS if totals.get(s) and totals[s][0] == totals[s][1] and not terms[s]["bad"]]
    whole = sum(exact) if len(exact) == 6 else None  # 3년 합계
    for sem in SEMS:
        t, read = terms.get(sem), totals.get(sem)
        if not t or not t["fix"] and not t["groups"]:
            gaps[sem] = (why("empty"), None)
            continue
        draft, care = (t["fix"], t["groups"]), [t["care"]] if t.get("care") else []
        if t["bad"]:
            gaps[sem] = (why(*t["bad"]), draft)
        elif same is not None and sem not in same:
            gaps[sem] = (wrong_sum(t["fix"], t["groups"], read, t["told"]) if read else odd_sum(None), draft)
        elif same is None and read and not 22 <= read[0] <= read[1] <= 34:
            gaps[sem] = (wrong_sum(t["fix"], t["groups"], read), draft)
        else:
            if same is None and not settled(sem, totals):
                care.append(odd_sum(read, whole))
            good[sem] = (*draft, read, " ".join(care))
    return good, gaps


def far(terms, year2):
    """2학년 두 학기가 모두 올해 시간표와 절반도 겹치지 않는 표. 종합고의 다른 과 표를 읽은 것일 수 있습니다. 열 수 있는 과목을 모두 적은 표도 있어 거꾸로도 봅니다"""
    norm, hits = lambda s: plain(re.sub(r"[*★☆■◆●○◎※]+|\[[^\]]*\]", "", s)), []
    for sem, taught in year2.items():
        if sem in terms and terms[sem]["fix"] + terms[sem]["groups"]:
            seen = {norm(s) for s in taught.split("|")}
            mine = {norm(p) for n, _ in terms[sem]["fix"] + [x for _, g in terms[sem]["groups"] for x in g] for p in n.split("↔")}
            hits.append(sum(any(x.startswith(n) for x in seen) for n in mine) < len(mine) * 0.5 and sum(any(x.startswith(n) for n in mine) for x in seen) < len(seen) * 0.5)  # "경제A경제"처럼 반이 붙은 이름이 있습니다
    return bool(hits) and all(hits)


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

    skip, tables, count = Counter(), defaultdict(list), Counter()
    with Pool() as pool:
        for order, read in enumerate((gyeonggi, jeonbuk, incheon, grids, busan, chungbuk, disclosed)):
            for region, name, year, source, terms, mixed, titled, same in read(folder, pool):
                school = find(region, name)
                if year not in YEARS or not school or school[4] not in ("일반고", "자율고"):  # 특성화고·특목고는 학과마다 표가 달라 넣지 않습니다
                    skip[f"{region}: " + ("앱에 없는 학교" if not school else "특성화고·특목고" if year in YEARS else "다른 입학 연도")] += 1
                    continue
                if isinstance(terms, str):
                    good, gaps = {}, {"": (NO_TABLE[terms], None)}
                else:
                    old = max(({n for n, _ in t["fix"] + [x for _, g in t["groups"] for x in g] if plain(n) in OLD or "2015" in n} for t in terms.values()), key=len, default=())
                    good, gaps = judge(terms, same) if titled and len(old) < 3 else ({}, {"": (WRONG_YEAR.format(year) if not titled else OLD_BOOK.format(those(sorted(old)), year), None)})
                upper = [s for s in good if s[0] != "1"]
                other = not isinstance(terms, str) and far(terms, {"2-1": school[7], "2-2": school[8]})
                tables[school[2], year].append(dict(far=other, rank=(-sum(bool(good[s][3]) for s in upper), -order), region=region, school=school, source=source, mixed=mixed, good=good, gaps=gaps))
    # 그림으로 올라오거나 표가 끊긴 원본을 눈으로 보고 옮긴 학기와, 원본을 열어 확인한 까닭
    hand = defaultdict(dict)
    with open(ROOT / "data" / "plan_hand.csv", encoding="utf-8", newline="") as f:
        for code, _, year, sem, fix, groups, credit, text, source, _, care in list(csv.reader(f))[1:]:
            hand[code, year][sem] = (fix, groups, credit, text, source, care)
    out, blank, many = [], [], set()
    for (code, year), found in sorted(tables.items()):  # 같은 입학 연도의 표가 여러 곳에 있으면 올해 시간표와 비슷하고 채울 수 있는 학기가 많은 것, 같으면 조심할 점이 적은 것, 그다음은 교육청에 낸 것
        for x in found:  # 옮겨 적은 뒤 원본이 바뀌었으면 쓰지 않습니다. 직접 옮긴 학기는 프로그램이 읽은 것보다 먼저 씁니다
            x["hand"] = {s: h for s, h in hand.get((code, year), {}).items() if h[4] == x["source"]}
            x["was"] = {sem: x["good"].pop(sem, None) or x["gaps"].get(sem, ("", None))[1] for sem in x["hand"]}
            if set(x["hand"]) == {""}:  # 학과별 표만 있는 학교처럼, 원본을 보고 넣지 않기로 한 표
                x["good"].clear()
        filled = lambda x: len({s for s in [*x["good"], *(s for s, h in x["hand"].items() if not h[3])] if s[:1] in ("2", "3")})
        best = max(found, key=lambda x: (filled(x) > 0 and not x["far"], filled(x), *x["rank"]))
        name, seen = best["school"][1], best["hand"]
        copied = [s for s, x in seen.items() if s and not x[3]]
        upper = filled(best)
        count[best["region"], year, upper] += 1
        if best["mixed"]:
            many.add(code)
        packed = lambda fix, groups: ["|".join(n for n, _ in fix), ";".join(f"{n}:" + "|".join(x for x, _ in g) for n, g in groups)]
        if upper:
            for sem, (fix, groups, read, care) in best["good"].items():
                out.append([best["region"], name, code, year, sem, *packed(fix, groups), f"{read[0]:g}" if read and read[0] == read[1] else "", best["source"], care, coins(fix, groups)])
        out += [[best["region"], name, code, year, sem, *seen[sem][:3], best["source"], seen[sem][5], copied_coins(seen[sem], best["was"][sem])] for sem in copied]
        told = {s: (x[3], x[:2]) for s, x in seen.items() if x[3]}  # 원본을 열어 확인한 까닭
        if copied or any(told):  # 표를 통째로 읽지 못했던 학교도 학기마다 까닭을 적습니다
            rest = best["gaps"].pop("", (why("empty"), None))
            for sem in SEMS[2:]:
                if sem not in copied and sem not in best["good"]:
                    best["gaps"].setdefault(sem, rest)
        if not upper and (len([s for s, g in best["gaps"].items() if s[:1] in ("2", "3") and g[0] == why("empty")]) == 4 or seen.get("", ("",) * 4)[3]):
            best["gaps"] = {"": (NO_TABLE["blank"], None)}
        placed = {plain(n) for s in copied for n in re.split(r"[|;:↔]", "|".join(seen[s][:2]))}
        stray = [n for n in dict.fromkeys(LEFT.get(best["source"], [])) if len(n) < 25 and not re.match(r"[*※☞]|과목명", n) and plain(n) not in placed] if upper and len(copied) < 4 else []
        if stray:
            blank.append([best["region"], name, code, year, "+", f"「{those(stray, 6)}」{last(stray[-1], '은', '는')} 어느 학기의 어느 묶음인지 표에서 알 수 없어 넣지 못했어요.", "", "", best["source"]])
        for sem, (text, draft) in best["gaps"].items():
            text, mine = told.get(sem, (text, None))
            if sem[:1] != "1" and sem not in copied:
                blank.append([best["region"], name, code, year, sem, text, *(mine if mine and any(mine) else (packed(*draft) if draft and any(n for n, _ in draft[1]) else ["", ""])), best["source"]])
    out = [[*r[:9], "예" if r[2] in many else "", *r[9:]] for r in out]
    out.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4]))
    with open(ROOT / "data" / "plans.csv", "w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["지역", "학교", "학교 코드", "입학 연도", "학기", "지정 과목", "선택 그룹(고르는 수:과목)", "학점", "원본 파일 번호", "학과·과정이 여럿", "조심할 점", "과목별 학점(지정;그룹마다)"], *out])
    blank.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4]))
    with open(ROOT / "data" / "plan_gaps.csv", "w", encoding="utf-8-sig", newline="") as f:  # 비워 둔 학기와 까닭. 학기가 비어 있으면 그 입학 연도 전체, "+"는 채웠지만 함께 알려 줄 것입니다
        csv.writer(f, lineterminator="\n").writerows([["지역", "학교", "학교 코드", "입학 연도", "학기", "까닭", "지정 과목", "선택 그룹(고르는 수:과목, 모르면 0)", "원본 파일 번호"], *blank])
    # 학교가 적은 고르는 조건. 대구는 비고 칸이 좁아 끊긴 낱말을 다른 학교 글을 보고 잇습니다
    words, rows = lexicon([t for area, l in SAID.values() for t in l for t in (t.split("\n") if area == "dg" else [t])]), []
    for source, school, year in sorted({(r[8], r[1], r[3]) for r in out if r[8] in SAID}, key=lambda x: (x[1], x[2], x[0])):
        area, l = SAID[source]
        note = conditions([unwrap(t, words) if area == "dg" else t for t in l])
        if note:
            rows.append([source, school, year, note])
    with open(ROOT / "data" / "plan_said.csv", "w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows([["원본 파일 번호", "학교", "입학 연도", "학교가 적은 조건 (원문에서 추림)"], *rows])
    print("조건을 옮긴 표", len(rows))
    print("쓴 줄", len(out), "| 학교", len({r[2] for r in out}), "| 학과·과정이 여럿인 학교", len({r[1] for r in out if r[9]}), "| 조심할 점을 적은 학기", sum(bool(r[10]) for r in out), "| 비운 학기", len(blank))
    print("지역, 입학 연도, 채운 2·3학년 학기 수, 학교 수")
    for k, v in sorted(count.items()):
        print("  ", *k, v)
    print("넣지 않은 표")
    for k, v in sorted(skip.items()):
        print("  ", k, v)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
