#!/usr/bin/env python3
"""학교가 편성표의 비고 칸이나 표 아래에 적은 글에서 과목을 고르는 조건만 추립니다. scripts/read_plans.py 가 씁니다.

문장은 고치지 않고 그대로 옮깁니다. 고르는 수처럼 표에서 이미 읽은 내용, 어느 학교에나 있는 일반적인 설명은 뺍니다."""
import re

MARK = r"(?:^|\n|(?<=[.)\s]))\s*(?:[-–※•▪■◦○*](?![->])\s*|·\s+|(?:\d{1,2}\s*[.)](?!\d)|[①-⑳]|[가나다라마바사아자차카타파하]\s*[.)])\s+)"
# 꼭 알아야 하는 순서: 필수 이수를 채우는 조건, 국어·수학·영어의 상한, 과목 수 제한, 이어서 고르는 과목, 겹치는 과목
KINDS = [r"(?:사회|과학|역사|기술|가정|정보|외국어|한문|교양|예술).*(?:반드시|필수|최소|이상|1\s*과목|한 과목|부족|충족)", r"(?:국어|국,|국영수|국·|국/).*(?:이내|이하|까지|초과|최대|넘)",
         r"(?:이내|이하|까지만|최대|한 번만|1과목만|초과)", r"(?:동일한?|같은)\s*(?:교과|언어|외국어|계열)|이어서|연계", r"중복.*(?:불가|없|않|금지)"]
NEED = re.compile(r"선택|이수|수강|신청|택")
DROP = re.compile(r"개설\s*여부|개설이? 곤란|폐강|미이수자|재입학|위원회|수정될|변경될|탄력적|창의적 체험|공동교육과정|학교 밖|현장체험|추가 개설|보장지도|증배|성취도|석차|학교장|수급|교원|정원의|집중 이수할 수 있도록|"
                  r"^(?:해당|위의?|상기)\s|다음(?:과 같|의 경우)|아래와 같|\s시$|^\S{0,12}교차\s*이수|각각 총|학점을? 선택(?:하여|해|할)|선택과목$|유의하도록 한다|바람직|권장|권고|모든 과목은|집중 이수해야|예비 조사|"
                  r"^\W*(?:과목명이\s*)?(?:동일|같은|한\s*번\s*이수|중복\s*(?:편성|개설))[^'‘:]{0,40}중복[^'‘:]{0,24}$|^2, 3학년 선택 ?과목은 학기별로 선택하[^'‘:]*$")
squash = lambda s: re.sub(r"\s+", " ", s).strip()


def lexicon(texts):
    """끊기지 않은 글에 나온 낱말. 좁은 칸에서 끊긴 낱말을 이을 때 씁니다"""
    return {w for t in texts for line in t.split("\n") for w in re.findall(r"[가-힣]{2,}", line)}


def unwrap(text, words):
    """'초\\n과할 수' → '초과할 수'. 이어 붙인 낱말이 다른 글에 있거나, 한 글자만 남았으면 잇습니다"""
    lines = [l.strip() for l in text.split("\n") if l.strip()]
    out = lines[0] if lines else ""
    for line in lines[1:]:
        a, b = re.search(r"[가-힣]+$", out), re.match(r"[가-힣]+", line)
        joined = a and b and (a[0] + b[0] in words or any(a[0] + b[0][:k] in words for k in range(len(b[0]), 0, -1)) and a[0] not in words)
        out += ("" if joined or re.search(r"[(/·,]$", out) and not out.endswith(", ") and re.match(r"[가-힣]", line) and out[-1] != "," else " ") + line
    return out


def conditions(texts, limit=270):
    """글 여러 개 → 고르는 조건. 꼭 알아야 하는 것부터 limit 글자까지"""
    found = []
    for text in texts:
        for part in re.split(MARK, text):
            part = squash(part).strip(" .,-※")
            if 12 <= len(part) <= 200 and NEED.search(part) and not DROP.search(part):
                kind = next((k for k, p in enumerate(KINDS) if re.search(p, part)), None)
                if kind is not None and not any(re.sub(r"\W", "", part) in re.sub(r"\W", "", f[2]) or re.sub(r"\W", "", f[2]) in re.sub(r"\W", "", part) for f in found):
                    found.append((kind, len(found), part))
    out = []
    for f in sorted(found):
        if sum(len(x[2]) + 3 for x in out) + len(f[2]) <= limit:
            out.append(f)
    return " / ".join(f[2] for f in sorted(out, key=lambda f: f[1])) + (" / 나머지 조건은 원본에 있어요" if len(out) < len(found) and out else "")
