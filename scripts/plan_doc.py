#!/usr/bin/env python3
"""학교알리미에 공시된 한글 문서(hwp, hwpx)에서 입학 연도별 3년 편제표를 찾아 읽습니다. scripts/read_plans.py 가 씁니다.

한 문서에 학년마다 표가 따로 있어, 표 앞의 제목에서 입학 연도를 읽습니다. 표는 과목이 한 줄씩 있거나 한 칸에 여럿 적혀 있고,
학기 칸이 합쳐진 줄들이 한 선택 그룹입니다. "택 N"은 학기 칸이나 옆의 선택·비고 칸에 있습니다.
읽은 학점이 학교가 적은 학기별 합계와 같은 학기만 믿습니다."""
import re, struct, tempfile, unicodedata, zipfile, zlib
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

SEMS = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2"]
plain = lambda s: re.sub(r"(?<=[^\dA-Z])([1-3])$", lambda m: "I" * int(m[1]), unicodedata.normalize("NFKC", re.sub(r"[\s·・ㆍᆞ‧∙•․･⋅˙.,'’`\"“”*★☆◆●※]", "", s)).upper())


# ---------- 문서를 글과 표의 차례로 ----------
def records(data):
    at = 0
    while at + 4 <= len(data):
        head = struct.unpack_from("<I", data, at)[0]
        at, tag, level, size = at + 4, head & 0x3FF, (head >> 10) & 0x3FF, head >> 20
        if size == 0xFFF:
            size, at = struct.unpack_from("<I", data, at)[0], at + 4
        yield tag, level, data[at:at + size]
        at += size


