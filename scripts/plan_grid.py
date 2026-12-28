#!/usr/bin/env python3
"""과목이 한 줄씩 적힌 교육과정 편성표 PDF(서울·대구·광주·경남)를 칸으로 나눠 읽습니다. scripts/read_plans.py 가 씁니다.

표마다 줄은 과목, 칸은 구분 | 교과 | 유형 | 과목 | 기본 학점 | 운영 학점 | 1-1 … 3-2 | 비고 순서입니다. 선택 그룹은 학기 칸이 여러 줄에 걸쳐
합쳐져 있거나 색칠되어 있고, 그 안에 "12 (택3)"처럼 적혀 있습니다. 글자가 아니라 선의 자리로 칸을 나눕니다."""
import logging, re
from collections import Counter


FULL = re.compile(r"\s*(\d+(?:\.\d+)?)\s*")


blank = lambda hue: hue is None or min(hue) >= 0.97  # 흰색
tint = lambda hue: None if blank(hue) else hue


def near(values, gap):
    """가까운 값을 하나로 묶습니다"""
    out = []
    for v in sorted(values):
        if out and v - out[-1][-1] <= gap:
            out[-1].append(v)
        else:
            out.append([v])
    return [sum(g) / len(g) for g in out]


def runs(marks, least):
    """촘촘히 이어진 점들의 처음과 끝. least개보다 적게 이어진 것은 뺍니다"""
    out = []
    for a, b in sorted(marks):
        if out and a - out[-1][1] <= 2.5:
            out[-1][1:] = [max(out[-1][1], b), out[-1][2] + 1]
        else:
            out.append([a, b, 1])
    return [(a, b) for a, b, n in out if n >= least]


def thin(page):
    """가로선 [(높이, 왼쪽, 오른쪽)]과 세로선 [(자리, 위, 아래)]. 엑셀에서 만든 PDF는 선을 가는 네모로 그립니다"""
    flat, tall, dots = [], [], []
    size = lambda r: (r["x1"] - r["x0"], r["bottom"] - r["top"])
    big = [(k, r) for k, r in enumerate(page.rects) if min(size(r)) > 4 and r["fill"]]
    for k, r in enumerate([*page.rects, *page.lines]):
        w, h = size(r)
        c = r.get("non_stroking_color")
        c = c if isinstance(c, (list, tuple)) else [c]
        if k < len(page.rects) and len(c) in (1, 3) and all(isinstance(v, (int, float)) and v >= 0.97 for v in c):  # 흰 선은 보이지 않습니다
            continue
        if h <= 2.4 and w > 2 or max(w, h) <= 2:  # 점선은 아주 짧은 선이 이어진 것
            y, parts = (r["top"] + r["bottom"]) / 2, [(r["x0"], r["x1"])]
            for n, c in big:  # 나중에 그린 네모에 가려져 보이지 않는 선은 뺍니다
                if k < n and c["top"] + 1.5 < y < c["bottom"] - 1.5 and c["x0"] < r["x1"] and c["x1"] > r["x0"]:
                    parts = [(p, q) for a, b in parts for p, q in ((a, min(b, c["x0"])), (max(a, c["x1"]), b)) if q - p > 0.3]
            parts = parts if w > 0.3 else [(r["x0"], r["x1"])]
            flat += [(y, *p) for p in parts] if w > 2 else []
            dots += [(p, q, r["top"], r["bottom"]) for p, q in parts] if w <= 2 else []
        elif w <= 2.4 and h > 2:
            tall.append(((r["x0"] + r["x1"]) / 2, r["top"], r["bottom"]))
    rows, cols = {}, {}
    for p, q, top, bottom in dots:
        rows.setdefault(round(top + bottom, 1), []).append((p, q))
        cols.setdefault(round(p + q, 1), []).append((top, bottom))
    flat += [(y / 2, *run) for y, marks in rows.items() for run in runs(marks, 1)]
    tall += [(x / 2, *run) for x, marks in cols.items() for run in runs(marks, 6)]
    return flat, tall


