"""편성표(data/plans.csv)에 적힌 과목 이름을 앱의 과목 이름으로 맞추고 웹앱 자료로 바꿉니다. (build_data.py 에서 사용)

띄어쓰기, 가운뎃점, Ⅰ과 1의 차이는 여기서 맞추고, 오타와 잘린 이름은 data/plan_names.csv 에 적어 둡니다.
앱에 없는 과목(학교가 만든 과목 등)은 버리지 않고 "그 밖의 과목"으로 남깁니다."""
import csv, re, unicodedata
from collections import Counter, defaultdict
from itertools import combinations

from plan_why import doubled, joined, moved, why

DOTS = r"[\s·・ㆍᆞ‧∙•․･⋅˙ž.,'’`\"“”]"
# 이름 앞뒤에 붙은 묶음 이름과 설명: "과학-진로] 전자기와 양자", "고시외_과학 교양", "가) 도시의 미래 탐구", "프로그래밍(전문)", "관광 중국어 (택5)"
TAG = re.compile(r"^\s*(?:[(（](?:온라인|경남온|온공|온|기|전문|[가나다라마바사아자차카타파하])[)）]\s*#?|고시\s*외\s*[_:]\s*|\[?(?:[가-힣]*-)?(?:일반|진로|융합|공통)\]\s*|\[?(?:선택군\s*[A-Z]\s*)?택\s*\d\s*\]\s*|[가나다라마바사아자차카타파하]\)\s*|[가나다라마바사아자차카타파하]\.\s+)")
TAIL = re.compile(r"\s*[(（]\s*(?:택\s*\d|전문|융|융합|진로|교양|예정|AI|5등급|온라인|소인수)\s*[)）]\s*$|\s*\*\s*반드시.*$|\s*\[학기별 교차\]?$")
NOTE = re.compile(r"[(（](?:고시\s*외|타\s*시도|이음온학교|실습|[Pp])[^()（）]*[)）]|집중이수\s*:|\*\s*학교 특색 증배 과목\s*:")
AREA = re.compile(r"\[(?:국영수|국어|수학|영어|사회|과학|체육|예술|예술체육|생활·교양|교양|특수)\]")
ROMAN = {"1": "I", "2": "II", "3": "III", "4": "IV", "5": "V", "6": "VI"}
key = lambda s: re.sub(r"(?<=[^\dA-Z])([1-6])$", lambda m: ROMAN[m[1]], unicodedata.normalize("NFKC", re.sub(DOTS, "", s)).upper())


