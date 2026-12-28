#!/usr/bin/env python3
"""부산고교학점제 지원센터의 학교별 편성표(웹 표)를 읽습니다. scripts/read_plans.py 가 씁니다.

표에는 과목마다 학기별 학점과 영역별 소계, 학기마다 듣는 과목 수가 있고 고르는 수는 없습니다. 학교가 표 아래 적은 규칙은
"4학점 3과목, 3학점 4과목 (24학점)"처럼 학점별로 정한 것이 대부분이라, 학점 합계와 과목 수를 함께 만족하는 답을 구합니다.
답이 하나로 정해지지 않는 학기는 넣지 않습니다."""
import re
from html.parser import HTMLParser
from itertools import product

SEMS = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2"]
number = lambda s: float(s) if re.fullmatch(r"\d+(\.\d+)?", s) else 0.0


class Cells(HTMLParser):
    """합쳐진 칸을 풀어 줄과 칸으로 만듭니다"""
    def __init__(self):
        super().__init__()
        self.tables, self.cell = [], None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "table":
            self.tables.append([])
        elif tag == "tr" and self.tables:
            self.tables[-1].append([])
        elif tag in ("td", "th") and self.tables and self.tables[-1]:
            self.cell = [int(a.get("rowspan") or 1), int(a.get("colspan") or 1), ""]

    def handle_data(self, data):
        if self.cell:
            self.cell[2] += data

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell:
            self.tables[-1][-1].append(self.cell)
            self.cell = None

    def grid(self, rows):
        out = {}
        for r, row in enumerate(rows):
            c = 0
            for tall, wide, text in row:
                while (r, c) in out:
                    c += 1
                out.update({(r + i, c + j): re.sub(r"\s+", " ", text).strip() for i in range(tall) for j in range(wide)})
                c += wide
        width = max((c for _, c in out), default=-1) + 1
        return [[out.get((r, c), "") for c in range(width)] for r in range(len(rows))]


def read_busan(path):
    """{"rows": [[구분, 영역, 교과, 분류, 과목, 기준, 여섯 학기 학점]], "remark": 참고사항}"""
    text, page = path.read_text(encoding="utf-8", errors="replace"), Cells()
    page.feed(text)
    for rows in map(page.grid, page.tables):
        at = next((i for i, r in enumerate(rows) if "1학년 1학기" in r), None)
        if at is not None and len(rows[at]) == 12:
            said = re.search(r"remarkText\s*=\s*`([\s\S]*?)`", text)
            return path.stem, dict(rows=rows[at + 1:], remark=said[1].strip() if said else "")
    return path.stem, dict(rows=[], remark="")


def wished(remark):
    """1학점 과목을 희망하는 학생만 더 듣는다고 적은 학교인지. "선택형 추가 개설 과목의 이수를 희망하는 학생은 … 1과목을 선택하여 추가 이수할 수 있다" """
    want, what = r"희망(하는|할|자)|추가(로|\s*이수)|이수하고자|0\s*[~∼]\s*\d+\s*학점", r"고시\s*외|1\s*학점|자율적\s*교육과정|선택형\s*추가"
    return any(re.search(want, l) and re.search(what, l) and not re.search(r"81\s*학점|미개설", l) for l in remark.split("\n"))


def solve(groups, credits, count=None):
    """groups: [(과목 수, 한 과목 학점)]에서 몇 과목씩 고르면 학점 합계(와 과목 수)가 맞는지. 답이 하나일 때만 돌려줍니다"""
    found = [n for n in product(*(range(1, size + 1) for size, _ in groups)) if abs(sum(a * c for a, (_, c) in zip(n, groups)) - credits) < 0.01 and count in (None, sum(n))]
    return found[0] if len(found) == 1 else None


def told(remark):
    """참고사항에서 학기마다 학점별 과목 수를 찾습니다. "2학년 선택과목 - 1, 2학기 모두 4학점 3과목, 3학점 4과목" → {"2-1": {4: 3, 3: 4}, "2-2": {4: 3, 3: 4}}"""
    out, grade, terms = {}, "", ()
    for m in re.finditer(r"(?P<grade>[123])\s*학년|(?P<both>1\s*[,·、~∼]\s*2\s*학기|1\s*학기\s*[,와·및]+\s*2\s*학기|(?:매|각)\s*학기|학기별)|(?P<term>[12])\s*학기|(?P<unit>\d)\s*학점\s*(?:선택군\s*|과목\s*|씩\s*)?(?P<count>\d+)\s*(?:과목|개)", remark):
        if m["grade"]:
            grade, terms = m["grade"], ("1", "2")
        elif m["both"] or m["term"]:
            terms = (m["term"],) if m["term"] else ("1", "2")
        elif grade:
            for t in terms:
                out.setdefault(f"{grade}-{t}", {}).setdefault(float(m["unit"]), int(m["count"]))
    return out


