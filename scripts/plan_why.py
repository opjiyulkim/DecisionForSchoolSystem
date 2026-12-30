"""편제표의 한 학기를 비워 두거나 조심해서 봐야 하는 까닭을 이용자가 읽을 문장으로 적습니다. (read_plans.py, plan_names.py 에서 사용)

까닭은 (종류, 그 묶음의 과목, 자세한 것)으로 넘겨받습니다. 원본에 적힌 숫자와 글만 옮기고, 어느 쪽이 맞는지는 짐작하지 않습니다."""
import re

g = lambda x: f"{x:g}"
credit = lambda x: f"{x[0]:g}" if x[0] == x[1] else f"{x[0]:g}~{x[1]:g}"
last = lambda s, a, b: a if (ord(re.sub(r"[^가-힣]", "", s)[-1:] or "가") - 0xAC00) % 28 else b  # 받침이 있으면 a


def those(names, most=3):
    """"물리학, 화학, 생명과학 등 8과목"."""
    names = list(dict.fromkeys(re.sub(r"\s+", " ", re.sub(r"[*★☆■]+", "", n)).strip() for n in names))
    return ", ".join(names[:most]) + (f" 등 {len(names)}과목" if len(names) > most else "")


def span(n, names):
    """n과목을 고를 때 학점의 (최소, 최대)"""
    each = sorted(c for _, c in names if c)
    return (sum(each[:n]), sum(each[-n:])) if len(each) >= n else (n * each[0], n * each[-1]) if each else (0, 0)


def shape(fix, groups):
    """더한 식: "지정 14 + 택4(12) + 택1(3)" """
    out = [f"지정 {g(sum(c or 0 for _, c in fix))}"] if fix else []
    return " + ".join([*out, *(f"택{n}({credit(span(n, names))})" for n, names in groups if n)])


def why(kind, names=(), detail=""):
    """비워 둔 까닭 한 문장"""
    who, detail = those(names), re.sub(r"\s*~\s*", "~", str(detail)).replace("선택 군", "선택군")
    head, _, kinds = detail.partition("|")
    return {
        "empty": "표에 이 학기 과목이 적혀 있지 않아요.",
        "bare": f"이 학기 칸에 「{who}」{last(who, '과', '와')} 「택{detail}」만 적혀 있어요. 표가 잘못 만들어진 것 같아요.",
        "none": f"「{who}」에서 몇 과목을 고르는지 표에 적혀 있지 않아요.",
        "many": f"「{who}」의 고르는 수가 「{detail}」처럼 하나로 정해져 있지 않아요.",
        "mixed": f"「{who}」 한 묶음에 고르는 수가 「{detail}」처럼 여럿 적혀 있어요.",
        "over": f"「{who}」{last(who, '은', '는')} {len(set(names))}과목뿐인데 택{detail}{'이' if detail[-1:] in '013678' else ''}라고 적혀 있어요.",
        "credit": f"「{who}」 묶음에 적힌 {detail}이 과목마다의 학점과 맞지 않아요.",
        "only": f"「{who}」 묶음에 {detail}학점이라고만 적혀 있고, 몇 과목을 고르는지는 없어요.",
        "clash": f"「{who}」에 적힌 고르는 수(택{detail})와 학기별 학점이 서로 맞지 않아요.",
        "split": f"「{head[:-4]}」의 학점 합계는 0학점이라고 적혀 있는데, 표에는 학점이 적힌 과목({kinds})이 있어서 서로 맞지 않아요." if head.endswith(" 0학점")
        else f"「{head}」을 학점이 다른 과목({kinds})에서 몇 개씩 고르는지 표에 적혀 있지 않아요.",
        "text": f"「{who}」의 학점 칸에 적힌 「{detail}」의 뜻을 알 수 없어요.",
        "cross": f"반마다 학기를 바꿔 듣는 「{who}」의 짝을 표에서 찾지 못했어요.",
        "twice": f"「{who}」{last(who, '이', '가')} 두 묶음에 함께 들어 있어서, 어느 묶음에서 고르는지 직접 정해야 해요.",
        "crowd": f"고르는 묶음이 {detail}개라 앱에 다 담을 수 없어요.",
    }[kind]