class Names:
    def __init__(self, known, fixes, keep=()):
        self.known = {key(n): n for n in known}
        self.keep = {key(n): n for n in keep}  # 표기를 정해 둔 이름
        with open(fixes, encoding="utf-8", newline="") as f:
            self.fix = {key(a): [x for x in b.split("|") if x] for a, b in list(csv.reader(f))[1:]}
        self.count, self.raw = Counter(), defaultdict(Counter)
        self.common, self.cut = [], {}

    def same(self, text):
        """앱에 있는 과목이면 그 이름"""
        k = key(text)
        return self.known.get(k) or self.known.get(re.sub(r"\([^()]*\)$", "", k))

    def tidy(self, text):
        """설명을 떼고 나눈 이름들. '중국 문화 [체육] 스포츠 경기 체력' → 두 과목"""
        out = []
        for part in AREA.split(NOTE.sub("", text)):
            if key(part) in self.fix:
                out.append(part)
                continue
            part = TAIL.sub("", TAG.sub("", part))
            part = re.sub(r"^[^가-힣A-Za-z\d(]+|[^가-힣A-Za-z\dⅠ-Ⅻ)]+$", "", re.sub(r"^\s*[\[(（]([^\[\]()（）]*)[\])）]\s*$", r"\1", part))
            if re.search(r"[가-힣A-Za-z]", part) and not part.startswith("(특)"):
                out.append(part)
        return out

    def join(self, names):
        """쉼표가 잘못 들어가 둘로 나뉜 이름을 잇습니다. '화학', '반응의 세계' → '화학 반응의 세계'"""
        out = []
        for n in names:
            if out and not self.same(n) and self.same(f"{out[-1]} {n}"):
                out[-1] = f"{out[-1]} {n}"
            else:
                out.append(n)
        return out

    def learn(self, names):
        """앱에 없는 이름이 얼마나 자주 나오는지 셉니다. 여러 번 나온 이름만 붙은 이름을 나누는 데 씁니다."""
        for text in self.join(names):
            for n in self.tidy(text):
                for x in self.fix.get(key(n), [n]):
                    if not self.same(x):
                        self.count[key(x)] += 1
                        self.raw[key(x)][re.sub(r"\s+", " ", x)] += 1

    def ready(self):
        self.common = sorted(self.known, key=len, reverse=True)
        for k in sorted((k for k, c in self.count.items() if c >= 4 and len(k) > 2), key=len):
            if not self.split(k):  # 두 과목이 붙은 이름은 여러 번 나와도 과목 이름이 아닙니다
                self.common = sorted([*self.common, k], key=len, reverse=True)

    def show(self, k):
        """같은 과목을 여러 가지로 적었으면 가장 많이 쓴 이름. 끝의 숫자는 "심화 영어 회화Ⅰ"처럼 붙입니다"""
        if k in self.known or k in self.keep:
            return self.known.get(k) or self.keep[k]
        name = re.sub(r"[‧∙•․･⋅ᆞㆍ・]", "·", min(self.raw[k].items(), key=lambda x: (-x[1], x[0]))[0])
        return re.sub(r"(?<=[가-힣]) ?(III|II|I|[Ⅰ-Ⅲ])$", lambda m: {"I": "Ⅰ", "II": "Ⅱ", "III": "Ⅲ"}.get(m[1], m[1]), name)

    def split(self, k):
        """아는 이름이 빈칸 없이 이어 붙은 글. 끝까지 나뉘지 않으면 None"""
        if not k:
            return []
        for c in self.common:
            if k.startswith(c) and (rest := self.split(k[len(c):])) is not None:
                return [c, *rest]
        return None

    def read(self, names):
        """한 묶음의 이름들 → 앱에서 쓰는 이름들"""
        out = []
        for text in self.join(names):
            for n in self.tidy(text):
                for x in self.fix.get(key(n), [n]):
                    k = key(x)
                    if self.same(x):
                        out.append(self.same(x))
                    elif k not in self.common and len(cut := self.split(k) or []) > 1:
                        self.cut[x] = [self.show(c) for c in cut]
                        out += self.cut[x]
                    else:
                        out.append(self.show(k))
        return list(dict.fromkeys(out))


def join(picks):
    """한 묶음의 과목이 모두 다른 묶음에도 있고, 따로 고르나 한꺼번에 고르나 결과가 같으면 합칩니다.
    예: 여섯 과목 택1과 그 여섯에 한 과목을 더한 일곱 과목 택1은 일곱 과목 택2와 같습니다"""
    told = []
    for one, two in combinations(picks[:], 2):
        small, large = sorted((one, two), key=lambda p: len(p[1]))
        a, b = set(small[1]), set(large[1])
        if a <= b and len(b - a) <= large[0] and small[0] + large[0] < len(b) and one in picks and two in picks:
            picks[picks.index(one)] = (small[0] + large[0], large[1])
            picks.remove(two)
            told.append(joined(one, two))
    return told


MAX_GROUPS = 10  # 앱에서 한 학기에 만들 수 있는 그룹 수 (js/engine.js 와 같게)