def cuts(flat, a, b):
    """a~b 칸을 가로지르는 선의 높이"""
    out = []
    for y in near([y for y, p, q in flat if min(q, b) - max(p, a) > 1], 1.6):
        reach = total = 0
        for p, q in sorted((max(p, a), min(q, b)) for z, p, q in flat if abs(z - y) <= 1.8 and min(q, b) > max(p, a)):
            total, reach = total + max(0, q - (reach if p - reach <= 2.5 else max(p, reach))), max(reach, q)
        if total >= 0.8 * (b - a):
            out.append(y)
    return out


def text(words, x0, x1, y0, y1, gap=" "):
    lines = []
    for w in sorted((w for w in words if x0 <= (w["x0"] + w["x1"]) / 2 <= x1 and y0 <= (w["top"] + w["bottom"]) / 2 <= y1), key=lambda w: w["top"] + w["bottom"]):
        y = (w["top"] + w["bottom"]) / 2
        if lines and abs(y - lines[-1][0]) <= 3:
            lines[-1][1].append(w)
        else:
            lines.append([y, [w]])
    return gap.join(" ".join(w["text"] for w in sorted(line, key=lambda w: w["x0"])) for _, line in lines)


def painted(page):
    """색칠된 네모 [(왼쪽, 오른쪽, 위, 아래, 색)]"""
    out = []
    for r in page.rects:
        c = r.get("non_stroking_color")
        c = c if isinstance(c, (list, tuple)) else [c]
        if r["fill"] and r["bottom"] - r["top"] > 3 and r["x1"] - r["x0"] > 3 and all(isinstance(v, (int, float)) for v in c):  # 무늬로 칠한 네모는 뺍니다
            out.append((r["x0"], r["x1"], r["top"], r["bottom"], tuple(round(float(v), 2) for v in c)))
    return out


