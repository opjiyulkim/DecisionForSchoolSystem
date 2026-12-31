#!/usr/bin/env python3
"""data/ 의 원본을 웹앱이 읽는 assets/data/*.json 으로 바꿉니다. 사용법: python3 scripts/build_data.py"""
import csv, hashlib, json, re, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from plan_names import key, packed, plans
from plan_why import IB, IB_NEW, NOW, OTHER
from univ_requirements import areas, related, requirements

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "data", ROOT / "assets" / "data"
load = lambda n: json.loads((SRC / n).read_text(encoding="utf-8"))
key = lambda s: unicodedata.normalize("NFKC", re.sub(r"\s", "", s)).upper()

# ---------- 과목 ----------
# 과목 소개: 서울특별시교육청교육연구정보원 「과목선택길라잡이 선택과목 안내」 (공공데이터포털 15175622, 이용허락범위 제한 없음).
# 글은 그대로 쓰고 겹친 띄어쓰기만 정리합니다. 제2외국어는 여덟 언어가 같은 소개를 씁니다.
with (SRC / "subject_guide.csv").open(encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))
about, spelled = {key(r["과목"]): " ".join(r["내용"].split()) for r in rows}, {key(r["과목"]): r["과목"].strip() for r in rows}
subjects = [dict(s, about=about[key(s["name"])]) for s in load("subjects.json") if "제2외국어" not in s["name"]]
assert not (odd := [s["name"] for s in subjects if s["name"] != spelled[key(s["name"])]]), f"안내서와 표기가 다른 과목: {odd}"  # 고치면 renamed.csv에 예전 이름을 적습니다
for lang, area in [("독일어", "독일어권"), ("프랑스어", "프랑스어권"), ("스페인어", "스페인어권"), ("중국어", "중국"),
                   ("일본어", "일본"), ("러시아어", "러시아"), ("아랍어", "아랍"), ("베트남어", "베트남")]:
    for name, typ, page, guide in [(lang, "일반", "138~139", "제2외국어"), (f"{lang} 회화", "진로", "140~141", "제2외국어 회화"),
                                   (f"심화 {lang}", "진로", "140~141", "심화 제2외국어"), (f"{area} 문화", "융합", "142~143", "제2외국어권 문화")]:
        subjects.append(dict(name=name, group="제2외국어/한문", type=typ, page=page, about=about[key(guide)]))
for name, group in [("한국사1", "사회"), ("한국사2", "사회"), ("통합사회1", "사회"), ("통합사회2", "사회"),
                    ("통합과학1", "과학"), ("통합과학2", "과학"), ("과학탐구실험1", "과학"), ("과학탐구실험2", "과학"),
                    ("공통국어1", "국어"), ("공통국어2", "국어"), ("공통수학1", "수학"), ("공통수학2", "수학"),
                    ("공통영어1", "영어"), ("공통영어2", "영어")]:
    subjects.append(dict(name=name, group=group, type="공통", page="17"))
# 과학 계열 선택 과목 (교육부 고시 제2022-33호 별책 20). 안내서에는 없지만 일반고에서도 열리는 심화 과목입니다.
ADVANCED = {("수학", "진로"): "전문 수학|이산 수학|고급 기하|고급 대수|고급 미적분",
            ("과학", "진로"): "고급 물리학|고급 화학|고급 생명과학|고급 지구과학|과학과제 연구",
            ("과학", "융합"): "물리학 실험|화학 실험|생명과학 실험|지구과학 실험", ("기술·가정/정보", "진로"): "정보과학"}
for (group, typ), names in ADVANCED.items():
    subjects += [dict(name=n, group=group, type=typ, adv=True) for n in names.split("|")]
SID = {key(s["name"]): i for i, s in enumerate(subjects)}

LONGEST = sorted(SID, key=len, reverse=True)

# ---------- 시간표 과목명 정리 ----------
EXAM = re.compile(r"^([\d,]+학년\s*)?(전국연합)?(학력평가|모의고사|모의평가|평가)(\([^)]*\))?")
JUNK = re.compile(r"여행|기념일|체험|학력평가|모의고사|자기주도|주도 ?활동|수련|체육대회|한마당|자치|자율|동아리|진로활동|봉사|개교|"
                  r"축제|방학|휴업|시험|고사|행사|졸업|입학|종례|조회|상담|공강|자습|SLA|독서시간|캠프|발표회|연수|보강|미정|특강|창체|활동 시간|^\W*$|^.$")


