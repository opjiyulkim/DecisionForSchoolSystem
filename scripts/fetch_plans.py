#!/usr/bin/env python3
"""학교별 교육과정 편성표 원본을 교육청 누리집에서 내려받습니다. 사용법: python3 scripts/fetch_plans.py <폴더>

경기: 경기도교육청 고교학점제 지원 누리집 (PDF) / 전북: 전북특별자치도교육청 고교학점제 지원센터 (엑셀)
이미 받은 파일은 건너뜁니다. 원본은 레포에 넣지 않습니다."""
import html, json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

GG, JB = "https://more.goe.go.kr/hagjeomje", "https://www.jbecredit.kr/school/curriculum"
SINCE = "2026"  # 앱은 2026년 입학생 편성표부터 씁니다. 그 전 해의 파일에는 이 학년의 표가 없습니다


def get(url):
    for wait in (2, 5, 0):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=40) as r:
                return r.read()
        except OSError:
            if not wait:
                raise
            time.sleep(wait)


def gyeonggi():
    page = get(f"{GG}/subList/30300002494").decode("utf-8", "replace")
    tree, _ = json.JSONDecoder().raw_decode(page[page.index("{", page.index("const SCHOOL_LIST")):])
    out = []

    def walk(x):
        for y in x.values() if isinstance(x, dict) else x:
            if isinstance(y, dict) and "links" in y:
                for year, link in y["links"].items():  # "2026 입학생": "fnFileView('pdf','번호','파일 이름')"
                    m = re.match(r"fnFileView\('pdf','(\d+)'", link)
                    if m:
                        out.append(dict(id=m[1], name=y["name"], year=year[:4]))
            elif isinstance(y, (dict, list)):
                walk(y)
    walk(tree)
    return out


def jeonbuk():
    out = {}
    for page in range(1, 100):
        text, before = get(f"{JB}/list?page={page}").decode("utf-8", "replace"), len(out)
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S):
            m = re.search(r"/school/curriculum/excel/(\d+)", row)
            cells = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
            if m and cells[0] >= SINCE:
                out[m[1]] = dict(id=m[1], name=cells[4], year=cells[0])
        if len(out) == before:  # 최근 해부터 나오는 목록이라, 새것이 없는 쪽에서 멈춥니다
            break
    return list(out.values())


def main(folder):
    for name, rows, url, ext, sign in [("gg", gyeonggi(), GG + "/module/upload/file/fileDown.do?atchFileId={}&fileSn=0", "pdf", b"%PDF"),
                                       ("jb", jeonbuk(), JB + "/excel/{}", "xlsx", b"PK\x03\x04")]:
        (folder / name).mkdir(parents=True, exist_ok=True)
        (folder / f"{name}-list.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")

        def save(row):
            path = folder / name / f"{row['id']}.{ext}"
            if path.exists():
                return "있음"
            data = get(url.format(row["id"]))
            if not data.startswith(sign):
                return f"파일이 아님 {row}"
            path.write_bytes(data)
            time.sleep(0.2)  # 누리집에 부담을 주지 않게 천천히
            return "받음"

        with ThreadPoolExecutor(4) as pool:
            done = list(pool.map(save, rows))
        print(name, len(rows), {k: done.count(k) for k in sorted(set(done))})


if __name__ == "__main__":
    main(Path(sys.argv[1]))
