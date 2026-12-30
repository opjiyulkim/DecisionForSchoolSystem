"""data/univ_2028.csv(대학별 권장과목 검증본)의 한 행을 앱이 쓰는 조건 목록으로 바꿉니다. build_data.py 에서 불러 씁니다."""
import re

FOLLOW = {"물리학": ["역학과 에너지", "전자기와 양자"], "화학": ["물질과 에너지", "화학 반응의 세계"],
          "생명과학": ["세포와 물질대사", "생물의 유전"], "지구과학": ["지구시스템과학", "행성우주과학"]}
GENERAL = list(FOLLOW)
CAREER = [n for v in FOLLOW.values() for n in v]
MATH = ["대수", "미적분Ⅰ", "확률과 통계", "미적분Ⅱ", "기하", "경제 수학", "인공지능 수학"]
GROUPS = {"국어", "영어", "사회", "과학", "교양"}
AREAS = {"일반사회", "역사", "지리", "윤리"}
# 동국대 수학 영역: 묶음 안의 과목을 모두 들으라는 뜻이 아닙니다.
MATH_AREA = {"수학①": MATH[:4] + ["경제 수학"], "수학②": MATH[:5] + ["인공지능 수학"]}

split = lambda s: [x.strip() for x in re.sub(r"[()]", "", s).split(",") if x.strip()]


def pick(n, items, level=""):
    """items 중 n과목 이상"""
    if set(items) == set(CAREER):
        name = "과학 진로 선택"
    elif set(items) == set(GENERAL):
        name = "과학 일반 선택"
    elif set(items) == set(GENERAL + CAREER):
        name = "과학 일반·진로 선택"
    else:
        name = None
    label = f"{name} {n}과목 이상" if name else f"{', '.join(items)} 중 {n}과목 이상"
    return dict(label=label, items=list(items), min=n, level=level)


def every(items, level=""):
    """모두 권장: 수학, 과학처럼 교과별로 한 줄씩 묶습니다."""
    out = []
    for part in ([x for x in items if x in MATH], [x for x in items if x in GENERAL + CAREER],
                 [x for x in items if x not in MATH + GENERAL + CAREER]):
        if part:
            out.append(dict(label=", ".join(part) + (" 모두" if len(part) > 1 else ""), items=part, min=len(part), level=level))
    return out


def field(name, level="", n=0, types=()):
    """과목이 아니라 교과나 영역으로만 권장한 경우. n이 있으면 과목 수까지 정한 것이고, types가 있으면 그 유형의 과목만 셉니다."""
    if name in GROUPS:
        what = "·".join(types) + " 선택" if types else "교과"
        return dict(label=f"{name} {what}" + (f" {n}과목 이상" if n else ""), group=name, min=n or 1, fixed=bool(n), level=level, **(dict(types=list(types)) if types else {}))
    if name in AREAS:
        return dict(label=f"{name} 영역", area=name, min=1, fixed=False, level=level)
    if name in MATH_AREA:
        return dict(label=f"{name} 영역", items=MATH_AREA[name], min=1, fixed=False, level=level)
    if name.startswith("제2외국어") or name == "한문":
        return dict(label=name, lang=name, min=1, fixed=False, level=level)
    if name in ("일본어", "중국어"):
        return dict(label=name, items=[name, f"{name} 회화", f"심화 {name}", f"{name[:-1]} 문화"], min=1, fixed=False, level=level)
    return dict(label=name, items=[name], min=1, level=level)