def clean(raw):
    """시간표에 적힌 이름 -> (과목 번호, None) 또는 (None, 기타 이름)"""
    n = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", raw).strip()
    n = EXAM.sub("", n)
    n = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", n).strip()
    k = key(n)
    half = len(k) // 2
    for c in (k, k[:half] if k[:half] * 2 == k else "", re.sub(r"[A-Z]?\d*(반)?$", "", k), re.sub(r"[-_(].*$", "", k)):
        if c in SID:
            return SID[c], None
    for c in LONGEST:  # "경제F경제", "지구과학지구과학-D타임"처럼 뒤에 분반 표시가 붙은 이름
        if k.startswith(c) and re.match(r"[A-HJ-Z\d(-]|" + re.escape(c) + r"[-A-Z\d]", k[len(c):]):
            return SID[c], None
    return None, None if (not n or JUNK.search(n)) else re.sub(r"^\*\s*", "", n)


# "물리학선", "대수선택1", "정치가"처럼 과목 뒤에 선택·분반 표시를 붙여 적는 학교가 있습니다.
LABEL = re.compile(r"선택?[A-Z]?\d*|(기초|정외?|탐구?)?[가나다라마바](-\d)?|제2외|탐구|[과사예]\d|[홀짝]수반|([월화수목금]\d+)+")


def labeled(raws):
    """선택·분반 표시를 떼면 과목이 되는 이름 -> 과목 번호. 진짜 이름을 자르지 않도록, 한 학교에서 두 교과의 세 과목 이상에 붙었을 때만 읽습니다."""
    got = {}
    for raw in raws:
        i, other = clean(raw)
        k = key(other) if i is None and other else ""
        c = next((c for c in LONGEST if k.startswith(c) and LABEL.fullmatch(k[len(c):])), None)
        if c:
            got[raw] = SID[c]
    return got if len(set(got.values())) >= 3 and len({subjects[i]["group"] for i in got.values()}) >= 2 else {}


# 올해 1학년의 모든 반이 배우는 과목 (scripts/first_year.py 가 만듭니다)
first_year = {}
with open(SRC / "neis_2026_grade1.csv", encoding="utf-8-sig", newline="") as f:
    for r in csv.DictReader(f):
        names = r["모든 반이 배우는 과목"].split("|")
        marked = labeled(names)
        ids = {marked[n] if n in marked else clean(n)[0] for n in names} - {None}
        first_year[r["표준학교코드"]] = sorted(i for i in ids if subjects[i]["type"] != "공통")

schools, unknown = [], Counter()
with open(SRC / "neis_2026_grade2.csv", encoding="utf-8-sig", newline="") as f:
    rows = list(csv.reader(f))[1:]
for office, name, code, _, kind, found, addr, s1, s2 in rows:
    sems, etc, marked = [], [], labeled([*s1.split("|"), *s2.split("|")])
    for s in (s1, s2):
        ids, others = set(), []
        for raw in s.split("|"):
            i, o = (marked[raw], None) if raw in marked else clean(raw)
            if i is not None:
                ids.add(i)
            elif o and o not in others:
                others.append(o)
                unknown[o] += 1
        sems.append(sorted(ids))
        etc.append(others[:20])
    if any(sems) or any(etc):
        addr = " ".join([office.split("교육청")[0], *addr.split()[1:]])  # 소재지를 "충북 음성군", "강원도 춘천시"처럼 줄이거나 옛 이름으로 적은 학교가 있습니다
        schools.append([name, addr, kind, code, sems[0], sems[1], etc[0], etc[1], *([first_year[code]] if first_year.get(code) else [])])
schools.sort(key=lambda s: (s[0], s[1]))