def busan_terms(table):
    """{학기: (지정 과목, 순서를 바꿔 듣는 과목, 그룹, 까닭, 읽은 학점, 학교가 적은 학점, 고르는 수를 모르는 묶음)}"""
    out, rule, extra = {}, told(table["remark"]), wished(table["remark"])
    for k, sem in enumerate(SEMS):
        c, own, areas, free, sums = 6 + k, {}, {}, {}, {}
        for r in table["rows"]:
            name, credit = r[4], number(r[c])
            if r[0] == "학교지정" and "소계" in r[2]:
                areas[r[1]] = credit
            elif r[0] in ("학교지정", "학생자율") and "소계" not in r[2]:
                if credit:
                    (own.setdefault(r[1], {}).setdefault((r[2], credit), []) if r[0] == "학교지정" else free.setdefault(credit, [])).append(name)
            else:
                sums[re.sub(r"\s", "", r[0])] = credit
        fix, picks, bad, seats, lost = [], [], None, 0, []
        kind_of = lambda kinds: ", ".join(f"{u:g}학점 {len(l)}과목" for u, l in kinds)
        for area, kinds in own.items():  # 영역 소계와 맞으면 모두 듣고, 모자라면 교과마다 몇 과목씩 고릅니다
            kinds = list(kinds.items())
            if abs(sum(len(l) * u for (_, u), l in kinds) - areas.get(area, -1)) < 0.01:
                n = [len(l) for _, l in kinds]
            else:
                n = solve([(len(l), u) for (_, u), l in kinds], areas.get(area, -1))
                if n is None:  # "정보, 인간과 철학 중 1과목"처럼 교과를 넘어 고르는 학교: 영역 전체에서 학점별로 고릅니다
                    pool = {}
                    for (_, u), l in kinds:
                        pool.setdefault(("", u), []).extend(l)
                    kinds = list(pool.items())
                    n = solve([(len(l), u) for (_, u), l in kinds], areas.get(area, -1))
            if n is None:
                bad = bad or ("split", [x for _, l in kinds for x in l], f"학교 지정 {area} {areas.get(area, 0):g}학점|{kind_of([(u, l) for (_, u), l in kinds])}")
                lost += [(0, [(x, u) for x in l]) for (_, u), l in kinds]
                continue
            seats += sum(n)
            for a, ((_, u), l) in zip(n, kinds):
                fix += [(x, u) for x in l] if a == len(l) else []
                picks += [] if a == len(l) else [(a, [(x, u) for x in l])]
        total, kinds = sums.get("학생자율소계", 0), sorted(free.items())
        if kinds:
            sizes, said = [(len(l), u) for u, l in kinds], rule.get(sem, {})
            n = solve(sizes, total)
            if n is None and abs(sum(u * a for u, a in said.items()) - total) < 0.01 and all(u in free and a <= len(free[u]) for u, a in said.items()):  # 학교가 적은 학점별 과목 수
                kinds, n = [(u, free[u]) for u in said], tuple(said.values())
            n = n or solve(sizes, total, sums.get("(편성한과목수)", 0) - seats)
            if n is None:
                bad = bad or ("split", [x for _, l in kinds for x in l], f"학생 자율 {total or 0:g}학점|{kind_of(kinds)}")
                lost += [(0, [(x, u) for x in l]) for u, l in kinds]
            else:
                picks += [(a, [(x, u) for x in l]) for a, (u, l) in zip(n, kinds) if not (extra and u <= 1)]
        named = lambda l: [x for x in l if not re.match(r"고시\s*외\s*과목", x[0])]  # "고시외 과목1(교양)"은 아직 이름이 정해지지 않은 자리입니다
        picks = [(n, named(l)) for n, l in picks if len(named(l)) >= n]
        out[sem] = (named(fix), [], picks, bad, sum(c for _, c in named(fix)) + sum(n * l[0][1] for n, l in picks), [], [(0, named(l)) for _, l in lost])
    for g in "123":  # 두 과목 가운데 하나를 두 학기에 똑같이 고르면, 반마다 순서만 바꿔 둘 다 듣는 과목입니다
        a, b = out[f"{g}-1"], out[f"{g}-2"]
        for pick in [p for p in a[2] if p[0] == 1 and len(p[1]) == 2 and p in b[2]]:
            for t in (a, b):
                t[2].remove(pick)
                t[0].append((f"{pick[1][0][0]}↔{pick[1][1][0]}", pick[1][0][1]))
    return out