def letters(data):
    """문단의 글. 32보다 작은 값은 표나 그림 같은 조작 글자이고, 대부분 여덟 자리를 차지합니다"""
    out, i, codes = [], 0, struct.unpack(f"<{len(data) // 2}H", data[:len(data) // 2 * 2])
    while i < len(codes):
        c = codes[i]
        out.append(chr(c) if c >= 32 and not 0xD800 <= c < 0xE000 else "\n" if c in (10, 13) else " " if c in (9, 30, 31) else "-" if c == 24 else "")
        i += 1 if c >= 32 or c in (0, 10, 13) or 24 <= c <= 31 else 8
    return "".join(out).rstrip("\n")


def hwp5(path):
    import olefile
    with olefile.OleFileIO(str(path)) as ole:
        flag = struct.unpack_from("<I", ole.openstream("FileHeader").read(), 36)[0]
        if flag & 2:
            raise ValueError("암호가 걸린 문서")
        info = ole.openstream("DocInfo").read()
        tint = lambda body: "" if len(body) < 40 or not body[32] & 1 or body[36:40] in (b"\xff\xff\xff\xff", b"\xff\xff\xff\0") else body[36:39].hex()
        lines = [(body[14] == 0, body[20] == 0, tint(body)) for tag, _, body in records(zlib.decompress(info, -15) if flag & 1 else info) if tag == 20 and len(body) > 20]  # 테두리 모양마다 (위 선이 없음, 아래 선이 없음, 바탕색)
        out = []
        for name in sorted((e for e in ole.listdir() if e[0] == "BodyText"), key=lambda e: int(re.sub(r"\D", "", e[1]) or 0)):
            data, stack = ole.openstream(name).read(), []
            for tag, level, body in records(zlib.decompress(data, -15) if flag & 1 else data):
                while stack and level <= stack[-1][0]:
                    stack.pop()
                if tag == 71 and body[:4] == b" lbt":
                    out.append(("표", dict(rows=0, cells=[])))
                    stack.append((level, out[-1][1]))
                elif tag == 77 and stack:
                    stack[-1][1]["rows"] = struct.unpack_from("<H", body, 4)[0]
                elif tag == 72 and stack and level == stack[-1][0] + 1 and len(body) >= 34:  # 칸: 열, 행, 가로·세로로 합친 수, 폭
                    c, r, w, h, wide = struct.unpack_from("<4HI", body, 8)
                    edge = struct.unpack_from("<H", body, 32)[0]
                    stack[-1][1]["cells"].append([r, c, h, w, "", wide, *(lines[edge - 1] if 0 < edge <= len(lines) else (False, False, ""))])
                elif tag == 67:
                    text = letters(body)
                    if stack and stack[-1][1]["cells"]:
                        cell = stack[-1][1]["cells"][-1]
                        cell[4] += ("\n" if cell[4] else "") + text
                    elif not stack and text.strip():
                        out.append(("글", text.strip()))
        return out


def hwpx(path):
    name, out, edges = lambda e: e.tag.rsplit("}", 1)[-1], [], {}

    def walk(e, inside):
        if name(e) == "tbl":
            cells = []
            out.append(("표", dict(rows=int(e.get("rowCnt") or 0), cells=cells)))
            for tc in (c for tr in e if name(tr) == "tr" for c in tr if name(c) == "tc"):
                part = {name(x): x for x in tc}
                lines = ["".join("".join(t.itertext()) for run in p if name(run) == "run" for t in run if name(t) == "t") for p in part["subList"] if name(p) == "p"] if "subList" in part else []
                cells.append([int(part["cellAddr"].get("rowAddr")), int(part["cellAddr"].get("colAddr")), int(part["cellSpan"].get("rowSpan")), int(part["cellSpan"].get("colSpan")), "\n".join(lines), int(part["cellSz"].get("width")), *edges.get(tc.get("borderFillIDRef"), (False, False, ""))])
                if "subList" in part:
                    walk(part["subList"], True)
        else:
            if name(e) == "p" and not inside:  # 표가 든 문단에 적힌 글은 대개 그 표의 제목이라 먼저 적습니다
                text = " ".join("".join(t.itertext()) for run in e if name(run) == "run" for t in run if name(t) == "t").strip()
                if text:
                    out.append(("글", text))
            for x in e:
                walk(x, inside)

    with zipfile.ZipFile(path) as z:
        for n in (n for n in z.namelist() if n.endswith("header.xml")):
            for e in (e for e in ET.fromstring(z.read(n)).iter() if name(e) == "borderFill"):
                kind = {name(x): x.get("type") for x in e}
                tint = next((x.get("faceColor") or "" for x in e.iter() if name(x) == "winBrush"), "").lower()
                edges[e.get("id")] = kind.get("topBorder") == "NONE", kind.get("bottomBorder") == "NONE", "" if tint in ("none", "#ffffff") else tint
        for n in sorted((n for n in z.namelist() if re.search(r"section\d+\.xml$", n)), key=lambda n: int(re.findall(r"\d+", n)[-1])):
            walk(ET.fromstring(z.read(n)), False)
    return out


def xlsx(path):
    import io, warnings
    import openpyxl
    from openpyxl.utils import get_column_letter
    warnings.simplefilter("ignore")
    out = []
    for sheet in openpyxl.load_workbook(io.BytesIO(path.read_bytes()), data_only=True).worksheets:
        if sheet.sheet_state != "visible":
            continue
        high, wide = min(sheet.max_row, 400), min(sheet.max_column, 60)
        size = lambda c: round((sheet.column_dimensions[get_column_letter(c)].width or 8.4) * 700)
        spans = {(m.min_row, m.min_col): (m.max_row - m.min_row + 1, m.max_col - m.min_col + 1) for m in sheet.merged_cells.ranges}
        hidden = {(r, c) for m in sheet.merged_cells.ranges for r in range(m.min_row, m.max_row + 1) for c in range(m.min_col, m.max_col + 1)} - set(spans)
        cells, line = [], lambda side: bool(side and side.style)
        for r in range(1, high + 1):
            for c in range(1, wide + 1):
                if (r, c) not in hidden:
                    cell, (h, w) = sheet.cell(r, c), spans.get((r, c), (1, 1))
                    value = cell.value
                    number = isinstance(value, (int, float)) and not isinstance(value, bool)
                    text = "" if value is None else f"({-value:g})" if number and value < 0 else f"{value:g}" if number else str(value)  # -3은 화면에 "(3)"으로 보이게 한 칸입니다
                    cells.append([r - 1, c - 1, h, w, text, sum(size(x) for x in range(c, c + w)), not line(cell.border.top), not line(sheet.cell(r + h - 1, c).border.bottom), str(cell.fill.fgColor.rgb if cell.fill.fgColor.type == "rgb" else cell.fill.fgColor.theme) if cell.fill.fill_type == "solid" else ""])
        begin = next((c[0] for c in cells if re.match(r"\s*(구분|교과|영역|과목|지정)", c[4])), 0)
        head = [c[4] for c in cells if c[0] < min(begin, 8) and c[4].strip()]  # 표의 머리글 위에 적은 제목
        out += [("글", sheet.title), ("글", " ".join(head)[:300]), ("표", dict(rows=high, cells=cells))]
    return out


def pdf(path, known):
    """PDF의 표를 한글 표와 같은 모양으로. 과목 이름이 여럿 나오는 쪽만 봅니다"""
    import logging, subprocess
    import pdfplumber
    from pdfplumber.table import cells_to_tables, edges_to_intersections, intersections_to_cells
    from plan_grid import thin
    logging.getLogger("pdfminer").setLevel(logging.ERROR)
    try:
        said = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace").split("\f")
    except FileNotFoundError:
        said = None
    names, out = [k for k in known if len(k) >= 3], []
    with pdfplumber.open(path) as book:
        for n, page in enumerate(book.pages):
            text = plain(said[n] if said and n < len(said) and said[n].strip() else page.extract_text() or "")
            if sum(k in text for k in names) < 8:
                continue
            flat, tall = thin(page)  # 점선까지 찾은 선
            tall = whole(tall)
            words, low = [dict(w, text=w["text"].replace("\0", " ")) for word in page.extract_words(x_tolerance=1.5, y_tolerance=2, return_chars=True) for w in apart(word, tall)], 0
            for side in (1, 2):  # 쪽이 바뀌는 자리에는 윗선이나 아랫선이 없는 표가 많습니다. 세로선 여럿이 함께 시작하고 끝나는 높이에 선을 넣습니다
                spots = {}
                for line in (l for l in tall if l[2] - l[1] > 20):
                    spots.setdefault(round(line[side] / 3), []).append(line)
                flat += [(min(l[side] for l in ls) if side == 1 else max(l[side] for l in ls), min(l[0] for l in ls), max(l[0] for l in ls)) for ls in spots.values() if len(ls) > 3]
            edges = [dict(orientation="h", x0=a, x1=b, top=y, bottom=y, width=b - a, height=0) for y, a, b in whole(flat)]
            edges += [dict(orientation="v", x0=x, x1=x, top=a, bottom=b, width=0, height=b - a) for x, a, b in tall]
            found = [t for t in cells_to_tables(intersections_to_cells(edges_to_intersections(edges, 4, 4))) if len(t) > 3]
            # 한 장에 두 쪽씩 인쇄한 문서는 왼쪽 쪽을 다 읽고 오른쪽으로 갑니다
            half, spread = page.width / 2, page.width > page.height and {min(b[0] for b in t) > page.width / 2 for t in found} == {True, False} and all(max(b[2] for b in t) < page.width / 2 + 10 or min(b[0] for b in t) > page.width / 2 - 10 for t in found)
            side, every = -1, words
            for boxes in sorted(found, key=lambda t: (spread and min(b[0] for b in t) > half - 10, min(b[1] for b in t))):
                if spread and side != (min(b[0] for b in boxes) > half - 10):
                    side, low = min(b[0] for b in boxes) > half - 10, 0
                    words = [w for w in every if (w["x0"] > half - 5) == side]
                top, lines = min(b[1] for b in boxes), {}
                for w in words:
                    if low <= w["top"] < top - 1:
                        lines.setdefault(round(w["top"] / 3), []).append(w["text"])
                out += [("글", " ".join(l)) for _, l in sorted(lines.items())]
                low = max(b[3] for b in boxes)
                boxes = [b for b in boxes if b[2] - b[0] > 3 and b[3] - b[1] > 3]
                ys, xs = marks([y for b in boxes for y in (b[1], b[3])]), marks([x for b in boxes for x in (b[0], b[2])])
                near = lambda l, v: min(range(len(l)), key=lambda i: abs(l[i] - v))
                cells = []
                for x0, y0, x1, y1 in boxes:
                    inside = sorted((w for w in words if x0 <= (w["x0"] + w["x1"]) / 2 < x1 and y0 <= (w["top"] + w["bottom"]) / 2 < y1), key=lambda w: (round((w["top"] + w["bottom"]) / 6), w["x0"]))
                    rows = {}
                    for w in inside:
                        rows.setdefault(round((w["top"] + w["bottom"]) / 6), []).append(w["text"])
                    r, c = near(ys, y0), near(xs, x0)
                    cells.append([r, c, max(near(ys, y1) - r, 1), max(near(xs, x1) - c, 1), "\n".join(" ".join(l) for _, l in sorted(rows.items())), round((x1 - x0) * 100), False, False, ""])
                out.append(("표", dict(rows=len(ys) - 1, cells=cells, left=[round((x - xs[0]) * 100) for x in xs], page=n)))
    return out


MARK = re.compile(r"[\d.()\[\]<>택학기년점교차↔~-]{2,}")


def apart(word, tall):
    """좁은 칸이 나란해서 "1학기2학기1학기"처럼 붙어 버린 말을 세로선에서 나눕니다. 칸을 조금 넘친 과목 이름은 그대로 둡니다"""
    chars = word.pop("chars")
    cuts = sorted(x for x, a, b in tall if word["x0"] + 1 < x < word["x1"] - 1 and a - 1 <= (word["top"] + word["bottom"]) / 2 <= b + 1) if MARK.fullmatch(word["text"]) else []
    parts = {}
    for c in chars:
        parts.setdefault(sum(x < (c["x0"] + c["x1"]) / 2 for x in cuts), []).append(c)
    if len(parts) < 2:
        return [word]
    return [dict(word, text="".join(c["text"] for c in cs), x0=cs[0]["x0"], x1=cs[-1]["x1"]) for _, cs in sorted(parts.items())]


def whole(parts):
    """[(자리, 처음, 끝)] 조각을 같은 자리끼리 이어 긴 선으로"""
    out, spots = [], []
    for at, a, b in sorted(parts):
        if spots and at - spots[-1][0][0] <= 2:
            spots[-1].append((at, a, b))
        else:
            spots.append([(at, a, b)])
    for spot in spots:
        at, runs = sum(p[0] for p in spot) / len(spot), []
        for _, a, b in sorted(spot, key=lambda p: p[1]):
            if runs and a - runs[-1][1] <= 3:
                runs[-1][1] = max(runs[-1][1], b)
            else:
                runs.append([a, b])
        out += [(at, a, b) for a, b in runs if b - a > 4]
    return out


def marks(values):
    """가까운 자리를 하나로 묶습니다"""
    out = []
    for v in sorted(values):
        if not out or v - out[-1] > 2.5:
            out.append(v)
    return out


# ---------- 표를 과목 줄로 ----------
FULL = re.compile(r"\s*(\d+(?:\.\d+)?)\s*(?:학점)?\s*")
SPARE = re.compile(r"\s*[(（\[<]\s*(\d+(?:\.\d+)?)\s*[)）\]>]\s*")
TAKE = re.compile(r"(?:(?<!선)(?<!선\s)택|선택(?=\s*[(（]?\s*\d+\s*과목))\s*[(（]?\s*(\d+)")  # "학생선택(2학년)"의 2는 고르는 수가 아닙니다
VAGUE = re.compile(r"(?<!선)(?<!선\s)택\s*\d+\s*(?:이상|이내|[~∼～/]|-\s*\d|또는)|(?<!선)(?<!선\s)택\s*(?=$|[^\d\s(（])")
CROSS = re.compile(r"\(?\s*(?:학기)?\s*(?:별)?\s*(?:교차|교체|교환|순환)\s*(?:이수|편성|수강)?\s*↔?\s*\)?|↔")
SUMS = re.compile(r"소계|합계|총계|총이수|^계$|이수학점|편성학점|체험활동|동아리|자율.?자치|진로활동|과목수|교과계|총합|학점계|학점수|봉사활동")
AWAY = re.compile(r"공유캠퍼스|온라인 ?학교|[(（][가-힣a-z]*(?:온|on|온라인)[)）]|공동 ?교육|거점|방과후|증배|순증|소인수|희망|추가 ?선택|추가 ?교육과정|대학 ?연계|특색 ?과목")


def layout(table):
    """줄마다 [(왼쪽, 오른쪽, 칸 번호)]. 폭을 더해 자리를 정하므로 칸 번호가 어긋난 표도 맞습니다"""
    held, out = {}, []
    for i, (r, c, h, w, _, wide, *_) in enumerate(table["cells"]):
        for y in range(r, r + max(h, 1)):
            held.setdefault(y, []).append((c, i, wide))
    for y in range(max(held, default=-1) + 1):
        x, line = 0, []
        for c, i, wide in sorted(held.get(y, [])):
            x = table["left"][c] if "left" in table else x  # PDF는 자리를 그대로 압니다
            line.append((x, x + wide, i))
            x += wide
        out.append(line)
    return out


def heading(table, lines):
    """학기 칸의 자리 {학기: x}와 머리글이 끝나는 줄"""
    text = lambda i: re.sub(r"\s", "", table["cells"][i][4])
    for y, line in enumerate(lines[:12]):
        found = []
        for a, b, i in line:
            m = re.fullmatch(r"(?:([123])학년)?-?([12])학기(?:학점수?)?(?:\(.*\))?|([123])-([12])(?:학기)?|()([12])", text(i))
            if m:
                grade = m[1] or m[3] or ""
                for up in range(y - 1, -1, -1):
                    over = next((j for p, q, j in lines[up] if p <= (a + b) / 2 < q), None)
                    g = re.search(r"([123])학년", text(over)) if over is not None and not grade else None
                    grade = grade or (g and g[1])
                if m[6] is None or grade:
                    found.append((grade, m[2] or m[4] or m[6], (a + b) / 2, i))
        if len({f[3] for f in found}) >= 6:
            found = list({f[3]: f for f in found}.values())
            graded = [f for f in found if f[0]]
            found = graded if len(graded) == 6 else found[:6]  # "학생 선택 | 1학기 | 2학기"처럼 학년이 없는 칸이 앞에 더 있는 표
            sems = [f"{g}-{s}" for g, s, _, _ in found]
            if sems != SEMS and [f[1] for f in found] == ["1", "2"] * 3:
                sems = SEMS
            if sems == SEMS:
                return dict(zip(SEMS, (f[2] for f in found))), y + 1
    return None, 0


def cut(text, known, seen={}):
    """칸에 적힌 과목들. 같은 글이 자주 나와 결과를 기억해 둡니다"""
    if text not in seen:
        seen[text] = pieces(text, known)
    return seen[text]


BROKEN = {"‚": "2", "ƒ": "3", "„": "4", "…": "5", "†": "6", "‡": "7", "ˆ": "8", "‰": "9"}  # 동그라미 숫자 글꼴이 깨진 PDF: "택„"은 택4
mended = lambda t: re.sub(r"택\s*([‚ƒ„…†‡ˆ‰])", lambda m: "택" + BROKEN[m[1]], re.sub(r"\[\s*택\s*\]", "[택1]", t))


CHAIN = re.compile(r"([가-힣A-Za-z][가-힣A-Za-z·\- ]*?)(\s*)([1Ⅰ])((?:\s*[,，/·]\s*[2-4ⅡⅢⅣ])+)(?![\d가-힣A-Za-z])")


def unroll(m):
    """"스포츠 생활1, 2" → "스포츠 생활1, 스포츠 생활2" """
    marks = [m[3], *re.findall(r"[2-4ⅡⅢⅣ]", m[4])]
    return ", ".join(f"{m[1].strip()}{m[2]}{x}" for x in marks) if "".join(marks) in ("12", "123", "1234", "ⅠⅡ", "ⅠⅡⅢ", "ⅠⅡⅢⅣ") else m[0]


def pieces(text, known):
    """줄이 바뀐 이름은 잇고, 쉼표·빗금·줄바꿈으로 적은 목록은 나눕니다"""
    text = CHAIN.sub(unroll, text)
    whole = re.sub(r"\s*\n\s*", " ", text).strip()
    if not re.search(r"[가-힣A-Za-z]", whole):
        return []
    if "/" in whole and all(plain(p) in known for p in whole.split("/")):  # "여행지리/역사로 탐구하는 현대 세계"
        return [p.strip() for p in whole.split("/")]
    if plain(whole) in known or not re.search(r"[,，、/;▪\n]", text.strip()) and not split(plain(whole), known):
        return [whole]
    out = []
    for part in re.split(r"[,，、;▪](?![^()]*\))|/(?!\s*(?:도덕|역사(?!로))|[^\[\]]*\])", text):
        flat = re.sub(r"\s*\n\s*", " ", part).strip()
        lines = [x.strip() for x in part.split("\n") if x.strip()]
        if not flat:
            continue
        if "/" in flat and all(plain(p) in known for p in flat.split("/")):
            out += [p.strip() for p in flat.split("/")]
        elif plain(flat) in known:
            out.append(flat)
        elif len(lines) > 1 and all(plain(x) in known or plain(re.sub(r"[(\[][^()\[\]]*[)\]]", "", x)) in known for x in lines):
            out += lines
        else:
            out += [known[k] for k in split(plain(flat), known) or []] or [flat]
    return out


def split(k, known):
    """아는 이름만 이어 붙은 글이면 그 이름들, 아니면 None. 뒤에서부터 차례로 맞춰 봅니다"""
    rest = {len(k): []}
    for i in range(len(k) - 1, -1, -1):
        j = next((j for j in range(min(len(k), i + 24), i + 1, -1) if j in rest and k[i:j] in known), None)
        if j:
            rest[i] = [k[i:j], *rest[j]]
    return rest.get(0)


def rows_of(table, known, before=None, mode=0):
    """표 하나 → {"at": 학기 칸의 자리, "body": 과목 줄, "sums": 합계 줄}. 머리글이 없으면 바로 앞 표(before)의 자리를 씁니다.
    mode: 칸을 합치지 않고 묶음을 나타낸 표를 어떻게 볼지. 0 무시, 1 위아래 칸 모두 선이 없으면 한 칸, 2 한쪽만 없어도 한 칸,
          3 한 학기 안에서 바탕색이 같으면 떨어져 있어도 한 칸 (고르는 수가 하나만 적혀 있을 때), 4 바탕색이 같은 위아래 칸은 한 칸"""
    lines, cells = layout(table), table["cells"]
    here = lambda y, x: next((i for a, b, i in lines[y] if a <= x < b), None)
    at, start = heading(table, lines)
    wide = max((line[-1][1] for line in lines if line), default=0)
    if not at:
        if not before or not lines or abs(wide - before["wide"]) > before["wide"] * 0.03:
            return None
        at, start = before["at"], 0
    edge = min(at.values())
    body, sums, hits = [], [], Counter()
    for y in range(start, len(lines)):  # 아는 과목이 가장 많이 적힌 세로줄이 과목 칸입니다. "기술·가정/정보" 같은 교과 칸과 헷갈리지 않게 그 자리만 봅니다
        for a, b, i in lines[y]:
            if (a + b) / 2 < edge and cells[i][0] == y:
                got = [n for n in cut(cells[i][4], known) if plain(n) in known]
                if got:
                    hits[round((a + b) / 2)] += len(got)
    if not hits:
        return None
    near = {x: sum(n for z, n in hits.items() if abs(z - x) < 900) for x in hits}
    middle = max(near, key=near.get)
    head = {}
    for y in range(start):
        for a, b, i in lines[y]:
            head[i] = (a, b, re.sub(r"\s", "", cells[i][4]))
    score = {}
    for a, b, t in head.values():
        if re.search(r"학점|단위", t) and not re.search(r"합|총|필수", t) and not any(a <= x < b for x in at.values()):
            pairs = [(FULL.fullmatch(cells[u][4]), {FULL.fullmatch(cells[i][4])[1] for i in (here(y, x) for x in at.values()) if i is not None and FULL.fullmatch(cells[i][4])}) for y in range(start, len(lines)) for u in [here(y, (a + b) / 2)] if u is not None]
            score[(a + b) / 2] = sum(1 for m, seen in pairs if m and len(seen) == 1 and m[1] in seen and float(m[1]) <= 5)
    unit = max(score, key=score.get) if score and max(score.values()) > 3 else before["unit"] if before and at is before["at"] else None
    if at is not (before or {}).get("at"):  # "1학기 과목 | 2학기 과목"처럼 과목 칸이 둘인 표
        full = lambda x: sum(1 for y in range(start, len(lines)) if here(y, x) is not None and any(plain(n) in known for n in cut(cells[here(y, x)][4], known)))
        twin = sorted((a + b) / 2 for a, b, t in head.values() if t in ("1학기", "2학기") and b <= edge and full((a + b) / 2) > 7)
    else:
        twin = before["twin"]
    many = next(((a + b) / 2 for a, b, t in head.values() if re.search(r"^(선택|이수|택)?과목수$|^선택수$", t) and b <= edge), None) if at is not (before or {}).get("at") else before["many"]
    joined, words = {}, {}
    together = {0: None, 1: lambda a, b: a[7] and b[6], 2: lambda a, b: a[7] or b[6], 3: lambda a, b: a[8] and a[8] == b[8] and not (FULL.fullmatch(a[4]) and FULL.fullmatch(b[4])), 4: lambda a, b: a[8] and a[8] == b[8]}[mode]
    root = lambda i: i if joined.get(i, i) == i else root(joined[i])
    def join(a, b):
        both = [*words.get(root(a), [cells[a][4]]), *words.get(root(b), [cells[b][4]])]
        joined[root(b)] = root(a)
        words[root(a)] = both

    column = {x: list(dict.fromkeys(i for i in (here(y, x) for y in range(start, len(lines))) if i is not None)) for x in at.values()}
    for ids in column.values():
        for k, i in enumerate(ids):  # "12" 아래 빈칸을 지나 "[택3]"만 적힌 칸까지는 한 묶음입니다
            last = next((n for n in range(k + 1, len(ids)) if cells[ids[n]][4].strip()), None)
            if FULL.fullmatch(cells[i][4]) and float(FULL.fullmatch(cells[i][4])[1]) > 5 and last and TAKE.search(cells[ids[last]][4]) and not re.search(r"\d", TAKE.sub("", cells[ids[last]][4])):
                for j in ids[k + 1:last + 1]:
                    if root(i) != root(j):
                        join(i, j)
        tints = {}
        for i in ids if mode == 3 else ():
            if cells[i][8] and not (FULL.fullmatch(cells[i][4]) and float(FULL.fullmatch(cells[i][4])[1]) <= 5):
                tints.setdefault(cells[i][8], []).append(i)
        for same in tints.values():
            if sum(bool(TAKE.search(cells[i][4])) for i in same) == 1:
                for j in same[1:]:
                    if root(same[0]) != root(j):
                        join(same[0], j)
    for x in at.values():
        for y in range(start, len(lines) - 1):
            a, b = here(y, x), here(y + 1, x)
            if mode and a is not None and b is not None and root(a) != root(b) and together(cells[a], cells[b]) and not (TAKE.search(cells[b][4]) and TAKE.search(" ".join(words.get(root(a), [cells[a][4]])))):
                join(a, b)
    for y in range(start, len(lines)):
        line = lines[y]
        if len({i for a, b, i in line if re.fullmatch(r"[12]학기", re.sub(r"\s", "", cells[i][4]))}) >= 4 or not line:
            continue
        term = {s: here(y, x) for s, x in at.items()}
        if len(set(term.values())) < 4 and sum(bool(re.search(r"\d\s*학년|필수|이상|이내", cells[i][4])) or len(cells[i][4]) > 12 for i in set(term.values()) if i is not None):  # "1학년 | 2학년 | 3학년"이나 표를 가로지르는 안내 글
            continue
        left = [i for a, b, i in line if a < edge and i not in term.values()]
        label = re.sub(r"\s", "", "".join(cells[i][4] for i in left))
        home = here(y, middle)
        names = cut(cells[home][4], known) if home in left else []
        if len(names) > 1 and cells[home][2] == len(names) and any(here(cells[home][0], x) != here(cells[home][0] + 1, x) for x in at.values()):  # 과목 칸만 합쳐진 줄들: 줄마다 한 과목씩
            names, home = [names[y - cells[home][0]]], (home, y)
        if len(twin) == 2:
            names = names or [n for x in twin if here(y, x) is not None for n in cut(cells[here(y, x)][4], known)]
        if SUMS.search(re.sub(r"\s", "", "".join(names))):
            names = []
        value = {s: " ".join(w for w in words.get(root(i), [cells[i][4]]) if w.strip())[:200].strip() if i is not None else "" for s, i in term.items()}
        value = {s: "" if v in ("0", "-") else mended(v) for s, v in value.items()}  # 빈칸 대신 0을 적은 표
        term = {s: root(i) if i is not None else None for s, i in term.items()}
        large = sum(bool(FULL.fullmatch(v)) and float(FULL.fullmatch(v)[1]) > 8 for v in value.values()) > 3  # "33 33 33 …"은 이름이 낯선 합계 줄
        if (SUMS.search(label) or large) and not any(plain(n) in known for n in names) or not names:
            nums = {s: float(FULL.fullmatch(v)[1]) for s, v in value.items() if FULL.fullmatch(v)}
            if len(nums) >= 4 and len(set(term.values())) >= 5:
                sums.append((label, nums))
            continue
        if len(twin) == 2 and all(here(y, x) is not None for x in twin):  # 과목 칸이 "1학기 과목 | 2학기 과목" 둘인 표: 한 줄을 두 줄로 나눕니다
            u = here(y, unit) if unit else None
            for k, x in enumerate(twin):
                own = cells[here(y, x)][4]
                if cut(own, known):
                    body.append(dict(names=cut(own, known), home=(here(y, x), k), term=term, value={s: v if s[2] == "12"[k] else "" for s, v in value.items()}, unit=float(FULL.fullmatch(cells[u][4])[1]) if u is not None and FULL.fullmatch(cells[u][4]) else None,
                                     side=[(i, re.sub(r"\s+", " ", cells[i][4]).strip()) for a, b, i in line if a > edge and i not in term.values() and TAKE.search(cells[i][4])], label=label, mark=None))
            continue
        side = [i for a, b, i in line if a > edge and not any(a <= x < b for x in at.values()) or a < edge and i != home]
        u = here(y, unit) if unit else None
        count, tall = (cells[here(y, many)][4].strip(), cells[here(y, many)][2]) if many and here(y, many) is not None else ("", 0)
        mark = next((re.sub(r"\s", "", cells[i][4]) for i in left if re.fullmatch(r"\s*(?:학생)?\s*선택\s*(?:군|그룹)?\s*[\dA-Z가-하]{1,2}\s*(?:군|그룹)?\s*", cells[i][4])), here(y, many) if tall > 1 else "") if re.fullmatch(r"\d+", count) else ""
        body.append(dict(names=names, home=home, term=term, value=value, unit=float(FULL.fullmatch(cells[u][4])[1]) if u is not None and FULL.fullmatch(cells[u][4]) else None,
                         side=[(i, re.sub(r"\s+", " ", cells[i][4]).strip()) for i in side if cells[i][4].strip()], label=label, mark=None if mark == "" else (mark, int(count))))
    return dict(at=at, unit=unit, many=many, twin=twin, wide=wide, body=body, sums=sums)


# ---------- 문서에서 입학 연도별 편제표 찾기 ----------
def year_of(text):
    """표에 가까운 글부터 입학 연도를 찾습니다. 올해 1·2·3학년을 함께 적은 표면 "전", 찾지 못하면 빈 글"""
    text = "\n".join(line for line in text.split("\n") if not re.match(r"\s*[※☞*＊]", line) or re.search(r"20\d\d\s*학년도", line))  # 표의 기호를 풀이한 줄은 제목이 아닙니다
    last = text[-40:]
    near = next((y for y in ([year_in(last)] if re.search(r"20\d\d", last) else []) + [year_in(text[-n:]) for n in (90, 250, 600)] if y is not None), "")
    return near or year_in(text.strip().split("\n")[-1]) or ""  # 여러 학년이 함께 나오면 표 바로 앞줄만 봅니다


def year_in(text):
    """제목에서 입학 연도. "2026학년도 입학생", "2026학년도 1학년" 가운데 표에 가장 가까운 것. 공시 자료는 모두 2026학년도 것입니다"""
    text = re.sub(r"[\[\]<>〈〉「」]", " ", text)
    found = [(m.end(), m[1] or m[2]) for m in re.finditer(r"(20\d\d)\s*(?:학년도?|년도?|\.)?\s*(?:\([^()\d]*\d?[^()\d]*\)\s*)?(?:[가-힣]{2,9}\s*)?(?:신입생|입학)|입학\s*(?:생|년도|연도)?\s*[(:：]?\s*(20\d\d)", text)]
    if found:
        end, year = max(found)
        pair = re.search(r"(20\d\d)\s*(?:학년도?|년도?)?\s*[,·․‧ㆍ∙~∼및\s]+\s*" + year + r"[^\d]{0,8}$", text[:end])  # "2026·2025학년도 입학생"
        return max(year, pair[1]) if pair and abs(int(pair[1]) - int(year)) <= 1 else year
    if re.search(r"전\s*학년|전교생|학년도\s*재학생|전체\s*학년|[3삼]\s*개\s*학년|1\s*(?:학년)?\s*[,·․‧ㆍ∙~∼-]\s*(?:2\s*(?:학년)?\s*[,·․‧ㆍ∙]\s*)?3\s*학년", text[-120:]):
        return "전"
    grades = {m[1] for m in re.finditer(r"([123])\s*학년(?!\s*[12]\s*학기|도)", text)}
    grades |= {"1"} if re.search(r"1\s*[,·․‧ㆍ∙~]\s*2\s*학년", text) else set()
    this = re.findall(r"(20\d\d)\s*학년도", text) or ["2026"]
    if grades and grades <= {"1", "2"} and "1" in grades or not grades and re.search(r"신입생", text):
        return this[-1]
    return str(int(this[-1]) - int(grades.pop()) + 1) if len(grades) == 1 else "" if grades else None


def items_of(path, known):
    """문서 → [("글", 글) 또는 ("표", {"rows", "cells"})]"""
    head = path.open("rb").read(4)
    if head[:2] == b"PK":
        with zipfile.ZipFile(path) as z:
            inside = z.namelist()
            packed = [n for n in inside if re.search(r"\.(pdf|hwpx?|xlsx)$", n, re.I)] if not any("section0" in n for n in inside) else []
            if packed:  # 문서를 압축해서 올린 학교
                out = []
                with tempfile.TemporaryDirectory() as folder:
                    for i, name in enumerate(packed):
                        file = Path(folder) / f"{i}{Path(name).suffix.lower()}"
                        file.write_bytes(z.read(name))
                        out += items_of(file, known)
                return out
            return xlsx(path) if "xl/workbook.xml" in inside else hwpx(path)
    return hwp5(path) if head == b"\xd0\xcf\x11\xe0" else pdf(path, known) if head == b"%PDF" else []


def plans_of(items, known):
    """글과 표의 차례 → 편제표 [{"year", "title", "body", "sums"}]"""
    cells = [c for kind, t in items if kind == "표" for c in t["cells"]]
    ways = [find_plans(items, known, mode) for mode in (0, *((1, 2) if any(c[6] or c[7] for c in cells) else ()), *((3, 4) if any(c[8] for c in cells) else ()))]
    good = lambda x: (len(x[1]), -len(x[2]))
    return [max(same, key=lambda p: good(doc_terms(p))) for same in zip(*ways)]  # 학교가 적은 합계와 가장 많이 맞고 남는 과목이 적은 방식


def stitch(above, below):
    """쪽이 바뀌며 둘로 나뉜 묶음: 어느 학기에도 글이 없는 줄들을 맞닿은 쪽의 묶음에 잇습니다"""
    blank = lambda r: not any(re.search(r"\d|택", v) for v in r["value"].values())
    for near, far in ((above[::-1], below), (below, above[::-1])):
        lone = []
        for r in near:
            if not blank(r):
                break
            lone.append(r)
        edge = next((r for r in far if not blank(r)), None) if lone and len(lone) < len(near) else None
        if edge is not None and far[0] is edge:
            for s in (s for s in SEMS if TAKE.search(edge["value"][s]) or len(re.findall(r"\d", edge["value"][s])) > 1):
                for r in lone:
                    r["term"], r["value"] = dict(r["term"], **{s: edge["term"][s]}), dict(r["value"], **{s: edge["value"][s]})


def find_plans(items, known, mode):
    """쪽이 나뉘어 이어지는 표는 한 표로 잇습니다"""
    out, said, last, page = [], "", None, 0
    for n, (kind, x) in enumerate(items):
        if kind == "글":
            said += "\n" + x
            continue
        part = rows_of(x, known, last, mode)
        if not part or len(part["body"]) < 3:
            said += "\n" + " ".join(c[4] for c in x["cells"]) if len(x["cells"]) <= 8 else "\n"
            if len(x["cells"]) > 8:
                last = None
            continue
        for r in part["body"]:  # 여러 표를 이어도 칸 번호가 겹치지 않게
            r["home"], r["term"], r["side"] = (n, r["home"]), {k: (n, i) for k, i in r["term"].items()}, [((n, i), t) for i, t in r["side"]]
        inside = " ".join(c[4] for c in x["cells"] if c[0] < 2 and c[3] > 3)
        year = year_of(inside) if re.search(r"20\d\d\D{0,9}(?:입학|신입)", inside) else year_of(said[-600:]) or year_of(inside)  # 표 첫 줄에 적은 제목이 가장 가깝습니다
        begins = lambda body: any(plain(m) in ("공통국어I", "공통국어") for r in body for m in r["names"])
        near = x.get("page", 0) - page < 2  # PDF는 바로 다음 쪽까지만 잇습니다
        page = x.get("page", 0)
        names = lambda body: [m for r in body for m in r["names"]]
        if out and not year and len(part["body"]) > 20 and len(set(names(part["body"])) & set(names(out[-1]["body"][-len(part["body"]):]))) > 0.9 * len(set(names(part["body"]))) and [r["value"] for r in part["body"]][:20] == [r["value"] for r in out[-1]["body"][-len(part["body"]):]][:20]:
            continue  # 같은 표가 한 번 더 나온 문서
        if out and last and near and not year and len(re.sub(r"\s", "", said)) < 60 and not begins(part["body"]):
            stitch(out[-1]["body"], part["body"])
            out[-1]["body"] += part["body"]
            out[-1]["sums"] += part["sums"]
        else:
            again = bool(out and not year and len(re.sub(r"\s", "", said)) < 200)  # 제목 없이 이어진 다른 과정의 표
            out.append(dict(year=year or (out[-1]["year"] if again else ""), again=again, title=re.sub(r"\s+", " ", (said[-160:] + " " + inside))[-200:].strip(), body=part["body"], sums=part["sums"]))
        said, last = "", part
    return out


# ---------- 줄을 학기별 그룹으로 ----------
picky = lambda t: len(TAKE.findall(t)) == 1 and len(re.sub(r"\s", "", t)) <= 24 and not re.search(r"필수|이상|최대|최소", t)  # 고르는 수를 적은 옆 칸. 긴 설명은 뺍니다


def solve(rows, sem, way=""):
    """한 학기에 이어진 줄들 → ("지정" | "교대" | "그룹" | "까닭", 내용). 까닭은 plan_why.why 의 (종류, 자세한 것).
    way: 같은 표기를 다르게 읽는 방법. year 두 학기 합쳐 적은 고르는 수, each "4(택2)"의 4가 과목마다의 학점, unit 운영 학점을 먼저 믿음"""
    names, texts, homes = [], {}, {r["home"] for r in rows}
    for r in rows:
        texts[r["term"][sem]] = r["value"][sem]
        names += [n for n in r["names"] if n not in names]
    say = list(texts.values())
    short = lambda t: re.sub(r"\s+", " ", t).strip()[:24]
    vague = next((t for t in say if VAGUE.search(t)), None)
    if vague is not None:
        return "까닭", ("many", short(vague))
    take = {int(m) for t in say for m in TAKE.findall(t)} or {r["mark"][1] for r in rows if r["mark"]}
    if not take:
        picks = {i: t for r in rows for i, t in r["side"] if picky(t)}
        vague = next((t for t in picks.values() if VAGUE.search(t) or len(set(TAKE.findall(t))) > 1), None)
        if vague is not None:
            return "까닭", ("many", short(vague))
        take = {int(m) for t in picks.values() for m in TAKE.findall(t)}
    if len(take) > 1:
        return "까닭", ("mixed", ", ".join(f"택{n}" for n in sorted(take)))
    clean = [re.sub(r"(?<!\d)([1-5])\1{2,}(?!\d)", lambda m: " ".join(m[0]), re.sub(r"택\s*[(（]?\s*\d+\s*[)）]?", " ", t)) for t in say]  # "4444"는 4가 네 번
    if not take and len(names) == 2 and any(CROSS.search(t) for t in [*say, *(t for r in rows for _, t in r["side"])]):  # 두 과목을 반마다 학기를 바꿔 듣는 칸
        nums = {float(n) for t in say for n in re.findall(r"\d+(?:\.\d+)?", CROSS.sub("", t))}
        if len(nums) == 1:
            return "지정", (f"{names[0]}↔{names[1]}", nums.pop())
    pair = [m for t in say for m in [FULL.fullmatch(t) or SPARE.fullmatch(t)]]
    if not take and len(names) < 3 and len(pair) == 2 and all(pair) and pair[0][1] == pair[1][1] and sum(bool(FULL.fullmatch(t)) for t in say) == 1:  # "2"와 "(2)": 반마다 학기를 바꿔 듣는 두 과목
        return "지정", ("↔".join(names), float(pair[0][1]))
    both = re.fullmatch(r"\s*(\d|\(0\))\s*/\s*(\d|\(0\))\s*", say[0]) if not take and len(names) == 2 and len(say) == 1 else None
    if both and [both[1], both[2]].count("(0)") == 1:  # "음악, 미술" 옆의 "2 / (0)": 이 학기에는 음악
        k = 0 if both[2] == "(0)" else 1
        return "지정", (names[k], float(both[k + 1]))
    nums = [float(n) for t in clean for n in re.findall(r"\d+(?:\.\d+)?", t)]
    units = {r["unit"] for r in rows if r["unit"]}
    if not take:
        if len(names) == 1 and len(say) == 1:
            word = CROSS.sub("", say[0]).strip()
            full, spare = FULL.fullmatch(word), SPARE.fullmatch(word)
            if full and word != say[0].strip():
                return "교차", (names[0], float(full[1]))
            return ("지정", (names[0], float(full[1]))) if full else ("교대", (names[0], float(spare[1]))) if spare else ("까닭", ("text", short(say[0])))
        same = len(set(nums)) == 1
        if same and len(nums) > 1 and len(nums) < len(names) and (len(homes) == 1 or len(say) == 1):  # 과목 여럿이 적힌 칸 옆에 3이 세 번, 또는 "3 3 3"
            return "그룹", (len(nums), [(n, nums[0]) for n in names])
        if same and len(nums) == 1 and len(units) == 1:
            n = nums[0] / min(units)
            if n in range(1, len(names)):
                return "그룹", (int(n), [(x, min(units)) for x in names])
        return "까닭", ("only", f"{nums[0]:g}") if len(nums) == 1 and nums[0] > 5 else ("none", "") if nums and same else ("text", short(" ".join(say)))
    n = take.pop()
    unit = min(units) if len(units) == 1 else None
    if unit and unit > 5:  # 운영 학점 칸에 묶음 전체의 학점을 적은 표
        unit = unit / n if unit / n in (2, 3, 4, 5) else None
    if way == "year" and unit and len(set(nums)) == 1 and n * unit == 2 * nums[0] and nums[0] % unit == 0:  # 고르는 수를 두 학기 합쳐 적은 표
        n = int(nums[0] / unit)
    if len(nums) == n > 1 and len(set(nums)) == 1:  # "4 4 4 4"와 택4
        each = {x: nums[0] for x in names}
    elif way == "unit" and unit:
        each = {x: unit for x in names}
    elif len(nums) == 2 and min(nums) * n == max(nums):  # "택2 (4) 8", "6 (3학점, 택2)": 과목마다의 학점과 모두 더한 학점
        each = {x: min(nums) for x in names}
    elif unit and (not nums or n * unit in nums or unit in nums or sum(nums) == n * unit):
        each = {x: unit for x in names}
    elif len(set(nums)) == 1 and nums[0] / n in units:  # 몇 과목만 운영 학점을 다르게 적은 표
        each = {x: nums[0] / n for x in names}
    elif len(units) == 2 and len(set(nums)) == 1:  # 3학점과 4학점 과목이 섞인 그룹
        low, high = sorted(units)
        many = (nums[0] - n * low) / (high - low)
        if many != int(many) or not 0 < many < n:
            return "까닭", ("credit", f"택{n} · {nums[0]:g}학점")
        kind = {x: r["unit"] for r in rows for x in r["names"]}
        return "나눔", [(n - int(many), [(x, low) for x in names if kind[x] == low]), (int(many), [(x, high) for x in names if kind[x] == high])]
    elif len(units) > 2 and len(set(nums)) == 1 and n * min(units) <= nums[0] <= n * max(units):
        each = {x: nums[0] / n for x in names}
    elif nums and len(set(nums)) <= 2:
        big = max(nums)
        whole = big > 5 or (big / n == 1 and n > 1 if way == "each" else big / n in (2, 3, 4, 5))  # 모두 더한 학점인지
        each = {x: big / n if whole else big for x in names}
    else:
        return "까닭", ("credit", f"택{n}" + (f" · {'/'.join(f'{x:g}' for x in dict.fromkeys(nums))}학점" if nums else ""))
    if n > len(names):
        return "까닭", ("over", n)
    return "그룹", (n, [(x, each[x]) for x in names])


def doc_terms(plan):
    """학교가 적은 합계와 가장 많이 맞는 방법으로 읽습니다. 세 학기 넘게 맞는 표에서 어긋난 학기는, 다르게 적은 묶음이 있는지 다른 방법으로 다시 읽어
    합계와 꼭 같을 때만 그것을 씁니다"""
    ways = {way: read_terms(plan, way) for way in ("", "year")}
    first = max(ways, key=lambda w: len(ways[w][1]))
    out, best, left = ways[first]
    if 2 < len(best) < 6:
        for way in ("", "year", "each", "unit", "turn", "all", "twin"):
            for s in SEMS:
                told = out[s][5]
                if s not in best and told and 22 <= told[0] <= 34:
                    other = ways.setdefault(way, None) or ways.update({way: read_terms(plan, way)}) or ways[way]
                    t = other[0][s]
                    if not t[3] and t[4] == told[0]:
                        out[s], best = (*t[:5], told, t[6]), best | {s}
    return out, best, left


def read_terms(plan, way):
    """편제표 하나 → grid_terms 와 같은 모양 {학기: (지정, 교대, 그룹, 까닭, 읽은 학점, 학교가 적은 학점, 고르는 수를 모르는 묶음)}, 합계가 맞는 학기, 어느 학기에도 들지 못한 과목.
    way: solve 의 방법과, turn "(3) 택(1)"은 다른 반의 차례, all 희망자 과목도 모두 넣기, twin 맞닿은 똑같은 "택4 12"는 한 묶음"""
    body, stem = [], lambda n: re.sub(r"[\dⅠⅡⅢⅣI\s]+$", "", n)
    chain = lambda names: len({stem(n) for n in names}) == 1 and "".join(n[-1] for n in names) in ("12", "1234", "ⅠⅡ", "ⅠⅡⅢⅣ")
    first = next((k for k, r in enumerate(plan["body"]) if any(TAKE.search(v) for v in r["value"].values()) or any(picky(t) for _, t in r["side"])), 0)  # 여기부터 선택 과목
    for k, r in enumerate(plan["body"]):
        on = [s for s in SEMS if FULL.fullmatch(r["value"][s])]
        if len(r["names"]) > 1 and len(on) == len(r["names"]) and (chain(r["names"]) or (len({stem(n) for n in r["names"]}) == 1 or "지정" in r["label"] or k < first) and not any(TAKE.search(t) for _, t in r["side"])):
            # "공통국어1 / 공통국어2"와 두 학기의 4, 4: 앞 과목부터 차례로
            body += [dict(r, names=[n], home=(r["home"], n), value={s: v if s == t else "" for s, v in r["value"].items()}) for n, t in zip(r["names"], on)]
        else:
            body.append(r)
    for step in (1, -1):  # 한 줄에는 "교차↔"만, 맞닿은 줄에 두 학기의 학점을 적은 한 쌍
        for i, r in enumerate(body):
            on, j = [s for s in SEMS if CROSS.search(r["value"][s]) and not re.search(r"\d|택", r["value"][s])], i + step
            if len(on) == 2 and len(r["names"]) == 1 and 0 <= j < len(body) and len(body[j]["names"]) == 1 and "↔" not in body[j]["names"][0] and all(FULL.fullmatch(body[j]["value"][s]) for s in on):
                body[j] = dict(body[j], names=["↔".join([r["names"][0], body[j]["names"][0]][::step])])
                body[i] = dict(r, names=[], value={s: "" for s in SEMS})
    away = lambda r: way != "all" and bool(AWAY.search(" ".join([r["label"], *r["names"], *(t for _, t in r["side"])])))
    out, used = {}, set()
    for sem in SEMS:
        on = [r for r in body if re.search(r"\d|택", r["value"][sem])]
        root = list(range(len(on)))
        find = lambda i: i if root[i] == i else find(root[i])
        seen = {}
        for i, r in enumerate(on):
            for k in [("칸", r["term"][sem]), ("과목", r["home"]), *(("택", j) for j, t in r["side"] if picky(t)), *([r["mark"]] if r["mark"] else [])]:
                if k in seen:
                    root[find(i)] = find(seen[k])
                seen.setdefault(k, i)
        where = {id(r): k for k, r in enumerate(body)}
        only = lambda t: TAKE.search(t) and not re.search(r"\d", TAKE.sub("", t))
        bare = lambda i: re.search(r"\d", on[i]["value"][sem]) and not TAKE.search(on[i]["value"][sem]) and find(i) not in taken
        taken = set()
        for step in (1, -1):  # "택3"과 "3 3 3"이 위아래 칸에 나뉘어 적힌 묶음. 아래 칸을 먼저 봅니다
            for i, r in enumerate(on):
                j = i + step
                if only(r["value"][sem]) and find(i) not in taken and 0 <= j < len(on) and where[id(on[j])] == where[id(r)] + step and bare(j):
                    root[find(j)] = find(i)
                    taken.add(find(i))
        if way == "twin":
            for i in range(len(on) - 1):
                if TAKE.search(on[i]["value"][sem]) and on[i]["value"][sem] == on[i + 1]["value"][sem] and where[id(on[i + 1])] == where[id(on[i])] + 1:
                    root[find(i + 1)] = find(i)
        group = {}
        for i, r in enumerate(on):
            group.setdefault(find(i), []).append(r)
        fix, spare, groups, extra, cross, bad, lost = [], [], [], [], [], None, []
        for rows in group.values():
            real = [r for r in rows if not away(r)]
            if way == "turn" and len(rows) > 1 and all(TAKE.search(r["value"][sem]) and re.search(r"[(（]\s*\d+\s*[)）]", TAKE.sub("", r["value"][sem]) if "(" not in TAKE.search(r["value"][sem])[0] else r["value"][sem]) and len(re.findall(r"\d+", r["value"][sem])) == 2 for r in rows):
                continue
            kind, what = solve(real or rows, sem, way)
            if real and (kind == "그룹" and what[0] == len(what[1]) or kind == "까닭" and what[0] == "over") and any(TAKE.search(t) for r in real for t in [r["value"][sem], *(t for _, t in r["side"])]):
                # "택3"인데 과목이 셋뿐이면 칸이 끊긴 것입니다. 바로 아래에 어느 학기에도 글이 없는 줄이 이어지면 한 묶음입니다
                k, tail = where[id(real[-1])] + 1, []
                while k < len(body) and not any(re.search(r"\d|택", v) for v in body[k]["value"].values()) and not away(body[k]):
                    tail.append(dict(body[k], value=dict(body[k]["value"], **{sem: real[-1]["value"][sem]}), side=real[-1]["side"], unit=body[k]["unit"] or real[-1]["unit"]))
                    k += 1
                if tail:
                    kind, what = solve(real + tail, sem, way)
            if all(SPARE.fullmatch(r["value"][sem]) for r in rows) and len({n for r in rows for n in r["names"]}) > 1:  # "(3)"만 적힌 묶음은 다른 반의 차례
                continue
            if kind == "교차":
                cross.append(what)
            elif kind == "지정":
                (fix if real else extra).append(what)
            elif kind == "교대":
                spare.append(what)
            elif kind == "까닭":
                if real:
                    names = list(dict.fromkeys(n for r in real for n in r["names"]))
                    bad = bad or (what[0], names, what[1])
                    lost.append((0, [(n, None) for n in names]))
            elif real:
                for n, g in [what] if kind == "그룹" else what:
                    if n == len(g):
                        fix += g
                    else:
                        groups.append((n, g))
        if len(cross) % 2:  # 짝을 찾지 못한 "(학기 교차)"는 적힌 대로 듣는 과목으로 봅니다. 맞는지는 학점 합계로 확인합니다
            fix, cross = fix + cross, []
        fix += [(f"{a[0]}↔{b[0]}", a[1]) for a, b in zip(cross[::2], cross[1::2])]
        read = sum(c for _, c in fix) + sum(n * g[0][1] for n, g in groups)
        out[sem] = [fix, spare, groups, bad, read, sum(c for _, c in extra), extra, lost]
        used |= {y for x, _ in fix for y in x.split("↔")} | {x for x, _ in [*fix, *spare, *extra, *(y for _, g in groups for y in g)]}
    for a, b in zip(SEMS[::2], SEMS[1::2]):  # 두 학기 모두 "[3]"만 적힌 과목 둘은 반마다 학기를 바꿔 듣는 한 쌍입니다
        lone = [x for x in out[a][1] if x in out[b][1] and not any(x[0] == n for s in (a, b) for n, _ in out[s][0])]
        for one, two in zip(lone[::2], lone[1::2]) if len(lone) % 2 == 0 else ():
            if one[1] == two[1]:
                for s in (a, b):
                    out[s][0].append((f"{one[0]}↔{two[0]}", one[1]))
                    out[s][1] = [x for x in out[s][1] if x not in (one, two)]
                    out[s][4] += one[1]
    # 학교가 적은 합계: 한 줄이 여러 학기를 맞혀야 그 줄을 합계로 믿습니다. 합계 줄이 없는 표는 3년 합계가 교육과정이 정한 174학점과 꼭 같을 때만 믿습니다
    club = next((v for label, v in plan["sums"] if re.search(r"창의적체험활동.*(소계|합계|계|학점)|^창의적체험활동$", label)), None)
    rows = [(label, v) for label, v in plan["sums"] if v is not club]
    tests = [v for _, v in rows]
    tests += [{s: v[s] - club[s] for s in v if s in club} for label, v in rows] if club else []
    tests += [{s: a[s] + b[s] for s in a if s in b} for i, (_, a) in enumerate(rows) for _, b in rows[i + 1:]]
    best, told = set(), {}
    for v in tests:
        hit = {s for s in SEMS if s in v and not out[s][3] and 22 <= v[s] <= 34 and v[s] in (out[s][4], out[s][4] + out[s][5])}
        if len(hit) > len(best):
            best, told = hit, v
    if len(best) < 3:
        if len(best | {s for s in SEMS if out[s][3]}) < 6:  # 나머지 학기가 모두 고르는 수를 알 수 없는 표면, 맞은 학기는 믿습니다
            best = set()
        if not best and not any(o[3] for o in out.values()) and all(22 <= o[4] <= 34 for o in out.values()) and sum(o[4] for o in out.values()) == 174 and not any(sum(22 <= x <= 34 for x in v.values()) > 4 for _, v in rows):
            best, told = set(SEMS), {s: out[s][4] for s in SEMS}
    if not told:  # 맞는 학기가 없으면 까닭을 말할 때만 씁니다: 이름이 합계이고 여섯 학기가 모두 있을 만한 수인 줄
        told = next((v for label, v in rows if len(v) == 6 and all(22 <= x <= 34 for x in v.values()) and re.search(r"소계|교과|이수학점|합계", label) and not re.search(r"총|과목수|체험", label)), {})
    for s in SEMS:
        fix, spare, groups, bad, read, more, extra, lost = out[s]
        if s in best and told[s] != read:
            fix, read = [*fix, *extra], read + more
        out[s] = (fix, spare, groups, bad, read, [told[s]] if s in told else [], lost)
    bare = lambda r: not any(re.search(r"\d|택", v) for v in r["value"].values())
    left = [n for r in body if not away(r) and (len(best) == 6 or bare(r)) for n in r["names"] if n not in used]
    return out, best, left