# ---------- 서울대 ----------
SNU = "서울대 2028학년도 대학 신입학생 입학전형 시행계획(2026.4.) 35~36쪽"
# 유형 1과 유형 2에 모두 올라 있는 모집단위(간호대학, 식품영양학과, 의류학과)는 어느 유형으로 지원하느냐에 따라 권장과목이 다릅니다. 조건마다 유형을 적습니다
SNU_KINDS = "지원 유형에 따라 권장과목이 달라요. 유형 1은 제2외국어/한문, 유형 2는 수학과 과학이에요. 유형을 어떻게 나누는지는 입학처에 확인하세요."
snu, common = {}, {}
with open(SRC / "snu_2028.csv", encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))
    kinds = {(r["단과대학"], r["모집단위"]): {x["유형"] for x in rows if (x["단과대학"], x["모집단위"]) == (r["단과대학"], r["모집단위"])} for r in rows}
    for r in rows:
        n = int(r["최소 과목 수"])
        if r["유형"] == "①":
            req = dict(label="제2외국어/한문 1과목 이상", group="제2외국어/한문", min=1)
        elif n == 0:
            req = None
        else:
            names = r["대상 과목"].split("|")
            label = r["권장 조건"]
            if r["선택 유형"] == "일반 선택":
                label = " 또는 ".join(names) + " (일반 선택, 우선 이수)"
            req = dict(label=label, items=names, min=n)
            if "의과대학" == r["단과대학"] and n == 3:
                req["must"] = ["세포와 물질대사", "생물의 유전"]
        k = (r["단과대학"], r["모집단위"])
        if req and len(kinds[k]) > 1:
            req["level"] = f'유형 {"①②③".index(r["유형"]) + 1}'
        (common if k[1] == "(전체)" else snu).setdefault(k, [])
        if req:
            (common if k[1] == "(전체)" else snu)[k].append(req)
units = []
for (col, _), reqs in common.items():
    special = [k for k in snu if k[0] == col]
    for k in special:
        units.append(dict(name=f"{col} {k[1]}", reqs=snu.pop(k) + reqs))
    units.append(dict(name=col + (" (그 밖의 모집단위)" if special else ""), reqs=reqs))