def read_grid(path):
    """{"title", "head": 칸마다 머리글, "at": 과목 칸 번호, "terms": [(학기, 과정 이름, 칸 번호)], "rows": [줄]}
    줄은 dict(left: 과목 왼쪽 칸들의 글, name, unit: 운영 학점, note: 오른쪽 칸들의 글, cells: 학기 칸마다 [합쳐진 칸 번호, 글, 색])"""
    import pdfplumber
    logging.getLogger("pdfminer").setLevel(logging.ERROR)
    out, cols, serial = dict(title="", head=[], at=0, terms=[], rows=[], said=[]), None, 0
    joined, said, hang = {}, {}, None  # 쪽이 넘어가며 이어지는 칸: {뒤 번호: 앞 번호}, {번호: 글}, 앞 쪽 마지막 줄의 칸 번호와 아래 선이 없는지
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            words, (flat, tall), paint = page.extract_words(x_tolerance=1.5, y_tolerance=2), thin(page), painted(page)
            if cols is None:
                first = next((w for w in words if re.match(r"공통국어", w["text"])), None)
                if not first:
                    out["title"] += "".join(w["text"] for w in words)[:300]
                    continue
                y = (first["top"] + first["bottom"]) / 2
                cols = near([x for x, p, q in tall if p - 1 <= y <= q + 1], 2.5)
                at = max((i for i, x in enumerate(cols) if x < (first["x0"] + first["x1"]) / 2), default=0)
                spans = list(zip(cols, cols[1:]))
                roof = min((w["top"] for w in words if re.match(r"구\s*분|과목|교과", w["text"]) and w["top"] < first["top"]), default=first["top"] - 40)
                grades = [w for w in words if re.match(r"[123]\s*학년", w["text"]) and first["top"] - 60 < w["top"] < first["top"]]
                sems = {}
                for i, (a, b) in enumerate(spans):
                    if i > at + 2:
                        m = re.search(r"([12])학기", text(words, a, b, first["top"] - 60, first["top"] - 1).replace(" ", ""))
                        if m:
                            sems[i] = m[1]
                order = list(sems)
                each = len(order) // 6 if len(order) % 6 == 0 else 0  # 1학기·2학기 두 칸이 한 과정입니다. 학년마다 과정 수는 같습니다
                for k, i in enumerate(order):
                    if not each:
                        break
                    grade, course = k // (2 * each) + 1, (k % (2 * each)) // 2
                    a, b = spans[order[k - k % 2]][0], spans[order[k - k % 2 + 1]][1]
                    line = [w for w in words if a <= (w["x0"] + w["x1"]) / 2 <= b and roof - 30 < w["top"] < first["top"] - 2 and not re.search(r"학년|학기", w["text"])]
                    out["terms"].append((f"{grade}-{sems[i]}", "".join(w["text"] for w in sorted(line, key=lambda w: (round(w["top"]), w["x0"]))), i))
                if not each and len(order) % 2 == 0:  # 2·3학년에만 중점 과정 칸이 더 있는 표: 두 칸마다 머리글에서 학년과 과정을 찾습니다
                    for k, i in enumerate(order):
                        a, b = spans[order[k - k % 2]][0], spans[order[k - k % 2 + 1]][1]
                        said_ = text(words, a, b, roof - 4, first["top"] - 1).replace(" ", "")
                        if re.search(r"[123]학년", said_):
                            out["terms"].append((f"{re.search(r'([123])학년', said_)[1]}-{sems[i]}", re.sub(r"[123]학년|[12]학기", "", said_), i))
                head = first["top"] - 3
                out["head"], out["at"] = [text(words, a, b, roof - 3, first["top"] - 1).replace(" ", "") for a, b in spans], at
                out["title"] += "".join(w["text"] for w in words if w["top"] < roof)[:300]
            at, spans = out["at"], list(zip(cols, cols[1:]))
            if at + 3 > len(spans):
                break
            under = (page.extract_text() or "").split("유의사항", 1)[1:]  # 표 아래 적은 글
            out["said"] += [t for t in under if len(t) > 20]
            last_ = max((t[2] for t in out["terms"]), default=at + 2)
            for a, b in spans[last_ + 1:]:  # 비고 칸의 글. 좁은 칸에서 끊긴 자리를 알 수 있게 줄을 남겨 둡니다
                c = [0, *cuts(flat, a + 1, b - 1), page.height]
                out["said"] += [t for t in (text(words, a, b, p, q, "\n") for p, q in zip(c, c[1:])) if len(re.findall(r"[가-힣]", t)) > 8 and t not in out["said"]]
            lines = near([y for a, b in spans[at:at + 3] for y in cuts(flat, a + 1, b - 1)], 1.6)
            if not lines:
                continue
            seats = [w for w in words if spans[at + 2][0] <= (w["x0"] + w["x1"]) / 2 <= spans[at + 2][1] and FULL.fullmatch(w["text"])]
            above, below = [w["top"] - 2 for w in seats if w["bottom"] < lines[0] + 1], [w["bottom"] + 2 for w in seats if w["top"] > lines[-1] - 1]
            lines = [*sorted(near(above, 3)), *lines, *sorted(near(below, 3))]  # 쪽이 바뀌는 자리에는 줄의 윗선이나 아랫선이 없는 표가 있습니다
            parts, open_ = {}, {}  # 칸마다 합쳐진 조각 [(위, 아래, 번호)], 쪽 끝에서 아래 선이 없는 칸
            for i, (a, b) in enumerate(spans):
                c, parts[i] = cuts(flat, a + 1, b - 1), []
                open_[i] = not c or c[-1] < lines[-1] - 3
                ends = [*([] if c and c[0] <= lines[0] + 3 else [lines[0]]), *c, *([lines[-1]] if open_[i] else [])]
                for p, q in zip(ends, ends[1:]):
                    if q - p > 3:
                        serial += 1
                        parts[i].append((p, q, serial))
                        said[serial] = text(words, a, b, p, q)
            for p, q in zip(lines, lines[1:]):
                if q - p <= 3:
                    continue
                mid = (p + q) / 2
                piece = {i: next((x for x in parts[i] if x[0] <= mid <= x[1]), None) for i in range(len(spans))}
                whole = text(words, cols[0] - 2, spans[at + 2][1], p, q)
                hue = lambda i: next((c for x0, x1, y0, y1, c in reversed(paint) if x0 <= sum(spans[i]) / 2 <= x1 and y0 <= mid <= y1), None)
                # 과목 칸에 줄이 없는 표가 있어 그 줄 높이의 글만 읽습니다. 두 줄에 걸쳐 가운데 적힌 이름은 합쳐진 칸에서 가져옵니다
                name = text(words, *spans[at], p, q) or (said[piece[at][2]] if piece[at] else "")
                body = bool(name) and bool(re.search(r"\d", text(words, *spans[at + 2], p, q)))
                if body and hang:  # 이 쪽의 첫 과목 줄: 앞 쪽 마지막 줄과 이어진 칸을 하나로 봅니다
                    roofs = {i: any(abs(y - p) <= 3 for y in cuts(flat, spans[i][0] + 1, spans[i][1] - 1)) for i in piece}
                    for i, x in piece.items():  # 앞 쪽에서 아래 선이 없었거나, 이 줄에 윗선이 있는데 그 칸에만 없을 때. 색이 달라졌으면 다른 칸입니다
                        if x and hang[0].get(i) and (hang[1][i] or roofs[at] and not roofs[i]) and x[2] != hang[0][i] and tint(hue(i)) == hang[2][i]:
                            joined[x[2]] = hang[0][i]
                    hang = None
                out["rows"].append(dict(keys=[piece[i][2] if piece[i] else 0 for i in range(at)], name=name, whole=whole, base=text(words, *spans[at + 1], p, q), unit=text(words, *spans[at + 2], p, q),
                                        note=[piece[i][2] if piece[i] else 0 for i in range(at + 3, len(spans)) if i not in {t[2] for t in out["terms"]}],
                                        cells=[[piece[i][2], "", hue(i)] if piece[i] else [0, "", None] for _, _, i in out["terms"]], page=page.page_number))
                last, shade = piece, {i: tint(hue(i)) for i in piece}
            out["lost"] = [*out.get("lost", []), *(w["text"] for w in words if spans[at][0] <= (w["x0"] + w["x1"]) / 2 <= spans[at][1] and re.search(r"[가-힣]{2}", w["text"])
                                                   and w["top"] > (head if page.page_number == 1 else 0) and not lines[0] <= (w["top"] + w["bottom"]) / 2 <= lines[-1])]  # 어느 줄에도 들지 못한 글
            hang = ({i: x[2] for i, x in last.items() if x}, open_, shade)

    def root(n):
        while n in joined:
            n = joined[n]
        return n
    whole = {}
    for n in sorted(said):
        whole[root(n)] = f"{whole.get(root(n), '')} {said[n]}".strip()
    for r in out["rows"]:
        r["keys"] = [root(n) for n in r["keys"]]
        r["left"], r["note"] = [whole.get(n, "") for n in r["keys"]], [whole.get(root(n), "") for n in r["note"]]
        for c in r["cells"]:
            c[0] = root(c[0])
            c[1] = re.sub(r"[123]\s*학년|[12]\s*학기", "", whole.get(c[0], "")).strip()  # 쪽마다 되풀이된 머리글
    return path.stem, out