def priced(row, fix, read):
    """한 학기의 {과목: 학점}. 모르는 학점은 0이고, 같은 과목에 다른 학점이 적혀 있으면 모르는 것으로 봅니다. 적는 방식은 read_plans.py의 coins와 같습니다"""
    coin = row[5]
    out = {}

    def put(names, c):
        c = float(c or 0)
        for n in names:
            out[n] = c if out.get(n, c) == c else 0

    if coin:
        first, *rest = coin.split(";")
        for names, c in zip(fix, first.split("|")):
            put(names, c)
        for (_, group), c in zip(row[1], rest):
            names, each = read(group), c.split("|")
            if len(each) == 1:
                put(names, c)
            else:  # 학점이 섞인 묶음은 이름을 다듬은 뒤에도 과목 수가 같을 때만 차례대로 잇습니다
                for n, x in zip(names, each if len(names) == len(each) else [0] * len(names)):
                    put([n], x)
    return out


def matches(total, fix, picks, cost):
    """더한 학점이 학교가 적은 학기 합계(total)와 같은지. 합계가 없거나, 모르는 학점이나 섞인 학점이 있으면 견줄 수 없으므로 그대로 둡니다"""
    sure = lambda names: 0 not in (cost.get(n, 0) for n in names)
    if not total or not all(sure(g) and len({cost[n] for n in g}) == 1 for _, g in picks) or not sure(fix):
        return True
    return abs(sum(cost[n] for n in fix) + sum(n * cost[g[0]] for n, g in picks) - float(total)) < 0.01


def packed(cost, number):
    """{과목: 학점} → [가장 많은 학점, [다른 학점, 과목 번호…], …]. 0은 모르는 학점입니다"""
    whole = lambda c: int(c) if c == int(c) else c
    base = Counter(cost.values()).most_common(1)[0][0]
    return [whole(base), *([whole(c), *(number(n) for n, x in cost.items() if x == c)] for c in sorted(set(cost.values()) - {base}))]