units += [dict(name=f"{c} {u}", reqs=q) for (c, u), q in snu.items()]
units.sort(key=lambda u: u["name"])
# 서울대는 권장과목을 인문대학처럼 단과대학으로 묶어 낸 곳이 많습니다. 학과 이름으로도 찾을 수 있게, 거기 속한 모집단위를 붙입니다. [이름, 함께 찾는 이름…]
by_name = {u["name"]: u for u in units}
with open(SRC / "snu_majors.csv", encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        col, major, also = r["단과대학"], r["모집단위"], [x for x in r["함께 찾는 이름"].split("|") if x]
        assert not (odd := [x for x in also if not x.endswith("전공") and x not in {d["name"] for d in load("departments.json")}]), f"앱에 없는 학과: {odd}"
        if f"{col} {major}" in by_name:
            continue
        part, _, inner = major.partition(" ")  # 소비자아동학부 소비자학전공
        u = by_name.get(f"{col} {part}")
        u, major = (u, inner) if u else (by_name.get(col) or by_name[f"{col} (그 밖의 모집단위)"], major)
        u.setdefault("majors", []).append([major, *also])
for u in units:
    if any("level" in q for q in u["reqs"]):
        u["note"] = SNU_KINDS
    u["source"] = SNU

# ---------- 대학별 권장과목 ----------
# 검증본(univ_2028.csv)에 있는 대학은 그 자료를 쓰고, 나머지는 안내서 부록(universities.json)을 씁니다.
departments = load("departments.json")
names = [d["name"] for d in departments]
UNIV_NOTE = {
    "경희대": "핵심과목은 중요하게, 권장과목은 종합적으로 고려해 긍정 평가해요. 정시 수능·학생부형에는 수학·과학 이수 가점이 있어요.",
    "KAIST": "일반·고른기회·반도체시스템인재전형의 학업역량 면접은 공통수학1·2, 대수, 미적분Ⅰ·Ⅱ, 확률과 통계, 기하, 그리고 물리·화학·생명과학 중 고른 한 분야(진로 선택과 고급 과목 포함)에서 나와요.",
    "KENTECH": "정시의 공학역량정성평가에서 교과 이수 현황을 함께 봐요.",
    "한국외대": "학생부교과(학교장추천전형)의 교과종합평가에서 교과 이수 현황을 함께 봐요.",
}
verified = []
with open(SRC / "univ_2028.csv", encoding="utf-8-sig", newline="") as f:
    for r in csv.DictReader(f):
        if r["대학"] == "서울대":  # snu_2028.csv 사용
            continue
        u = dict(univ=r["대학"], major=r["모집단위"], depts=related(r["모집단위"], names), areas=areas(r["모집단위"]), reqs=requirements(r), source=r["근거 자료"])
        if r["확인 상태"] != "공식 원문 확인":
            u["recheck"] = True
        if r["확인 상태"] == "시행계획에 권장과목 없음":
            u["unknown"] = True
        if r["대학"] in UNIV_NOTE and (u["reqs"] or "unknown" in u):
            u["note"] = UNIV_NOTE[r["대학"]]
        verified.append(u)
for u in units:
    u["depts"], u["areas"] = related(u["name"], names), areas(u["name"])
covered = {u["univ"] for u in verified}
universities = verified + [u for u in load("universities.json") if u["univ"] not in covered]

# ---------- 학교 편성표 ----------
# scripts/read_plans.py 가 교육청에 올라온 편성표에서 읽어 확인한 학기만 들어 있습니다. 앱에 없던 과목 이름은 extras에 둡니다.
# 표기를 고친 과목(renamed.csv)은 새 표기를 지키고, 예전 이름으로 만든 공유 링크를 읽을 때도 씁니다.
with open(SRC / "renamed.csv", encoding="utf-8", newline="") as f:
    renamed = dict(list(csv.reader(f))[1:])
school_plans, extras, skipped = plans(SRC / "plans.csv", SRC / "plan_gaps.csv", SRC / "plan_names.csv", SRC / "plan_notes.csv", SRC / "plan_said.csv", subjects, renamed.values())

# 편제표의 2학년 과목이 같은 학기의 나이스 시간표와 절반도 겹치지 않으면 알려 줍니다. 열 수 있는 과목을 모두 적은 표도 있어 거꾸로도 봅니다
name_of = [s["name"] for s in subjects] + extras
taught = {s[3]: [({key(name_of[i]) for i in s[4 + k]}, {key(x) for x in s[6 + k]}) for k in (0, 1)] for s in schools}  # 학기마다 (안내서 과목, 그 밖의 이름)
share = lambda a, b: len(a & b) / len(a)
for code, years in school_plans.items():
    for p in years.values():
        care, new = p.get("w", {}), False
        for t, (seen, others) in zip(("2-1", "2-2"), taught[code]):
            mine = {key(name_of[i]) for g in p["t"].get(t, []) for i in (g if g is p["t"][t][0] else g[1:])}
            if len(mine) > 4 and len(seen) > 7 and share(mine, seen | others) < 0.5 and share(seen, mine) < 0.5 and f"{NOW} 2학년" not in care.get(t, ""):
                care[t], new = " ".join(x for x in (care.get(t), OTHER) if x), True
        if any(name_of[i].startswith("IB 지식이론") for t, x in p["t"].items() if t[0] != "1" for i in x[0]):
            care = {t: x.replace(OTHER, "").strip() for t, x in care.items()}
            care[""] = " ".join(x for x in (care.get(""), IB_NEW if new else IB) if x)
        if any(care.values()):
            p["w"] = {t: x for t, x in care.items() if x}
        else:
            p.pop("w", None)

# ---------- 학점 ----------
# 필수 이수 학점을 세는 교과(군). 안내서에 없는 과목은 원본의 교과 칸에서 센 것만(plan_areas.py) 넣고, 모르는 과목은 8로 둡니다.
AREAS = ["국어", "수학", "영어", "사회", "과학", "체육", "예술", "기타"]
with open(SRC / "plan_areas.csv", encoding="utf-8", newline="") as f:
    listed = {r["과목"]: AREAS.index(r["교과"]) for r in csv.DictReader(f)}
area_of = {s["name"]: AREAS.index(s["group"]) if s["group"] in AREAS else 7 for s in subjects} | {n: listed.get(n, 8) for n in extras}
bare = lambda s: re.sub(r"[^0-9A-Z가-힣]", "", key(s))  # 1학년에만 나오는 이름은 가운뎃점 모양까지 맞추지 않았으므로 글자만 견줍니다
near = {bare(n): a for n, a in area_of.items()}
# 공통 과목의 이름을 조금 다르게 적은 표가 있습니다 ("공통과학1", "과학실험탐구1", "한국사1(수능 공통)")
COMMON = [("공통국어", 0), ("공통수학", 1), ("공통영어", 2), ("한국사", 3), ("통합사회", 3), ("공통사회", 3), ("통합과학", 4), ("공통과학", 4), ("통학과학", 4), ("과학탐구실험", 4), ("과학실험탐구", 4), ("체육", 5), ("채육", 5)]
first_area = lambda n: near.get(bare(n), next((a for w, a in COMMON if bare(n).startswith(w)), 8))
strange = Counter()
at = {n: i for i, n in enumerate(name_of)}
for years in school_plans.values():
    for p in years.values():
        one = p.pop("one", None)
        if not one:
            continue
        # 1학년에 다 같이 배우는 과목 가운데 앱의 그룹에 보이는 것은 과목마다의 학점("1", "1-1", "1-2")으로 두고, 보이지 않는 것(공통 과목 등)만 교과별로 더해 "0"에 둡니다.
        # "0"의 열째 칸은 체육을 듣는 학기입니다 (1은 1학기, 2는 2학기, 3은 둘 다). 창의적 체험활동은 교과가 아니라서 뺍니다
        sums, seen, gym = [0] * 9, {}, 0
        for names, c, t in one:
            if names[0].startswith("창체"):
                continue
            shown = {name_of[i] for i in p["t"].get(t, p["t"].get("1", [[]]))[0]}
            if t not in p["t"] and all(first_area(n) == 5 for n in names):
                gym |= int(t[-1])
            if len(names) == 1 and names[0] in shown:
                if t not in p["t"]:
                    seen[names[0]] = seen.get(names[0], 0) + c
                continue
            found = {first_area(n) for n in names}
            strange.update(n for n in names if first_area(n) == 8)
            sums[found.pop() if len(found) == 1 else 8] += c
        p.setdefault("c", {})["0"] = [*(int(x) if x == int(x) else x for x in sums), gym]
        if seen:
            p["c"]["1"] = packed(seen, at.get)

# 학기마다 그 과목을 여는 학교와 모두 듣게 하는 학교의 비율(%). 시간표가 없는 3학년 그룹을 만들 때 많이 여는 과목부터 보여 줍니다.
# 학교마다 가장 새 입학 연도의 표를 하나만 셉니다. 부산은 열 수 있는 과목을 모두 적은 표라서 여는 비율을 셀 때는 뺍니다.
sampled, opens, musts = {}, defaultdict(Counter), defaultdict(Counter)
wide = {s[3] for s in schools if s[1].startswith("부산")}
for t in ("2-1", "2-2", "3-1", "3-2"):
    tables = [next((years[y]["t"][t] for y in sorted(years, reverse=True) if t in years[y]["t"]), None) for code, years in school_plans.items() if code not in wide]
    tables = [x for x in tables if x]
    sampled[t] = len(tables)
    for fixed, *groups in tables:
        musts[t].update(fixed)
        opens[t].update({*fixed, *(i for g in groups for i in g[1:])})
for i, s in enumerate(subjects):
    often = {t: [round(100 * opens[t][i] / n), round(100 * musts[t][i] / n)] for t, n in sampled.items() if opens[t][i] * 100 >= n}
    if often:
        s["often"] = often

known = {s["name"] for s in subjects} | set(extras)
assert all(new in known and old not in known for old, new in renamed.items()), [x for x in renamed.items() if x[1] not in known or x[0] in known]

OUT.mkdir(parents=True, exist_ok=True)
dump = lambda n, o: (OUT / n).write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
# 시간표와 편성표는 과목을 번호로 적습니다. 세 파일이 같은 과목 목록에서 나왔는지 앱에서 이 표시로 견주어 봅니다.
stamp = hashlib.md5("|".join([s["name"] for s in subjects] + extras).encode()).hexdigest()[:8]
dump("schools.json", dict(year=2026, stamp=stamp, schools=schools))
dump("reference.json", dict(stamp=stamp, sampled=sampled, subjects=subjects, extras=extras, areas="".join(str(area_of[n]) for n in extras), renamed=renamed, departments=departments, snu=units, universities=universities))
dump("plans.json", dict(stamp=stamp, schools=school_plans))
if __name__ == "__main__":
    print("학교", len(schools), "| 과목", len(subjects), "| 서울대", len(units), "| 대학", len(universities))
    print("편성표가 있는 학교", len(school_plans), "| 그 밖의 과목", len(extras), "| 앱에 담지 못한 학기", dict(skipped))
    print("기타 상위:", unknown.most_common(60))
    print("1학년에만 나오고 교과를 모르는 과목", sum(strange.values()), strange.most_common(40))