def moved(kind, names):
    """두 곳에 적힌 과목을 한 곳에만 넣었다는 말"""
    who = those(names)
    who = f"「{who}」{last(who, '은', '는')}"
    return f"{who} 모두 듣는 과목인데 고르는 묶음에도 적혀 있어서, 묶음에서는 뺐어요." if kind == "fix" else f"{who} 두 묶음에 모두 적혀 있어요. 여기서는 {'뒤' if kind == 'back' else '앞'} 묶음에만 넣었으니, 다른 묶음에서 고르려면 옮겨 주세요."


def doubled(names):
    """한 묶음에 같은 과목이 두 번 적힌 원본"""
    who = those(names)
    return f"원본의 한 묶음에 「{who}」{last(who, '이', '가')} 두 번 적혀 있어요. 다른 과목을 잘못 적은 것일 수 있으니 학교에 확인해 보세요."


def joined(one, two):
    """과목이 거의 같은 두 묶음을 합쳐 넣었다는 말"""
    who, n = those(max(one[1], two[1], key=len)), one[0] + two[0]
    return f"원본에는 「{who}」{last(who, '이', '가')} 두 묶음(택{one[0]}, 택{two[0]})으로 나뉘어 있어요. 어떻게 나누어 골라도 결과가 같아서 한 묶음(택{n})으로 넣었어요."


def wrong_sum(fix, groups, read, told=None):
    """학점을 더한 값이 이상한 까닭. told: 학교가 합계 칸에 적은 학점"""
    line = f"{shape(fix, groups)} = {credit(read)}학점"
    if told is not None:
        text = f"표에 적힌 과목을 더하면 {line}인데, 합계 칸에는 {g(told)}학점이라고 적혀 있어요."
        gap = read[0] - told
        same = [those([x], 3) for x, c in fix if c == gap] + [those([x for x, _ in names], 2) for n, names in groups if n and span(n, names) == (gap, gap)] if read[0] == read[1] and gap > 0 else []
        return text + (f" 「{same[0]}」 {g(gap)}학점을 빼면 합계와 같아요." if len(same) == 1 else "")
    if read[1] < 29:
        return f"표에 적힌 대로 더하면 {line}뿐이에요. 한 학기는 보통 29학점이라, 고르는 수가 적게 적혔거나 빠진 묶음이 있는 것 같아요."
    return f"표에 적힌 대로 더하면 {line}이에요. 한 학기는 보통 29학점이라, 고르는 수가 많게 적혔거나 같은 묶음이 두 번 적힌 것 같아요."


def both(one, some, two, rest):
    """범위로 적힌 두 묶음을 합해 한 묶음으로 넣었다는 말. some, rest: 각 묶음에서 고르는 (최소, 최대)"""
    return f"원본에는 이 묶음이 둘로 나뉘어 있어요. 「{those(one)}」에서 {some[0]}~{some[1]}과목, 「{those(two)}」에서 {rest[0]}~{rest[1]}과목을 골라 모두 {some[0] + rest[1]}과목이 되게 해 주세요."


def odd_sum(read, year3=None):
    """채우기는 했지만 학점이 보통과 다른 학기에 붙이는 말. read가 None이면 학점이 적혀 있지 않은 표"""
    if read is None:
        return "학점이 적혀 있지 않은 묶음이 있어서 합계는 확인하지 못했어요."
    if read[1] < 29:
        short = f" 3년을 모두 더해도 {g(year3)}학점이라 졸업에 필요한 교과 174학점보다 {g(174 - year3)}학점 모자라요." if year3 and year3 < 174 else ""
        return f"표에 적힌 대로 더하면 {credit(read)}학점으로 보통(29학점)보다 적어요.{short} 빠진 과목이 없는지 학교에 확인해 보세요."
    return f"표에 적힌 대로 더하면 {credit(read)}학점으로 보통(29학점)보다 많아요. 희망하는 학생만 더 듣는 과목이 섞여 있는지 학교에 확인해 보세요."


NOW = "2026학년도"  # 견주어 본 나이스 시간표와 학교알리미 문서의 학년도. "올해"라고 적으면 해가 바뀐 뒤 틀린 말이 됩니다
OTHER = f"{NOW} 2학년이 실제로 배우는 과목과 절반 넘게 달라요. 학교가 계획을 바꿨을 수 있어요."
IB = "IB(국제 바칼로레아) 과정 편성표예요."
IB_NEW = IB + f" 그래서 {NOW} 2학년이 배우는 과목과 많이 달라요."