def plans(path, gaps, fixes, notes, said_, subjects, keep=()):
    """{학교 코드: {입학 연도: {"f": 원본 파일 번호, "t": {학기: [[모두 듣는 과목], [고르는 수, 과목, …], …]}, "swap": [[번갈아 듣는 두 과목], …], "many": 1, "note": 조건,
    "x": {비워 둔 학기: [까닭, [모두 듣는 과목], [고르는 수, 과목, …], …]}, "w": {학기: 조심할 점}}}} 과 앱에 없던 과목 이름을 돌려줍니다. 과목은 번호로 적습니다.
    학기 "1"은 1학년에 다 같이 배우는 과목이고, many는 학과마다 표가 다른 학교, note는 학교가 표 옆에 적은 고르는 조건입니다.
    x에는 원본에 적힌 대로의 묶음도 함께 둡니다(고르는 수를 모르면 0). 학기가 ""이면 그 해의 표를 통째로 쓰지 못한 것입니다.
    "c": {학기: [가장 많은 학점, [다른 학점, 과목…], …]}은 과목마다의 학점이고, "one"은 1학년에 다 같이 배우는 [(과목들, 학점, 학기)]입니다(공통 과목 포함, 모르면 없음)."""
    names, order = Names([s["name"] for s in subjects], fixes, keep), {s["name"]: i for i, s in enumerate(subjects)}
    shared = {s["name"] for s in subjects if s["type"] == "공통"}
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))[1:]
    note = {}  # 파일 번호는 시도마다 따로라서 학교 이름과 함께 봅니다. 손으로 옮긴 것(notes)이 자동으로 추린 것보다 먼저입니다
    for p in (said_, notes):
        with open(p, encoding="utf-8", newline="") as f:
            note.update({(r[0], r[1]): r[3] for r in list(csv.reader(f))[1:]})

    def fixed(text):
        for n in filter(None, text.split("|")):
            m = re.fullmatch(r"(.+?)[(（](.+)[)）]", n)  # "정보(한문)", "음악↔미술": 학기마다 번갈아 듣는 두 과목
            yield [m[1], m[2]] if m and names.same(m[1]) and names.same(m[2]) else [p for p in re.split(r"[↔/／]", n) if p.strip()]

    groups = lambda text: [(int(n), re.split(r"[|↔]", l)) for n, l in (g.split(":", 1) for g in text.split(";") if g)]
    # 한 묶음에 두 번 적힌 과목. "음악↔미술"처럼 번갈아 듣는 짝은 두 학기에 나눠 적은 것이라 뺍니다
    doubles = lambda text: [x for g in text.split(";") if g for x, c in Counter(re.split(r"[|]", g.split(":", 1)[1])).items() if c > 1 and "↔" not in x]
    tables = defaultdict(dict)
    many = set()  # 학과나 과정마다 표가 따로 있는 학교. 보통과(일반계) 표만 들어 있습니다
    said = {}
    with open(gaps, encoding="utf-8-sig", newline="") as f:
        blank = [[*r[:5], *r[6:8], "", r[8], "", "", "", r[5]] for r in list(csv.reader(f))[1:]]
    for _, school, code, year, sem, fix, pick, total, source, mixed, care, coin, lost_ in [*([*r, ""] for r in rows), *blank]:
        if (source, school) in note:
            said[code, source] = note[source, school]
        if mixed:
            many.add(code)
        fix, pick = fix.replace("<->", "↔"), pick.replace("<->", "↔")
        tables[code, year, source][sem] = (list(fixed(fix)), groups(pick), care, lost_, doubles(pick), coin, total)
        for x in [*tables[code, year, source][sem][0], *(g for _, g in tables[code, year, source][sem][1])]:
            names.learn(x)
    names.ready()

    out, counts = defaultdict(dict), Counter()
    for (code, year, source), table in tables.items():
        terms, swap, past, gap, care = {}, [], [], {}, {}
        price, one, whole = {}, [], "1-1" in table and "1-2" in table
        if "" in table:
            gap[""] = [table[""][3]]
        if "+" in table:
            care[""] = table["+"][3]
        have = {n for fix, picks, *_ in table.values() for x in [*fix, *(g for _, g in picks)] for n in names.read(x)}
        # 번호가 빠진 이름은 짝이 같은 표에 있을 때만 채웁니다. "미적분"과 미적분Ⅱ가 따로 있으면 앞의 것은 미적분Ⅰ입니다
        lost = {n: n + b for n in have for a, b in ("ⅠⅡ", "ⅡⅠ", "12", "21") if n not in order and n + a in have and n + b in order and n + b not in have}
        read = lambda x: [lost.get(n, n) for n in names.read(x)]
        for grade in "123":
            pair = {s: [read(x) for x in table[s][0]] for s in (f"{grade}-1", f"{grade}-2") if s in table}
            for at, sem in enumerate(pair):
                fix, picks = [], [(n, read(g)) for n, g in table[sem][1]]
                cost, either = priced(table[sem], pair[sem], read), []
                for x in pair[sem]:
                    both = len(x) == 2 and len(pair) == 2 and next((a for a in pair[f"{grade}-1"] if set(a) == set(x)), None)
                    if both and any(set(b) == set(x) for b in pair[f"{grade}-2"]):  # 반마다 순서만 다르므로 한 학기에 하나씩 넣습니다
                        fix.append(both[at])
                        if at == 0 and grade != "1":
                            swap.append(both)
                    elif len(x) > 1:  # 한 학기에만 "음악/미술"처럼 적힌 과목은 둘 중 하나만 듣습니다
                        if grade != "1" or picks:
                            picks.append((1, x))
                        else:
                            either.append(x)
                    else:
                        fix += x
                for n, g in [p for p in picks if p[0] == len(p[1])]:
                    fix += g
                picks = [p for p in picks if p[0] != len(p[1])]
                if grade == "1":
                    one += [(x, cost.get(x[0], 0), sem) for x in [*([n] for n in dict.fromkeys(fix)), *either]]
                    whole = whole and matches(table[sem][6], [n for n in dict.fromkeys(fix)] + [x[0] for x in either], picks, cost)
                fix = [n for n in dict.fromkeys(fix) if grade != "1" or n not in shared]
                if grade == "1" and not picks:
                    past += [n for n in fix if n in order]
                    continue
                short = next((p for p in picks if p[0] > len(p[1])), None)
                # 앱에서는 한 학기에 한 과목을 한 묶음에만 둡니다. 두 묶음에 적힌 과목은 앞의 묶음에만 넣고 알려 줍니다
                together = join(picks)
                seen, again, both, back, lack = set(fix), [], [], [], False
                for at_, (many_, group) in enumerate(picks):
                    again += [x for x in group if x in fix and x not in again]
                    twice = [x for x in group if x in seen and x not in fix]
                    front = [g for n, g in picks[:at_] if set(g) & set(twice)]
                    if twice and len(set(group) - seen) <= many_ and all(len(set(g) - set(twice)) > n for n, g in picks[:at_] if g in front):  # 앞 묶음에 두면 이 묶음에 고를 것이 남지 않을 때
                        for g in front:
                            g[:] = [x for x in g if x not in twice]
                        seen -= set(twice)
                        back += twice
                    else:
                        both += [x for x in twice if x not in both]
                    was = len(group)
                    group[:] = [x for x in group if x not in seen]
                    lack = lack or len(group) < was and len(group) <= many_  # 빼고 나면 고를 것이 남지 않는 묶음
                    seen.update(group)
                bad = table[sem][3] or (why("over", short[1], short[0]) if short else why("crowd", (), len(picks)) if len(picks) > MAX_GROUPS else why("twice", again + both) if lack else "")
                if bad and grade != "1":
                    gap[sem] = [bad, *([fix, *([n, *g] for n, g in picks if g)] if picks and len(picks) <= MAX_GROUPS else [])]
                    counts["원본의 문제" if table[sem][3] else "앱에 그대로 담을 수 없음"] += 1
                elif not bad:
                    terms[sem] = [fix, *([n, *g] for n, g in picks)]
                    own = {n: cost.get(n, 0) for g in [fix, *(g for _, g in picks)] for n in g}
                    if any(own.values()) and (grade == "1" or matches(table[sem][6], fix, picks, own)):
                        price[sem] = own
                    same = [x for y in table[sem][4] for x in read([y])]
                    said_too = [table[sem][2], same and doubled(same), *together, again and moved("fix", again), both and moved("group", both), back and moved("back", back)]
                    if grade != "1" and any(said_too):
                        care[sem] = " ".join(x for x in said_too if x)
                else:
                    whole = False  # 1학년에 고르는 과목을 앱에 담지 못했으면 1학년 학점도 알 수 없습니다
        extra = dict(**({"x": gap} if gap else {}), **({"w": care} if care else {}))
        if any(s[0] != "1" for s in terms):
            extra.update(**({"c": price} if price else {}), **({"one": one} if whole and all(c for _, c, _ in one) else {}))
        if any(s[0] != "1" for s in terms):
            if past:
                terms = {"1": [list(dict.fromkeys(past))], **terms}
            out[code][year] = dict(f=source, t=terms, **extra, **({"swap": swap} if swap else {}), **({"many": 1} if code in many else {}), **({"note": said[code, source]} if (code, source) in said else {}))
        elif gap:
            out[code][year] = dict(f=source, t={}, **extra)
    shown = lambda p: [*p["t"].values(), *(x[1:] for x in p.get("x", {}).values())]
    used = Counter(x for y in out.values() for p in y.values() for t in shown(p) for g in t for x in g if isinstance(x, str) and x not in order)
    extras = sorted(used, key=lambda n: (-used[n], n))
    order.update({n: len(subjects) + i for i, n in enumerate(extras)})
    number = lambda x: order[x] if isinstance(x, str) else [number(y) for y in x] if isinstance(x, list) else x
    for years in out.values():
        for p in years.values():
            p["t"] = {s: [[order[x] if isinstance(x, str) else x for x in g] for g in t] for s, t in p["t"].items()}
            if "x" in p:
                p["x"] = {s: [text, *([order[x] if isinstance(x, str) else x for x in g] for g in t)] for s, (text, *t) in p["x"].items()}
            if "swap" in p:
                p["swap"] = number(p["swap"])
            if "c" in p:
                p["c"] = {s: packed(cost, number) for s, cost in p["c"].items()}
    return out, extras, counts