def requirements(r):
    u, name, core = r["대학"], r["모집단위"], r["핵심과목"]
    math, gen, car, etc = (split(r[k]) for k in ("권장_수학", "권장_과학_일반선택", "권장_과학_진로선택", "권장_기타 교과"))
    note = r["이수 조건"]
    count = lambda pattern: int(re.search(pattern, note)[1])
    if u == "연세대" and math:
        return every(math) + ([pick(1, gen)] if len(gen) > 1 else every(gen) or [pick(1, GENERAL)]) + [pick(3, CAREER)]
    if u == "고려대":
        return every(math) + ([pick(2, car)] if "2과목 이상" in note else every(car))
    if u == "중앙대" and math:
        out = [pick(1, math)] if "미적분Ⅱ 또는 기하" in note else every(math)
        out += every(["화학"]) + [pick(1, ["물리학", "생명과학"])] if "일반 선택은 (" in note else every(gen)
        return out + ([pick(count(r"4과목 중 (\d)과목"), car)] if "4과목 중" in note else every(car))
    if u == "한양대" and math:
        return [pick(1, math), pick(1, gen), pick(2, CAREER)]
    if u == "경희대":
        three = re.search(r"\((.*?) 중 3과목\)", core)
        out = every(split(core.replace(three[0], "") if three else core), "핵심")
        out += [pick(3, split(three[1]), "핵심")] if three else []
        return out + every(math + gen, "권장") + ([pick(1, car, "권장")] if "중 1과목" in note else every(car, "권장"))
    if u == "서울시립대":
        out = every(math)
        if "9과목 중" in note:
            out.append(pick(2, gen + car))
        elif "4과목 중 2" in note:
            out += every(gen) + [pick(2, car)]
        elif re.search(r"과학 .*\d과목", note):
            out += every(gen) + [pick(count(r"과학 (?:일반·진로 선택 (?:중 )?)?(\d)과목"), GENERAL + CAREER)]
        else:
            out += every(gen + car)
        return out + ([field(x, n=3, types=("일반", "진로")) for x in etc] if set(etc) <= GROUPS else every(etc))  # 융합 선택은 세지 않습니다
    if u == "건국대":
        return every(math) + ([field("과학")] if gen == ["과학 교과"] else every(gen)) + [field(x) for x in etc]
    if u == "동국대":
        out = []
        for x in split(core):
            out += every([x], "핵심") + [pick(1, FOLLOW[x], "핵심")] if x in FOLLOW else [field(x, "핵심")]
        return out + every(gen, "권장") + [field(x, "권장") for x in etc]
    if u == "부산대":
        out = [pick(count(r"(?<!진로 선택 )중 (\d)과목"), math)] if math else []  # 과학의 "일반·진로 선택 중 3과목"은 수학의 수가 아닙니다
        return out + ([pick(count(r"진로 선택 중 (\d)과목"), gen + car)] if gen else [])
    return []


ALIAS = {"의예과": r"(?<![수치한가-힣])의예과|(?<![가-힣])의학부|(?<![수치한])의과대학", "약학과": r"약학([과부]|대학)", "간호학과": r"간호", "컴퓨터공학과": r"컴퓨터", "소프트웨어학과": r"소프트웨어|컴퓨터",
         "인공지능학과": r"인공지능|AI", "전기공학과": r"전기공학|전기전자|전자전기|전기·정보", "전자공학과": r"전자공학|전기전자|전자전기|전기·정보", "경영학과": r"^경영",
         "경제학과": r"^경제", "화학공학과": r"화학공학|화공", "신소재공학과": r"신소재|재료공학", "재료공학과": r"신소재|재료공학", "빅데이터학과": r"데이터",
         "수의학과": r"수의", "치의예과": r"치의", "한의예과": r"한의", "해양공학과": r"해양공학", "지질학과": r"지질|지구환경과학", "대기과학과": r"대기|지구환경과학",
         "식품공학과": r"식품공학|식품·동물", "조경학과": r"조경", "식물자원학과": r"식물(자원|생산)", "원예학과": r"원예|식물생산",
         "언어 교과 교육과": r"(국어|영어|독어|불어|한문)교육", "사회 교과 교육과": r"(사회|역사|지리|윤리)교육", "과학 교과 교육과": r"(과학|물리|화학|생물)교육"}


# 단과대학이나 계열 전체로만 나온 모집단위가 맡는 학과 계열
AREA_OF = [(r"^전체", ["전체"]), (r"인문·사회계열|^인문계열", ["인문", "사회"]), (r"^상경계열", ["사회"]), (r"^자연계열", ["자연", "공학", "의약"]),
           (r"^(인문대학|문과대학)$", ["인문"]), (r"^사회과학대학$", ["사회"]), (r"^(이과대학$|자연과학대학 \(그 밖)", ["자연"]), (r"^공과대학($| \(그 밖)", ["공학"])]


def areas(name):
    return next((v for k, v in AREA_OF if re.search(k, name)), [])


def related(name, departments):
    """희망 학과를 골랐을 때 먼저 보여 줄 모집단위인지"""
    hit = lambda d: re.search(ALIAS.get(d) or rf"(?<![가-힣]){re.escape(re.sub('과$', '', d))}(과|부|전공|\)|$)", name)
    return [d for d in departments if hit(d)]