NUMBER = re.compile(r"\d+(?:\.\d+)?")
SPARE = re.compile(r"\s*[\[(（]\s*(\d+(?:\.\d+)?)\s*[)\]）]\s*")  # "[2]": 반마다 순서를 바꿔 듣는 과목의 다른 학기
TAKE = re.compile(r"택\s*(\d+)")
VAGUE = re.compile(r"택\s*\d+\s*(?:이상|이내|[~∼～,/또]|-\s*\d)|택\s*(?!\d)")
AWAY = re.compile(r"공유캠퍼스|온라인 ?학교|공동 ?교육|거점|방과후|증배|순증|소인수|희망")  # 다른 학교에서 듣거나 희망자만 더 듣는 과목
SUMS = re.compile(r"소계|합계|총계|총이수|체험활동|동아리활동|자율·?자치|이수학점|편성학점|과목수")


def grid_terms(table, course):
    """{학기: (지정 과목, 순서를 바꿔 듣는 과목, 그룹, 까닭, 읽은 학점, 학교가 적은 학점, 고르는 수를 모르는 묶음)}, 두 학점이 같은 학기, 어느 학기에도 들지 못한 과목.
    까닭은 plan_why.why 의 (종류, 과목, 자세한 것)입니다"""
    cols = {t[0]: k for k, t in enumerate(table["terms"]) if t[1] == course or len(table["terms"]) == 6}
    rows, sums, free = [], [], False
    credit = {}  # 운영 학점 칸이 선택군마다 하나로 합쳐진 표: 선택군에 적힌 학점
    for r in table["rows"]:
        if r["keys"] and FULL.fullmatch(r["unit"]) and not SUMS.search(re.sub(r"\s", "", r["whole"])):
            credit.setdefault(r["keys"][0], set()).add(r["unit"].strip())
    for r in table["rows"]:
        label = re.sub(r"\s", "", r["whole"])
        if SUMS.search(label):
            sums.append((label, r["cells"]))
            free = free or "지정" in label  # "학교 지정 과목 … 소계" 아래는 모두 선택 과목입니다
        elif re.search(r"[가-힣A-Za-z]", r["name"]) and any(re.search(r"\d", c[1]) for c in r["cells"]) and not r["unit"].strip() and not re.search(r"활동|자치|체험|학점", r["whole"]):
            alone = [c[1] for c in r["cells"] if FULL.fullmatch(c[1]) and sum(q["cells"][k][0] == c[0] for q in table["rows"] for k in range(len(q["cells"]))) == 1]
            known = credit.get(r["keys"][0], set()) if r["keys"] and "선택군" in r["left"][0].replace(" ", "") else set()
            rows.append(dict(r, free=free, unit=known.copy().pop() if len(known) == 1 else alone[0] if len(alone) == 1 else "0"))
        elif re.search(r"[가-힣A-Za-z]", r["name"]) and FULL.fullmatch(r["unit"]):
            rows.append(dict(r, free=free))
    bare = not any(TAKE.search(c[1]) for r in rows for c in r["cells"])  # "택"을 쓰지 않는 표 (경남)
    away = lambda r: bool(AWAY.search(" ".join([r["name"], *r["note"]])) or re.search(r"소인수|공동|공유|온라인", r["left"][0]) or re.match(r"\W*공동\W", r["name"]))
    units = list(dict.fromkeys(r["keys"][0] for r in rows if bare and r["keys"] and "선택군" in r["left"][0].replace(" ", "")))
    for b in units:  # 묶음은 "선택군A"라는 이름이 정합니다. 가로줄이 잘못 그어져 떨어져 나간 빈 줄은 같은 선택군의 칸에 넣습니다
        js = [r for r in rows if r["keys"][0] == b and not away(r)]
        lone = [r for r in js if not any(re.search(r"\d", c[1]) for c in r["cells"])]
        for k in cols.values() if lone else ():
            marked = {r["cells"][k][0]: r["cells"][k] for r in js if re.search(r"\d", r["cells"][k][1])}
            for seg, c in marked.items() if len(marked) == 1 else ():
                held = [r for r in js if r["cells"][k][0] == seg]
                for r in lone if len(held) > 1 else ():
                    if r["unit"] == held[0]["unit"]:
                        r["cells"] = [*r["cells"][:k], c, *r["cells"][k + 1:]]
    out, same = {}, set()
    for sem, k in cols.items():
        fix, spare, groups, extra, bad, done, lost = [], [], [], [], None, set(), []

        def unclear(kind, js, detail=""):
            nonlocal bad
            names = list(dict.fromkeys(rows[j]["name"] for j in sorted(js)))
            bad = bad or (kind, names, re.sub(r"\s+", " ", detail).strip()[:24])
            lost.append((0, [(n, None) for n in names]))
        cell = lambda j: rows[j]["cells"][k]
        block = lambda j: rows[j]["keys"][-2] if len(rows[j]["keys"]) > 1 else 0
        tinted = lambda j: not blank(cell(j)[2])
        for i, r in enumerate(rows):
            seg, said, hue = cell(i)
            if i in done or not TAKE.search(said) and not VAGUE.search(said):
                continue
            wide = {j for j in range(len(rows)) if cell(j)[0] == seg}
            if VAGUE.search(said) or len(TAKE.findall(said)) != 1:
                unclear("many", wide, said)
                done |= wide
                continue
            if tinted(i):  # 색칠된 칸: 같은 선택군에서 색칠된 줄. 색이 조금 다른 줄도 있어, 다른 묶음("택"이 적힌 칸)의 색만 뺍니다
                others = {cell(j)[2] for j in range(len(rows)) if block(j) == block(i) and TAKE.search(cell(j)[1]) and cell(j)[0] != seg} - {hue}
                wide |= {j for j in range(len(rows)) if tinted(j) and cell(j)[2] not in others and block(j) == block(i)}
            told = lambda js: {n for q in {cell(j)[1] for j in js} for n in re.findall(r"[\[(（]?\s*\d+(?:\.\d+)?\s*[)\]）]?", TAKE.sub("", q))}
            aside = set()
            if not told(wide):  # "택2"와 학점이 다른 칸에 적힌 표: 바로 아래(위) 칸이나 같은 묶음의 칸에 적힌 숫자를 찾습니다
                for js in ([max(wide) + 1], [min(wide) - 1], [j for j in range(len(rows)) if r["free"] and block(j) == block(i) and j not in wide]):
                    js = [j for j in js if 0 <= j < len(rows) and j not in done and (FULL.fullmatch(cell(j)[1]) or SPARE.fullmatch(cell(j)[1])) and rows[j]["free"] == r["free"]]
                    if js:
                        more = {j for j in range(len(rows)) if cell(j)[0] == cell(js[0])[0]}
                        if len(more) > 1 or not tinted(i):
                            wide |= more
                        done |= more
                        aside = told(more)
                        break
            done |= wide
            take, unit, every = int(TAKE.search(said)[1]), {float(rows[j]["unit"]) for j in wide}, told(wide) | aside
            swap, credit = any(re.match(r"[\[(（]", n) for n in every), {float(NUMBER.search(n)[0]) for n in every}
            names = lambda u: [(rows[j]["name"], u) for j in sorted(wide) if float(rows[j]["unit"]) == u]
            parts = []
            if len(unit) == 2 and len(credit) == 1:  # 3학점과 4학점 과목이 섞인 그룹: 고르는 수와 학점을 함께 만족하는 답이 하나뿐이라 둘로 나눕니다
                low, high = sorted(unit)
                many = (min(credit) - take * low) / (high - low)
                if many == int(many) and 0 < many < take:
                    parts = [(take - int(many), names(low)), (int(many), names(high))]
            elif len(unit) == 1 and (not credit or credit in ({take * u for u in unit}, unit)):  # 학점이 적혀 있지 않으면 학기 합계로 확인합니다
                parts = [(take, names(*unit))]
            if not parts and len(credit) == 1 and min(credit) / take in (1, 2, 3, 4, 5):  # 몇 과목의 운영 학점을 다르게 적은 표. 학점은 학기 합계로 확인합니다
                parts = [(take, [(rows[j]["name"], min(credit) / take) for j in sorted(wide)])]
            if not parts:
                unclear("credit", wide, f"택{take}" + (f" · {'/'.join(f'{x:g}' for x in sorted(credit))}학점" if credit else ""))
            elif not swap:
                groups += parts
        for b in units:
            # "선택군A"의 위쪽 네 줄에 3이 하나씩 적혀 있으면, 선택군의 3학점 과목 가운데 넷을 고른다는 뜻입니다
            js = [j for j in range(len(rows)) if rows[j]["keys"][0] == b and not away(rows[j])]
            ones = [j for j in js if FULL.fullmatch(cell(j)[1]) and sum(cell(x)[0] == cell(j)[0] for x in range(len(rows))) == 1]
            if ones and all(not re.search(r"\d", cell(j)[1]) for j in js if j not in ones):
                many = Counter(float(cell(j)[1]) for j in ones)
                if set(many) == {float(rows[j]["unit"]) for j in js}:
                    groups += [(n, [(rows[j]["name"], u) for j in js if float(rows[j]["unit"]) == u]) for u, n in sorted(many.items())]
                else:
                    unclear("credit", js, " · ".join(f"{u:g}학점 {n}과목" for u, n in sorted(many.items())))
                done.update(js)
        for i, r in enumerate(rows):
            seg, said, _ = cell(i)
            if i in done or not re.search(r"\d", said):
                continue
            wide = [j for j in range(len(rows)) if cell(j)[0] == seg]
            done.update(wide)
            unit = {float(rows[j]["unit"]) for j in wide}
            if len(wide) > 1 and SPARE.fullmatch(said):
                continue
            each = [float(n) for n in said.split()] if re.fullmatch(r"\d(\s+\d)+", said) else []
            if len(wide) > len(each) > 1 and set(each) == unit:  # 경남: "3 3 3"은 3학점 과목을 셋 고른다는 뜻
                groups += [(each.count(u), [(rows[j]["name"], u) for j in wide if float(rows[j]["unit"]) == u]) for u in sorted(unit)]
                continue
            if len(wide) > 1 and FULL.fullmatch(said) and len(unit) == 1 and min(unit) and float(said) / min(unit) in range(1, len(wide)):  # "택"을 적지 않은 그룹. 학점은 학기 합계로 확인합니다
                groups.append((int(float(said) / min(unit)), [(rows[j]["name"], *unit) for j in wide]))
            elif len(wide) > 1 or r["free"] and any(TAKE.search(cell(j)[1]) for j in range(len(rows)) if block(j) == block(i)):
                unclear("only" if FULL.fullmatch(said) else "text", wide, FULL.fullmatch(said)[1] if FULL.fullmatch(said) else said)
            elif FULL.fullmatch(said):
                (extra if away(r) else fix).append((r["name"], float(said)))
            elif SPARE.fullmatch(said):
                spare.append((r["name"], float(SPARE.fullmatch(said)[1])))
            else:
                unclear("text", wide, said)
        # 학교가 적은 학점 합계: 지정+선택 소계, 교과 소계, 총 이수 학점에서 창의적 체험활동을 뺀 것. 어느 하나와 똑같으면 맞게 읽은 것으로 봅니다
        say = lambda pattern: next((float(c[k][1]) for label, c in sums if re.search(pattern, label) and FULL.fullmatch(c[k][1])), None)
        own, more, every, total, club = say("지정(?!.*체험).*(소계|교과편성학점)"), say("선택(?!.*체험).*(소계|교과편성학점)"), say("^(?!.*(지정|선택|체험)).*교과(이수학점(소계|합계|계)|편성학점)"), say("(학기별)?총이수학점|이수학점총계|^편성학점수"), say("창의적체험활동(소계|학점|\\d|$)")
        told = {x for x in (own + more if own is not None and more is not None else None, every, total - club if total and club else None) if x}
        for more_ in ([], extra):  # 희망자만 더 듣는 과목은 대개 합계에 없습니다. 합계에 든 학교에서는 지정 과목으로 봅니다
            read_ = sum(c for _, c in [*fix, *more_]) + sum(n * g[0][1] for n, g in groups)
            if not bad and read_ in told:
                fix, same = [*fix, *more_], same | {sem}
                break
        groups = [(n, [x for x in g if x not in off] if n <= len([x for x in g if x not in off]) else g) for n, g in groups for off in [{(r["name"], x[1]) for r in rows if away(r) for x in g}]]
        out[sem] = (fix, spare, groups, bad, read_, sorted(told), lost)
    # 어느 학기에도 들지 못한 과목. 학점 합계로는 묶음에서 빠진 과목을 알 수 없어 따로 셉니다. 과정이 여럿이면 다른 과정의 과목입니다
    used = {x for fix, spare, groups, *_ in out.values() for l in (fix, spare, *(g for _, g in groups)) for x, _ in l}
    left = [] if len(table["terms"]) > 6 or len(same) < 6 else [r["name"] for r in rows if r["name"] not in used and not away(r)]
    return out, same, left


if __name__ == "__main__":
    import sys
    from pathlib import Path
    name, t = read_grid(Path(sys.argv[1]))
    print(t["title"], t["head"], t["at"], t["terms"])
    for r in t["rows"]:
        print(r["page"], r["left"], "|", r["name"], r["unit"], "|", [(c[0], c[1], c[2]) if c[1] or c[2] not in (None, (1.0,), (1.0, 1.0, 1.0)) else "" for c in r["cells"]], [n for n in r["note"] if n][:2])
