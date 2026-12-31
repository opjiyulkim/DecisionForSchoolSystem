// 화면과 무관한 계산만 모은 파일입니다. (tests/engine.test.mjs 에서 검사)

export const TERMS = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2"];
export const DEFAULT_OFF = ["1-1", "1-2"]; // 1학년은 고르는 과목이 없는 학교가 많아 처음에는 꺼 둡니다
export const TERM_LABEL = { 1: "1학년", "1-1": "1학년 1학기", "1-2": "1학년 2학기", "2-1": "2학년 1학기", "2-2": "2학년 2학기", "3-1": "3학년 1학기", "3-2": "3학년 2학기" };
/** "예시로 둘러보기"에 쓰는 향남고등학교(경기 화성시)와 진로. 그룹은 그 학교가 교육청에 낸 편제표에서 가져옵니다 */
export const EXAMPLE = { school: "7530879", dept: "기계공학과", targets: ["서울대:공과대학 기계공학부", "부산대:기계공학부"] };
export const OTHER = "그 밖의 과목"; // 전문 교과나 학교가 만든 과목처럼 안내서에 없는 이름. 학교 편성표에서만 나옵니다
export const GROUPS = ["국어", "수학", "영어", "사회", "과학", "기술·가정/정보", "제2외국어/한문", "교양", "체육", "예술", OTHER];

// [먼저, 다음, 위계] 과목의 순서. 노선도에 그대로 그립니다.
//   위계가 1이면 앞 과목을 배워야 뒤 과목을 들을 수 있는 순서입니다. 실선으로 긋고, 건너뛰면 경고합니다. 전북특별자치도교육청 「2022 개정 교육과정 고등학교 과목 선택 안내서」의
//   "과목 위계" 칸에 앞 과목이 적힌 것입니다("이수 후 선택 가능" 또는 "권장". 전문 수학과 이산 수학은 부산광역시교육청의 "선이수 필수 과목"). 전국 편제표에서도 뒤 과목을 여는 학교의 91~100%가 앞 과목을 먼저 엽니다.
//   위계가 없으면 학교들이 보통 먼저 여는 순서일 뿐입니다. 점선으로 긋고, 앞 과목 없이 골라도 됩니다. 사회는 안내서에 선택 과목끼리의 위계가 없고, 거꾸로 여는 학교도 6~25% 있습니다.
//   셋째 값이 지역 이름이면 그 지역 교육청만 위계로 정한 순서입니다. 그 지역 학교에서만 실선으로 긋고 경고합니다. 확률과 통계 → 실용 통계는 부산이 "선이수 필수 과목"으로 적고, 전북 안내서는 공통수학만 배우면 고를 수 있다고 적습니다.
const EDGES = [
  ["공통국어", "문학", 1], ["공통국어", "독서와 작문", 1], ["공통국어", "화법과 언어", 1],
  ["문학", "문학과 영상"], ["화법과 언어", "직무 의사소통"],
  ["공통수학", "대수", 1], ["공통수학", "확률과 통계", 1], ["공통수학", "기하", 1],
  ["대수", "미적분Ⅰ"], ["미적분Ⅰ", "미적분Ⅱ", 1], ["대수", "경제 수학"], ["대수", "인공지능 수학"], ["확률과 통계", "실용 통계", "부산"],
  ["공통영어", "영어Ⅰ", 1], ["영어Ⅰ", "영어Ⅱ", 1], ["영어Ⅰ", "영어 독해와 작문"], ["영어Ⅱ", "심화 영어"], ["영어 독해와 작문", "심화 영어 독해와 작문"],
  ["통합사회", "사회와 문화", 1], ["통합사회", "현대사회와 윤리", 1], ["통합사회", "세계시민과 지리", 1], ["한국사", "세계사", 1],
  ["사회와 문화", "정치"], ["사회와 문화", "법과 사회"], ["사회와 문화", "경제"], ["정치", "국제 관계의 이해"],
  ["현대사회와 윤리", "윤리와 사상"], ["현대사회와 윤리", "인문학과 윤리"],
  ["세계시민과 지리", "한국지리 탐구"], ["세계시민과 지리", "도시의 미래 탐구"], ["세계사", "동아시아 역사 기행"],
  ["통합과학", "물리학", 1], ["통합과학", "화학", 1], ["통합과학", "생명과학", 1], ["통합과학", "지구과학", 1],
  ["물리학", "역학과 에너지", 1], ["물리학", "전자기와 양자", 1], ["화학", "물질과 에너지", 1], ["화학", "화학 반응의 세계", 1],
  ["생명과학", "세포와 물질대사", 1], ["생명과학", "생물의 유전", 1], ["지구과학", "지구시스템과학", 1], ["지구과학", "행성우주과학", 1],
  ["정보", "인공지능 기초"], ["정보", "데이터 과학"], ["한문", "한문 고전 읽기"],
  // 과학 계열의 고급 과목
  ["대수", "고급 대수", 1], ["기하", "고급 기하", 1], ["미적분Ⅱ", "고급 미적분", 1], ["미적분Ⅰ", "전문 수학", 1], ["대수", "이산 수학", 1],
  ["물리학", "고급 물리학", 1], ["화학", "고급 화학", 1], ["생명과학", "고급 생명과학", 1], ["지구과학", "고급 지구과학", 1],
  ["물리학", "물리학 실험", 1], ["화학", "화학 실험", 1], ["생명과학", "생명과학 실험", 1], ["지구과학", "지구과학 실험", 1],
  ["정보", "정보과학", 1],
];
const binds = (must, offer) => must === 1 || (!!must && !!offer?.region?.startsWith(must)); // 그 학교에서 꼭 지켜야 하는 순서인지
export const COMMON = ["공통국어", "공통수학", "공통영어", "통합사회", "한국사", "통합과학"];
// 점선이라도 앞 과목부터 듣는 편이 좋은 교과. 추천하고 담을 때는 앞 과목을 함께 끌어옵니다
const STRICT = new Set(["수학", "과학", "제2외국어/한문"]);

export const SCIENCE_CAREER = ["역학과 에너지", "전자기와 양자", "물질과 에너지", "화학 반응의 세계", "세포와 물질대사", "생물의 유전", "지구시스템과학", "행성우주과학"];
const AREA = {
  일반사회: ["사회와 문화", "정치", "법과 사회", "경제", "국제 관계의 이해"],
  역사: ["세계사", "동아시아 역사 기행"],
  지리: ["세계시민과 지리", "한국지리 탐구", "도시의 미래 탐구"],
  윤리: ["현대사회와 윤리", "윤리와 사상", "인문학과 윤리"],
};

const norm = (s) => s.normalize("NFKC").replace(/\s/g, "").toLowerCase();

const SHORT = [["여자상업고등학교", "여상"], ["여자고등학교", "여고"], ["외국어고등학교", "외고"], ["과학고등학교", "과고"], ["예술고등학교", "예고"],
  ["체육고등학교", "체고"], ["공업고등학교", "공고"], ["상업고등학교", "상고"], ["농업고등학교", "농고"], ["고등학교", "고"]];
/** 학교를 줄여 부르는 이름들. 효성여자고등학교 → 효성여고, 이화여자외국어고등학교 → 이화외고, 건국대학교사범대학부속고등학교 → 건대부고 */
export function nicknames(name) {
  const [long, short] = SHORT.find(([x]) => name.endsWith(x)) || ["", ""], base = name.slice(0, name.length - long.length) + short;
  if (!base.includes("대학교")) return [...new Set([base, base.replace("여자", "여"), base.replace("여자", "")])];
  const uni = base.replace("한국외국어", "외").replace(/부속|부설/, "부");
  return [uni.replace("대학교사범대학", "대사대"), uni.replace("대학교사범대학", "사대"), uni.replace(/^(.).*?대학교(사범대학)?/, "$1대")].map((x) => x.replace("대학교", "대"));
}

export function createModel(ref, schoolData) {
  const all = [...ref.subjects, ...(ref.extras || []).map((name) => ({ name, group: OTHER, type: "", extra: true }))];
  const byName = new Map(all.map((s) => [s.name, s])), rank = new Map(all.map((s, i) => [s.name, i]));
  const edges = [...EDGES];
  for (const s of ref.subjects) {
    const m = s.group === "제2외국어/한문" && /^(.+?) 회화$/.exec(s.name);
    if (m) edges.push([m[1], s.name, 1], [m[1], `심화 ${m[1]}`, 1]);
  }
  const before = new Map(), after = new Map(), needs = new Map(), put = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
  for (const [a, b, must] of edges) {
    put(before, b, a);
    put(after, a, b);
    if (must) put(needs, b, [a, must]);
  }
  const need = (n, offer) => (needs.get(n) || []).filter(([, must]) => binds(must, offer)).map(([a]) => a);
  return {
    ref, all, byName, edges,
    schools: schoolData.schools, year: schoolData.year,
    rank: (n) => rank.get(n) ?? -1, // 과목을 늘 같은 순서로 보여 주기 위한 번호
    area: (n) => { // 필수 이수 학점을 세는 교과(NEED의 차례). 안내서에 없는 과목은 원본의 교과 칸에서 센 것이고, 모르면 8입니다
      const s = byName.get(n), i = NEED.findIndex((x) => x[0] === s?.group);
      return !s ? 8 : s.extra ? +(ref.areas?.[rank.get(n) - ref.subjects.length] ?? 8) : i < 0 ? 7 : i;
    },
    codes: new Map([...Object.entries(ref.renamed || {}).map(([old, name]) => [subjectCode(old), name]), ...[...all].reverse().map((s) => [subjectCode(s.name), s.name])]), // 부호가 겹치면 안내서에 있는 과목이 먼저, 예전 이름은 맨 나중
    before: (n) => before.get(n) || [], // 먼저 배우는 과목
    after: (n) => after.get(n) || [], // 이어서 배우는 과목
    needs: need, // 그 가운데 꼭 먼저 배워야 하는 과목 (위계). 교육청이 따로 정한 것은 그 지역 학교(offer)일 때만
    ahead: (n) => (STRICT.has(byName.get(n)?.group) ? before.get(n) || [] : need(n)), // 추천하고 담을 때 지킬 앞 과목
    office: (a, b) => edges.find((e) => e[0] === a && e[1] === b && typeof e[2] === "string")?.[2] || "", // 이 순서를 위계로 정한 교육청
    keys: schoolData.schools.map((s) => [norm(s[0]), norm(s[0] + s[1]), ...nicknames(s[0]).map(norm)]), // 정식 이름, 지역을 붙인 이름, 줄인 이름들
  };
}

const flat = (s) => s.normalize("NFKC").replace(/[\s·・]/g, "").toLowerCase();
const broad = (s) => flat(s).replace(/학부(?!대)|학전공/g, "학과"); // "기계공학과"라고 쳐도 "기계공학부"가 나오게 합니다. "학부대학"은 그대로 둡니다
const has = (text, w) => flat(text).includes(flat(w)) || (/.학(과|부|전공)/.test(flat(w)) && broad(text).includes(broad(w)));
export const matches = (text, q) => q.trim().split(/\s+/).every((w) => has(text, w));
/** "국문과", "기계과"처럼 줄여 친 학과는, 그대로 찾아서 없을 때만(found) "국문학과", "기계공학과"로 바꿔 찾습니다 */
export const spell = (q, found) => [q, ...["학과", "공학과"].map((x) => q.replace(/(학?)과(?=\s|$)/g, (m, h) => (h ? m : x)))].find(found) ?? q;
/** 이름이 찾는 말과 얼마나 다른지. 단어가 꼭 맞으면 0, 첫머리가 맞으면 1, 중간에 걸리면 2씩. "의과대학"이 "수의과대학"보다, "화학부"가 "응용생물화학부"보다 앞에 오게 합니다. */
function late(name, q) {
  const parts = name.split(/[\s·・()|]+/).map(broad), whole = broad(name);
  return q.trim().split(/\s+/).filter(Boolean).map(broad).reduce((n, w) => n + (parts.includes(w) ? 0 : whole.startsWith(w) || parts.some((p) => p.startsWith(w)) ? 1 : 2), 0);
}

/** 그 학과가 이 모집단위에 해당하는지. 단과대학으로 묶어서 낸 곳은 거기 속한 학과(majors)도 봅니다 */
export const serves = (t, name) => t.depts.includes(name) || t.majors.some((m) => m.includes(name));
const inside = (t, test) => { const list = t.majors.filter((m) => m.some(test)).map((m) => m[0]); return list.length ? `${list.slice(0, 3).join(", ")}${list.length > 3 ? " 등" : ""} 포함` : ""; };
export const partOf = (t, name) => inside(t, (n) => n === name);

/** 대학과 학과 이름으로 모집단위를 찾아, 왜 나왔는지(why)와 함께 잘 맞는 순서로 돌려줍니다.
 *  서울대 인문대학처럼 묶어서 낸 곳은 거기 속한 학과 이름으로도 찾습니다. 계열이나 대학 전체로 낸 곳은 어떤 학과가 있는지 자료가 없어, 대학 이름을 함께 쳤는데 맞는 모집단위가 없을 때만 보여 줍니다 */
export function findTargets(all, query, departments) {
  const run = (q) => {
    const list = [], words = q.trim().split(/\s+/), full = (t, n) => `${t.name}|${t.univ} ${n}`; // "서울대국어국문학과"처럼 붙여 쳐도 찾게 대학 이름을 바로 앞에도 둡니다
    /** 모집단위 이름에 names를 하나씩 붙여 보고, 찾는 말과 맞으면 담습니다 */
    const add = (t, names, why) => {
      const hits = names.filter((n) => matches(full(t, n), q));
      if (hits.length) list.push({ t, why: why(hits), late: Math.min(...hits.map((n) => late(full(t, n), q))) });
      return hits.length > 0;
    };
    for (const t of all) {
      const name = full(t, t.name.split(" ").slice(2).join(" ")); // 서울대 공과대학 기계공학부 → 서울대 기계공학부
      if (matches(name, q)) list.push({ t, why: "", late: late(name, q) });
      else add(t, t.majors.flat(), (hits) => inside(t, (n) => hits.includes(n))) || add(t, t.depts, ([n]) => `${n} 관련`);
    }
    const found = new Set(list.map((x) => x.t.univ));
    for (const t of all) {
      if (!t.areas?.length || t.majors.length || found.has(t.univ) || !words.some((w) => has(t.univ, w))) continue;
      const whole = t.areas.includes("전체");
      add(t, departments.filter((d) => whole || t.areas.includes(d.area)).map((d) => d.name), () => (whole ? "모집단위를 나누지 않고 낸 곳" : "계열이나 단과대학으로 묶어 낸 곳"));
    }
    return list.sort((a, b) => a.late - b.late);
  };
  return run(spell(query, (q) => run(q).length));
}

// ---------- 어느 학교에서 여는 과목인지 ----------
/** 학교 유형. 특목고는 이름으로 나눕니다 */
export function schoolType({ name, kind }) {
  if (kind !== "특목고") return kind;
  return /과학고|영재학교/.test(name) ? "과학고·영재학교" : /외국어고|국제고/.test(name) ? "외고·국제고" : /예술|체육|국악/.test(name) ? "예고·체고" : "마이스터고 등";
}
const bare = (n) => n.normalize("NFKC").replace(/[\s·.\-_()[\]*]/g, "").toUpperCase(); // 학교마다 다른 띄어쓰기와 기호를 맞춥니다
const once = (make) => { const kept = new WeakMap(); return (of, ...rest) => kept.get(of) || kept.set(of, make(of, ...rest)).get(of); }; // 자료마다 한 번만 셉니다

/** 전국 2학년 시간표에서 여는 학교를 유형별로 센 것. 안내서에 없는 과목과 고급 과목만 셉니다 */
const census = once((model) => {
  const total = {}, at = new Map(model.all.filter((s) => s.extra || s.adv).map((s) => [bare(s.name), {}]));
  const keys = new Map(), key = (n) => keys.get(n) ?? keys.set(n, bare(n)).get(n), adv = new Map(model.ref.subjects.flatMap((s, i) => (s.adv ? [[i, bare(s.name)]] : [])));
  for (const [name, , kind, , one, two, etc1, etc2] of model.schools) {
    const type = schoolType({ name, kind }), seen = new Set([...[...one, ...two].filter((i) => adv.has(i)).map((i) => adv.get(i)), ...[...etc1, ...etc2].map(key).filter((n) => at.has(n))]);
    total[type] = (total[type] || 0) + 1;
    for (const n of seen) at.get(n)[type] = (at.get(n)[type] || 0) + 1;
  }
  return { total, at };
});
export const openedBy = (model, name) => Object.entries(census(model).at.get(bare(name)) || {}).sort((a, b) => b[1] - a[1]);

/** 학교 편제표에서 과목마다 여는 학교 수와 학년 */
const planCensus = once((plans, model) => {
  const at = new Map();
  for (const years of Object.values(plans)) {
    const grades = new Map(); // 두 해의 표가 있어도 한 학교로 셉니다
    for (const { t } of Object.values(years)) for (const [term, [fix, ...groups]] of Object.entries(t)) for (const i of [...fix, ...groups.flatMap((g) => g.slice(1))]) (grades.get(i) || grades.set(i, new Set()).get(i)).add(term[0]);
    for (const [i, own] of grades) {
      const row = at.get(model.all[i].name) || at.set(model.all[i].name, { n: 0, grades: new Set() }).get(model.all[i].name);
      row.n++;
      for (const y of own) row.grades.add(y);
    }
  }
  return at;
});
export const plannedBy = (model, plans, name) => { const row = planCensus(plans, model).get(name); return { n: row?.n || 0, of: Object.keys(plans).length, grades: [...(row?.grades || [])].sort() }; };

/** 이름을 칠 때 추천할 과목: 안내서 과목과 고급 과목, 그리고 우리 학교나 같은 유형 학교 열 곳 중 한 곳 이상이 여는 과목.
 *  편성표에는 다른 학교에만 있는 전문 교과와 학교가 만든 과목이 많아서, 모두 추천하면 우리 학교에 없는 과목이 가득해집니다 */
export function suggestable(model, offer, plans = {}, common = false) {
  const type = schoolType(offer), all = census(model).total[type], own = new Set(offer.etc.map(bare));
  for (const { t } of Object.values(plans[offer.code] || {})) for (const [fix, ...groups] of Object.values(t)) for (const i of [...fix, ...groups.flatMap((g) => g.slice(1))]) own.add(bare(model.all[i].name));
  const usual = (n) => { const p = plannedBy(model, plans, n); return (openedBy(model, n).find(([x]) => x === type)?.[1] || 0) >= all / 10 || (["일반고", "자율고"].includes(type) && p.n > 0 && p.n >= p.of / 10); };
  return model.all.filter((s) => (s.type !== "공통" || common) && (!s.extra || own.has(bare(s.name)) || usual(s.name))).map((s) => s.name);
}

/** 편제표를 붙여넣은 글에서 과목 이름을 찾습니다. 긴 이름부터 찾아 "고급 물리학"을 "물리학"으로 잘못 읽지 않습니다.
 *  안내서에 없는 과목(국제 정치 등)은 짧은 이름도 많아서 앞뒤가 끊긴 말일 때만 찾습니다. */
export function findSubjects(model, text, common = false) {
  const gap = /[\s.·・ᆞ‧∙•⋅]/, plain = (s) => [...s.normalize("NFKC")].filter((c) => !gap.test(c)).join("").toUpperCase();
  const known = new Set(model.ref.subjects.map((s) => s.name));
  const keys = model.all.flatMap((s) => {
    if (s.extra && ["Ⅰ", "1"].some((n) => known.has(s.name + n))) return []; // "영어"처럼 번호가 빠진 이름은 어느 과목인지 알 수 없습니다
    const k = plain(s.name), digit = k.replace(/([^IVX])(I{1,2})$/, (_, c, n) => c + n.length), roman = s.extra ? k.replace(/(\D)([12])$/, (_, c, n) => c + "I".repeat(n)) : k;
    return [...new Set([k, digit, roman])].map((x) => [x, s]);
  }).sort((a, b) => b[0].length - a[0].length || !!a[1].extra - !!b[1].extra);
  const found = new Set(), missed = [];
  for (const part of text.split(/[\n\t,;|/]+/)) {
    const cuts = new Set(); // 띄어 쓴 자리
    let rest = "", hit = false;
    for (const c of part.normalize("NFKC").toUpperCase()) if (gap.test(c)) cuts.add(rest.length); else rest += c;
    const edge = (i, c) => !c || cuts.has(i) || !/[가-힣A-Z]/.test(c);
    for (const [k, s] of keys) for (let i = rest.indexOf(k); i >= 0; i = rest.indexOf(k, i + 1)) {
      const end = i + k.length, credit = /\d$/.test(k) && cuts.has(end - 1) && /\d/.test(rest[end] || ""); // "드로잉 4 3"의 4는 이름이 아니라 학점입니다
      if (s.extra && (credit || !edge(i, rest[i - 1]) || !edge(end, rest[end]))) continue;
      rest = rest.slice(0, i) + " ".repeat(k.length) + rest.slice(end);
      hit = true;
      if (common || s.type !== "공통" || s.name.startsWith("한국사")) found.add(s.name);
    }
    if (!hit && /[가-힣]{2}/.test(rest)) missed.push(part.trim());
  }
  return { found: [...found], missed };
}

export function searchSchools(model, query, limit = 20) {
  const words = query.trim().split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return [];
  const first = words.join("");
  const hits = [];
  model.schools.forEach((s, i) => {
    const [name, , ...short] = model.keys[i];
    if (!words.every((w) => model.keys[i].some((k) => k.includes(w)))) return;
    // 정식 이름이 맞는 학교를 줄인 이름이 맞는 학교보다 앞에 둡니다
    const rank = [[first, first + "등학교", first + "고등학교"].includes(name), short.includes(first), name.startsWith(first), short.some((x) => x.startsWith(first)), true].indexOf(true);
    hits.push([rank, i]);
  });
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map(([, i]) => model.schools[i]);
}

/** off: 꺼 둔 학기. terms는 시간표에 있는 학기, open은 그 가운데 계획에 넣는 학기입니다 */
export function schoolOffer(model, school, off = []) {
  const names = (ids) => new Set(ids.map((i) => model.ref.subjects[i].name));
  const s1 = names(school[4]), s2 = names(school[5]), first = names(school[8] || []), terms = (n) => [s1.has(n) ? "2-1" : null, s2.has(n) ? "2-2" : null].filter(Boolean);
  return {
    name: school[0], region: school[1], kind: school[2], code: school[3], s1, s2,
    first, // 올해 1학년의 모든 반이 배우는 과목
    etc: [...new Set([...school[6], ...school[7]])],
    missing: [!s1.size && !school[6].length ? 1 : 0, !s2.size && !school[7].length ? 2 : 0].filter(Boolean),
    terms, open: (n) => terms(n).filter((t) => !off.includes(t)),
    has: (n) => s1.has(n) || s2.has(n),
    all: new Set([...s1, ...s2]),
  };
}

// 안내서는 "제2외국어"라고만 적으므로, 그 학교에서 여는 언어로 바꿔 줍니다.
function expandLanguage(model, name, offer) {
  if (!name.includes("제2외국어")) return [name];
  return model.ref.subjects.filter((s) => {
    if (s.group !== "제2외국어/한문" || s.name.includes("한문") || s.name.includes("언어생활")) return false;
    const kind = / 회화$/.test(s.name) ? "회화" : /^심화 /.test(s.name) ? "심화" : / 문화$/.test(s.name) ? "문화" : "";
    const want = name.includes("회화") ? "회화" : name.includes("심화") ? "심화" : name.includes("문화") ? "문화" : "";
    return kind === want && offer.has(s.name);
  }).map((s) => s.name);
}

export function relatedSubjects(model, dept, offer) {
  if (!dept) return [];
  return [...new Set(dept.subjects.flatMap((n) => expandLanguage(model, n, offer)))].filter((n) => model.byName.has(n));
}

const inGroup = (model, group, extra) =>
  model.ref.subjects.filter((s) => s.group === group && s.type !== "공통" && !s.adv && (!extra || extra(s))).map((s) => s.name);

// "제2외국어", "제2외국어/한문", "한문"이라고만 적힌 권장
const languages = (model, text) =>
  inGroup(model, "제2외국어/한문", (s) => (text === "한문" ? s.name.includes("한문") : text.includes("한문") || !s.name.includes("한문")));

/** 대학 표의 한 칸을 "이 중 min과목" 조건으로 바꿉니다. fixed=false 면 대학이 과목 수를 정하지 않은 영역 권장입니다. */
export function requirementsOf(model, target) {
  if (target.reqs) {
    return target.reqs.map((r) => ({
      label: r.label, min: r.min, must: r.must || [], fixed: r.fixed ?? true, level: r.level || "",
      items: r.group ? inGroup(model, r.group, r.types && ((s) => r.types.includes(s.type))) : r.area ? AREA[r.area] : r.lang ? languages(model, r.lang) : r.items,
    }));
  }
  const out = [];
  for (const c of target.cells) {
    if (c.group) out.push({ label: `${c.group} 교과`, min: 1, must: [], fixed: false, items: inGroup(model, c.group) });
    else if (c.etc) {
      const items = c.etc.startsWith("제2외국어") || c.etc === "한문"
        ? languages(model, c.etc)
        : c.etc.startsWith("기술") ? inGroup(model, "기술·가정/정보")
          : [...inGroup(model, "교양"), ...(c.etc.includes("한문") ? inGroup(model, "제2외국어/한문", (s) => s.name.includes("한문")) : [])];
      out.push({ label: c.etc, min: 1, must: [], fixed: false, items });
    } else for (const n of c.items) {
      if (AREA[n]) out.push({ label: `${n} 영역`, min: 1, must: [], fixed: false, items: AREA[n] });
      else if (n === "국어" || n === "영어") out.push({ label: `${n} 교과`, min: 1, must: [], fixed: false, items: inGroup(model, n) });
      else out.push({ label: n, min: 1, must: [], fixed: true, items: [n] });
    }
  }
  return out;
}

export const planned = (plan) => new Set(["1", ...TERMS].flatMap((t) => plan[t] || []));

/** 그 과목을 들을 수 있는 학기. 선택 그룹을 넣은 학기는 그룹을 보고, 넣지 않은 2학년 학기는 시간표를 봅니다. */
export const termsOf = (offer, rules, name) =>
  TERMS.filter((t) => (rules?.[t] ? groupOf(rules[t], name) !== null : offer.open(name).includes(t)));

/** 그 과목을 여는 다른 학기. 2학년 시간표와 선택 그룹을 함께 봅니다. 같은 과목을 두 학기에 여는 학교는 드뭅니다
 *  (네 학기가 다 있는 편제표에서 2학년 과목을 3학년에 또 여는 비율 2.2%, 3학년 1학기 과목을 2학기에 또 여는 비율 18%. 부산은 빼고 셈) */
export const elsewhere = (offer, rules, name, t) =>
  TERMS.filter((x) => x !== t && (groupOf(rules?.[x], name) !== null || offer.terms(name).includes(x)));

/** 그 학기보다 앞에서 배우는 과목: 1학년에 배웠다고 표시한 것, 모두 듣는 과목, 담은 과목 */
export function takenBefore(plan, rules, t, offer) {
  const full = withFixed(plan, rules, offer);
  return new Set(["1", ...TERMS].filter((x) => order[x] < order[t]).flatMap((x) => full[x]));
}

/** 위계가 있는 앞 과목을 앞 학기에 고를 수 있었는데 고르지 않아, 그 학기에 들을 수 없으면 앞 과목의 이름, 아니면 "".
 *  앞 과목이 든 그룹에 자리가 남았으면 아직 고를 수 있고, 앞 과목을 여는지 모르면 1학년에 배웠을 수도 있어서 막지 않습니다. */
export function barrier(model, offer, plan, rules, name, t, trail = []) {
  const taken = takenBefore(plan, rules, t, offer), number = (x, n) => typeof groupOf(rules?.[x], n) === "number";
  return model.needs(name, offer).find((p) => {
    if (!model.byName.has(p) || trail.includes(p) || taken.has(p) || groupOf(rules?.[t], p) !== null || alreadyTaken(model, offer, rules, p)) return false; // 같은 학기에 듣는 것은 막지 않습니다
    const seen = TERMS.filter((x) => order[x] < order[t] && (rules?.[x] ? number(x, p) : offer.terms(p).includes(x)));
    const room = (x) => { if (!rules?.[x]) return true; const [used, max] = usage(plan, rules, x)[groupOf(rules[x], p)]; return used < max; };
    return seen.length > 0 && !seen.some((x) => room(x) && !barrier(model, offer, plan, rules, p, x, [...trail, name]));
  }) || "";
}

/** 시간표가 없는 학기에 넣을 만한 과목을, 다른 학교들의 편제표에서 그 학기에 많이 여는 순서로 나눕니다.
 *  must: 모두 듣게 하는 학교가 많은 과목, usual: 그 학년에 여는 학교가 있는 과목, rare: 거의 열지 않는 과목, hard: 고급 과목 */
export function usualSubjects(model, t) {
  const grade = TERMS.filter((x) => x[0] === t[0]), rate = (s, x, k = 0) => s.often?.[x]?.[k] || 0, most = (s) => Math.max(...grade.map((x) => rate(s, x)));
  const list = model.ref.subjects.filter((s) => s.type !== "공통").sort((a, b) => rate(b, t) - rate(a, t) || most(b) - most(a)), names = (f) => list.filter(f).map((s) => s.name);
  const must = list.filter((s) => rate(s, t, 1) >= 15).sort((a, b) => rate(b, t, 1) - rate(a, t, 1)).map((s) => s.name);
  return { must, usual: names((s) => !s.adv && most(s) && !must.includes(s.name)), rare: names((s) => !s.adv && !most(s)), hard: names((s) => s.adv) };
}

/** items 가운데 그룹의 정원 안에서 함께 들을 수 있는 과목. must를 먼저 넣고, 자리가 없으면 앉은 과목을 다른 자리로 옮겨 봅니다.
 *  spots(과목) = [[자리 이름, 정원], …] */
function together(items, must, spots) {
  const seats = new Map();
  const sit = (n, seen) => spots(n).some(([key, max]) => {
    if (seen.has(key)) return false;
    seen.add(key);
    const now = seats.get(key) || [];
    if (now.length < max) { seats.set(key, [...now, n]); return true; }
    const moved = now.find((other) => sit(other, seen));
    if (moved) seats.set(key, seats.get(key).map((x) => (x === moved ? n : x)));
    return !!moved;
  });
  return [...must, ...items.filter((n) => !must.includes(n))].filter((n) => sit(n, new Set()));
}

/** state: done(내 계획으로 채움) | later(3학년 과목까지 넣어 채움) | open(2학년 과목으로 채울 수 있음) | next(3학년 그룹의 과목까지 넣으면 채울 수 있음) | check(부족, 학교에 확인) */
export function evaluate(model, target, offer, plan, rules = {}) {
  // 그룹을 넣은 학기에 담았지만 어느 그룹에도 없는 과목은 우리 학교 계획에 없는 과목입니다. 채운 것으로 세지 않고 따로 모아(stray) 학교에 확인하라고 알립니다
  const counts = (t) => (plan[t] || []).filter((n) => t === "1" || !rules[t] || groupOf(rules[t], n) !== null);
  const all = planned(plan), mine = new Set(["1", ...TERMS].flatMap(counts)), third = new Set([...counts("3-1"), ...counts("3-2")]);
  // 정원을 넘겨 담은 그룹과 넘친 수. 어느 과목을 뺄지 아직 모르므로, 넘친 만큼은 채운 것으로 세지 않습니다
  const over = new Map(TERMS.flatMap((t) => usage(plan, rules, t).map(([used, max], g) => [`${t}|${g}`, used - max])).filter(([, n]) => n > 0));
  const seat = (n) => { const t = TERMS.find((x) => plan[x]?.includes(n)); return `${t}|${groupOf(rules[t], n)}`; };
  return requirementsOf(model, target).map((r) => {
    const got = r.items.filter((n) => mine.has(n)), open = r.items.filter((n) => termsOf(offer, rules, n).length);
    const enough = (list) => list.length >= r.min && r.must.every((m) => list.includes(m));
    // 그룹의 정원은 지키되, 지금 담은 다른 과목은 바꿀 수 있다고 봅니다
    const spots = (last) => (n) => (plan["1"]?.includes(n) ? [["", Infinity]] : TERMS.filter((t) => order[t] <= order[last]).flatMap((t) => {
      const g = groupOf(rules[t], n);
      if (typeof g === "number") return [[`${t}|${g}`, rules[t].n[g]]];
      return g === "fix" || (!rules[t] && (plan[t]?.includes(n) || offer.open(n).includes(t))) ? [["", Infinity]] : [];
    }));
    const soon = together(r.items, r.must, spots("2-2")), reach = together(r.items, r.must, spots("3-2")); // 2학년까지, 3학년까지 함께 들을 수 있는 과목
    const lack = Math.max(r.min - reach.length, r.must.filter((m) => !reach.includes(m)).length, 0);
    const tight = lack > 0 && enough(r.items.filter((n) => spots("3-2")(n).length)); // 과목은 열리지만 같은 그룹이라 함께 고를 수 없음
    // later: 3학년 과목까지 넣어야 채워지는 조건. 3학년은 시간표가 없어서 실제로 열리는지 확인해야 합니다
    const extra = new Map(over), sure = got.filter((n) => { const k = seat(n), left = extra.get(k); if (left) extra.set(k, left - 1); return !left; });
    const filled = (list) => enough(list) && !r.must.some((m) => over.has(seat(m)));
    const later = filled(sure) && !filled(sure.filter((n) => !third.has(n)));
    return { ...r, got, stray: r.items.filter((n) => all.has(n) && !mine.has(n)), open, lack, tight, over: enough(got) && !filled(sure), together: reach.length, state: later ? "later" : filled(sure) ? "done" : enough(soon) ? "open" : enough(reach) ? "next" : "check" };
  });
}

/** 2학년 시간표에는 없지만 다음 과목이 2학년에 열려서 1학년에 이미 배웠을 만한 과목 */
export function likelyTaken(model, offer, name) {
  if (offer.missing.length || offer.has(name)) return false;
  return model.after(name).some((n) => model.ahead(n).includes(name) && (offer.has(n) || likelyTaken(model, offer, n)));
}

/** 그 학과에 해당하는 모집단위들이 과목마다 얼마나 권장하는지. "8과목 중 3과목"이면 과목마다 3/8씩 셉니다. */
const voteCache = new WeakMap();
function votesFor(model, dept) {
  if (!dept) return {};
  if (!voteCache.has(model)) voteCache.set(model, new Map());
  const cache = voteCache.get(model);
  if (!cache.has(dept.name)) {
    const votes = {}, units = allTargets(model.ref).filter((t) => t.depts?.includes(dept.name));
    for (const t of units) for (const r of requirementsOf(model, t)) {
      if (r.fixed) for (const n of r.items) votes[n] = (votes[n] || 0) + (r.must.includes(n) ? 1 : Math.min(1, r.min / r.items.length));
    }
    for (const n of Object.keys(votes)) votes[n] = Math.round(votes[n] * 100) / 100;
    cache.set(dept.name, votes);
  }
  return cache.get(dept.name);
}

/** 올해 1학년이 배우는 과목이나 likelyTaken이라도, 학생이 학기 그룹에 직접 넣은 과목은 그 학기에 배우는 것으로 봅니다. */
const inRules = (rules, name) => TERMS.some((t) => groupOf(rules?.[t], name) !== null);
const alreadyTaken = (model, offer, rules, name) => (offer.first.has(name) || likelyTaken(model, offer, name)) && !inRules(rules, name);

export function recommend(model, { offer, dept, targets = [], rules = {} }) {
  const map = new Map();
  const add = (name, score, reason) => {
    if (!model.byName.has(name)) return;
    const cur = map.get(name) || { name, score: 0, reasons: [] };
    cur.score += score;
    if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    map.set(name, cur);
  };
  // 시간표에 있거나 선택 그룹에 넣은 과목 (3학년은 시간표가 없어서 그룹으로만 알 수 있습니다)
  const has = (n) => offer.has(n) || TERMS.some((t) => groupOf(rules[t], n) !== null);
  const related = new Set(relatedSubjects(model, dept, { has }));
  for (const n of related) add(n, 3, `${dept.name} 관련 과목`);
  const reqs = targets.flatMap((t) => requirementsOf(model, t).map((r) => [t.name, r]));
  for (const [univ, r] of reqs) {
    if (!r.fixed) continue;
    const full = r.level === "권장" ? 5 : 8; // 핵심/권장을 나눈 대학은 권장과목을 조금 약하게
    if (r.min >= r.items.length) for (const n of r.items) add(n, full, `${univ} 권장: ${n}`);
    else {
      for (const n of r.must) add(n, 8, `${univ} 권장: ${n} 포함`);
      const pool = r.items.filter((n) => !r.must.includes(n) && (r.items.length <= 12 || has(n))); // 고를 과목이 많은 조건은 우리 학교가 여는 과목만 봅니다
      const rank = (n) => (related.has(n) ? 2 : 0) + (has(n) ? 1 : 0);
      // 조건을 채울 만큼만 강하게, 나머지는 약하게 추천
      pool.sort((a, b) => rank(b) - rank(a)).forEach((n, i) => add(n, i < r.min - r.must.length ? 6 : 1, `${univ} 권장: ${r.label}`));
    }
  }
  // 영역만 권장한 경우 과목을 특정하지 않으므로, 이미 관련 있는 과목에만 이유를 덧붙입니다. 대학을 고른 순서에 따라 달라지지 않게 맨 나중에 봅니다
  for (const [univ, r] of reqs) if (!r.fixed) for (const n of r.items) if (map.has(n)) add(n, 1, `${univ} 권장: ${r.label}`);
  // 앞 단계 과목 끌어오기
  const queue = [...map.values()].filter((x) => x.score >= 3).map((x) => x.name);
  const seen = new Set(queue);
  while (queue.length) {
    const n = queue.shift();
    for (const p of model.ahead(n)) {
      if (!model.byName.has(p) || alreadyTaken(model, offer, rules, p)) continue;
      const strong = map.get(n).score >= 8 ? 5 : 1;
      add(p, strong, `「${n}」의 앞 단계`);
      if (!seen.has(p)) { seen.add(p); queue.push(p); }
    }
  }
  // 관련 과목의 고급 과목은 후보로만 쓰도록 약하게. 수학은 미적분Ⅱ나 기하까지 듣는 진로일 때만 권합니다.
  const strong = (n) => (map.get(n)?.score || 0) >= 3;
  for (const s of model.ref.subjects) {
    if (!s.adv || (s.group === "수학" && !strong("미적분Ⅱ") && !strong("기하"))) continue;
    const p = model.before(s.name).find(strong);
    if (p) add(s.name, 2, `「${p}」의 고급 과목`);
  }
  // 점수가 같으면 그 학과 모집단위들이 많이 권장하는 과목, 그다음은 관련 과목이 많은 교과를 먼저
  const votes = votesFor(model, dept);
  const weight = {};
  for (const n of related) { const g = model.byName.get(n).group; weight[g] = (weight[g] || 0) + 1; }
  return [...map.values()]
    .filter((x) => !alreadyTaken(model, offer, rules, x.name))
    .map((x) => ({ ...x, subject: model.byName.get(x.name), terms: offer.terms(x.name) }))
    .map((x) => ({ ...x, votes: votes[x.name] || 0, weight: weight[x.subject.group] || 0 }))
    .sort((a, b) => b.score - a.score || b.votes - a.votes || b.weight - a.weight || model.ref.subjects.indexOf(a.subject) - model.ref.subjects.indexOf(b.subject));
}

const order = Object.fromEntries([["1", -1], ...TERMS.map((t, i) => [t, i])]);
const placeOf = (plan, name) => TERMS.find((t) => (plan[t] || []).includes(name));

// ---------- 학교의 선택 그룹 ----------
// rules = { "2-1": { n: [2, 3], set: { 과목: 그룹 번호 | "fix"(모두 듣는 과목) } } }
// 나이스 시간표에는 "몇 과목을 고르는지"가 없어서 학생이 넣습니다. 넣지 않은 학기는 어림하지 않고 비워 둡니다.
export const LETTERS = "ABCDEFGHIJ", MAX_GROUPS = LETTERS.length; // 학교 편제표 가운데 한 학기에 9묶음인 곳이 있습니다. scripts/plan_names.py와 같게
export const groupOf = (rule, name) => rule?.set[name] ?? null; // null: 어느 그룹에도 넣지 않은 과목
export const fixedIn = (rules, t) => Object.entries(rules?.[t]?.set || {}).filter((e) => e[1] === "fix").map((e) => e[0]);
/** 1학년에 이미 배웠다고 표시한 과목. rules["1"]에 "모두 듣는 과목"처럼 저장합니다.
 *  offer를 주면 올해 1학년의 모든 반이 배우는 과목도 더합니다. 이것은 자료에서 오므로 저장하지 않습니다. */
export const learned = (rules, offer) => [...new Set([...fixedIn(rules, "1"), ...[...(offer?.first || [])].filter((n) => !inRules(rules, n))])];
export const members = (rule, g) => Object.keys(rule.set).filter((n) => rule.set[n] === g);

/** "A그룹(수학)"처럼, 한 교과로만 된 그룹에는 교과 이름을 붙입니다. */
export function groupName(model, rule, g) {
  const kinds = new Set(members(rule, g).map((n) => model.byName.get(n)?.group));
  return `${LETTERS[g]}그룹${kinds.size === 1 ? `(${[...kinds][0]})` : ""}`;
}

/** 교육청에 올라온 학교 편성표(assets/data/plans.json)를 선택 그룹으로 바꿉니다.
 *  swap: 반마다 학기가 바뀌는 두 과목, note: 학교가 표 옆에 적은 고르는 조건, lack: 비워 둔 학기, why: 비워 둔 학기의 까닭,
 *  drafts: 비워 둔 학기에 원본에 적힌 대로의 그룹(고르는 수를 모르면 null), care: 채웠지만 조심해서 볼 학기, whole: 그 해의 표를 통째로 쓰지 못한 까닭 */
export function planRules(model, plan) {
  const name = (i) => model.all[i].name;
  const table = ([fixed, ...groups]) => ({ n: groups.map((g) => g[0] || null), set: Object.fromEntries([...fixed.map((i) => [name(i), "fix"]), ...groups.flatMap((g, k) => g.slice(1).map((i) => [name(i), k]))]) });
  const each = (from, make) => Object.fromEntries(Object.entries(from).filter(([t]) => t).map(([t, x]) => [t, make(x)]).filter((x) => x[1]));
  const rules = each(plan.t, table), gap = plan.x || {}, lack = TERMS.filter((t) => t[0] !== "1" && !rules[t]);
  return { rules, file: plan.f, many: !!plan.many, note: plan.note || "", swap: (plan.swap || []).map((x) => x.map(name)), lack, care: plan.w || {},
    whole: gap[""]?.[0] || "", why: each(gap, (x) => x[0]), drafts: each(gap, (x) => (x.length > 1 ? table(x.slice(1)) : null)) };
}

/** 두 학기 그룹이 같은지. 그룹 순서까지 같아야 같은 것으로 봅니다. */
export const sameRule = (a, b) => !!a && !!b && a.n.join() === b.n.join() && Object.keys(a.set).length === Object.keys(b.set).length && Object.entries(a.set).every(([n, g]) => b.set[n] === g);

/** 지금 그룹이 어느 입학 연도의 편성표와 같은지. 같은 학기가 하나도 없으면 null. picked: 불러올 때 고른 해 (예전 주소에는 없음)
 *  years: 두 해의 표가 같으면 둘 다, same: 표 그대로인 학기, left: 고쳤거나 지워서 표와 달라진 학기
 *  따로 기록하지 않고 견주어 보므로, 그룹을 고친 학기는 저절로 편성표가 아닌 것이 됩니다. */
export function planNow(model, years, rules, picked = "") {
  const past = new Set(learned(rules));
  const all = Object.entries(years || {}).map(([year, plan]) => {
    const p = planRules(model, plan), mine = TERMS.filter((t) => p.rules[t]), same = mine.filter((t) => sameRule(rules[t], p.rules[t]));
    return { ...p, year, same, left: mine.filter((t) => !same.includes(t)), known: learned(p.rules).every((n) => past.has(n)) };
  }).sort((a, b) => b.same.length - a.same.length || a.left.length - b.left.length || b.known - a.known);
  const best = all.find((p) => p.year === picked && p.same.length) || all[0];
  if (!best?.same.length) return null;
  // 고른 해를 알면 그 해입니다. 표가 아예 같은 다른 해도 함께 적습니다
  const told = (p) => JSON.stringify([learned(p.rules).sort(), p.note]); // 1학년에 배우는 과목이나 학교가 적은 조건이 다르면 따로 고르게 합니다
  const twin = (p) => told(p) === told(best) && TERMS.every((t) => (p.rules[t] && best.rules[t] ? sameRule(p.rules[t], best.rules[t]) : !p.rules[t] && !best.rules[t]));
  if (best.year === picked) return { ...best, years: all.filter(twin).map((p) => p.year).sort() };
  // 모르면 지금 그룹으로 구별되지 않는 해를 모두 적고, 해마다 다른 안내는 적지 않습니다
  const tied = all.filter((p) => p.same.join() === best.same.join() && p.left.length === best.left.length && p.known === best.known);
  const shared = (key, none) => (tied.every((p) => JSON.stringify(p[key]) === JSON.stringify(best[key])) ? best[key] : none);
  return { ...best, note: shared("note", ""), swap: shared("swap", []), lack: shared("lack", []), why: shared("why", {}), drafts: shared("drafts", {}), care: shared("care", {}), years: tied.map((p) => p.year).sort() };
}

/** 고른 입학 연도의 편성표로 그룹을 바꿉니다. 표에 없는 학기는 직접 만든 그룹을 남기고, 다른 해의 표에서 온 그룹은 지웁니다. */
export function usePlan(model, years, year, rules, picked = "") {
  const all = Object.fromEntries(Object.entries(years).map(([y, plan]) => [y, planRules(model, plan).rules])), fresh = all[year], old = Object.values(all);
  const out = Object.fromEntries(TERMS.map((t) => [t, fresh[t] || (old.some((r) => sameRule(rules[t], r[t])) ? null : rules[t])]).filter((x) => x[1]));
  // 앞서 불러온 해의 1학년 과목은 지우고, 직접 표시한 것만 남깁니다. 학기를 모두 고쳐 표를 알아볼 수 없어도 고른 해(picked)는 압니다
  const given = [all[picked], planNow(model, years, rules, picked)?.rules].flatMap((r) => (r ? learned(r) : [])), past = new Set([...learned(rules).filter((n) => !given.includes(n)), ...learned(fresh)]);
  return past.size ? { 1: { n: [], set: Object.fromEntries([...past].map((n) => [n, "fix"])) }, ...out } : out;
}

/** 저장하기 전에 볼 것. 그룹마다 문제를 한 문장으로 돌려줍니다. */
export function checkRule(rule) {
  return rule.n.map((n, g) => {
    const size = members(rule, g).length;
    if (!size) return "과목을 넣어 주세요.";
    if (!Number.isInteger(n) || n < 1) return "몇 과목을 고르는지 숫자를 눌러 주세요.";
    return n > size ? `과목이 ${size}개뿐이라 ${n}과목을 고를 수 없어요.` : "";
  });
}

/** 저장해 둔 그룹에서 지금 자료에 없는 과목을 빼고 lost에 적습니다. 남은 것으로 고르는 수가 맞지 않으면 null */
export function soundRule(model, rule, lost = []) {
  const set = {};
  for (const [n, g] of Object.entries(rule.set)) if (model.byName.has(n)) set[n] = g; else lost.push(n);
  const out = { ...rule, set };
  return out.n.length > MAX_GROUPS || checkRule(out).some(Boolean) || !Object.keys(set).length ? null : out;
}

/** 교과(군)별 필수 이수 학점 (교육부 고시 제2022-33호 고등학교 학점 배당 기준). 셋째 값은 자율고의 기준입니다 */
const NEED = [["국어", 8], ["수학", 8], ["영어", 8], ["사회", 14], ["과학", 10], ["체육", 10], ["예술", 10, 5], ["기술·가정/정보/제2외국어/한문/교양", 16, 12]];
const TOTAL = 174, CORE = 81; // 교과 이수 학점과, 국어·수학·영어를 더해 넘지 않아야 하는 학점. 174학점을 넘게 들으면 넘은 학점의 절반까지 더 들을 수 있습니다

/** 학교가 정한 과목과 고른 과목의 학점을 교과(군)별로 더해 필수 이수 학점과 견줍니다. table은 plans.json의 한 해치 편제표입니다. 학점이 하나도 없으면 null
 *  확실히 들을 과목만 셉니다. 아래는 빼고, 그 때문에 판정이 달라질 수 있으면 단정하지 않습니다
 *    crowd: 정한 수보다 많이 담은 그룹 (어느 과목을 뺄지 모름) / stray: 담았지만 그 학기 그룹에 없는 과목 / unknown: 학점을 모르는 과목 / blank: 그룹이 없거나 꺼 둔 학기 / open.dim: 학점이 적혀 있지 않은 빈자리
 *  교과의 state: done 채움 / open 빈자리에서 채울 수 있음 / hold 넘친 그룹을 정리해야 앎 / swap 고른 과목을 바꿔야 함 / school 이 학교 편제로는 다 채울 수 없음(기준이 다른 학교일 수 있음) / check 모르는 것이 있어 학교에 확인 */
export function credits(model, plan, rules, offer, table) {
  if (!table?.c) return null;
  const common = table.c["0"], zero = () => Array(9).fill(0), add = (list) => list.reduce((a, b) => a + b, 0), isGym = 5;
  const sums = zero().map((_, i) => common?.[i] || 0), limit = [...sums], room = zero(), held = zero(), end = { low: 0, high: 0 }; // end: 빈자리와 넘친 그룹을 정리했을 때 더해질 학점
  const unknown = new Set(), stray = [], blank = [], crowd = [], gym = new Set(), gymLeft = new Set(), open = { seats: 0, low: 0, high: 0, dim: 0 };
  let blur = false, coreHeld = 0;
  const price = (t) => {
    const [base, ...rest] = table.c[t] || [0], odd = new Map(rest.flatMap(([c, ...list]) => list.map((i) => [i, c])));
    return new Map((table.t[t] || []).flatMap((g, k) => (k ? g.slice(1) : g)).map((i) => [model.all[i].name, odd.get(i) ?? base]));
  };
  const put = (n, c, t) => {
    if (!c) return unknown.add(n);
    sums[model.area(n)] += c;
    if (t && model.area(n) === isGym) gym.add(t);
  };
  const best = (list, k, a) => add(list.filter((x) => a === undefined || a(x.a)).map((x) => x.c).sort((x, y) => y - x).slice(0, k)), least = (list, k) => add(list.map((x) => x.c).sort((x, y) => x - y).slice(0, k)), is = (a) => (x) => x === a, core3 = (a) => a < 3;
  if (common) { // 1학년에 다 같이 배우는 과목. 이용자가 지운 과목은 빼고, "1학년에 배웠어요"로 더한 과목은 학점을 모릅니다
    const cost = price("1"), kept = fixedIn(rules, "1");
    for (const n of kept) { put(n, cost.get(n)); limit[model.area(n)] += cost.get(n) || 0; }
    if ([...cost.keys()].every((n) => model.area(n) !== isGym || kept.includes(n))) ["1-1", "1-2"].forEach((t, i) => { if (common[9] & (i + 1)) gym.add(t); });
  }
  for (const t of TERMS) {
    const first = t[0] === "1", rule = rules[t], mine = plan[t] || [], cost = price(t);
    if (!rule) {
      if (!first || table.t[t]) blank.push(t);
      for (const n of mine) put(n, cost.get(n), t);
      continue;
    }
    if (!first || common) for (const n of fixedIn(rules, t)) { put(n, cost.get(n), t); limit[model.area(n)] += cost.get(n) || 0; }
    stray.push(...mine.filter((n) => groupOf(rule, n) === null));
    rule.n.forEach((max, g) => {
      const all = members(rule, g).map((n) => ({ n, c: cost.get(n) || 0, a: model.area(n) })), here = all.filter((x) => mine.includes(x.n)), rest = all.filter((x) => !mine.includes(x.n)), k = max - here.length;
      for (let a = 0; a < 9; a++) limit[a] += best(all, max, is(a));
      if (k < 0) {
        crowd.push({ t, names: here.map((x) => x.n), max });
        blur ||= here.some((x) => !x.c);
        end.low += least(here, max); end.high += best(here, max);
        coreHeld += best(here, max, core3);
        for (let a = 0; a < 9; a++) held[a] += best(here, max, is(a));
        if (here.some((x) => x.a === isGym)) gymLeft.add(t);
        return;
      }
      for (const x of here) put(x.n, x.c, t);
      if (!k) return;
      open.seats += k;
      if (rest.some((x) => !x.c)) { open.dim += k; return; }
      open.low += least(rest, k); open.high += best(rest, k);
      for (let a = 0; a < 9; a++) room[a] += best(rest, k, is(a));
      if (rest.some((x) => x.a === isGym)) gymLeft.add(t);
    });
  }
  end.low += open.low; end.high += open.high;
  const sure = !!common && !blank.length && !unknown.size && !open.dim && !blur, total = add(sums), core = sums[0] + sums[1] + sums[2];
  const cap = CORE + Math.max(total + end.low - TOTAL, 0) / 2, most = CORE + Math.max(total + end.high - TOTAL, 0) / 2; // 빈자리를 모두 채웠을 때의 합계로 봅니다
  const rows = NEED.map(([name, all, own], i) => {
    const need = (offer.kind === "자율고" && own) || all, lack = Math.max(need - sums[i], 0);
    const state = !lack ? "done" : room[i] >= lack ? "open" : room[i] + held[i] >= lack ? "hold" : !sure || sums[8] ? "check" : limit[i] < need ? "school" : "swap";
    return { name, need, got: sums[i], lack, limit: limit[i], state };
  });
  const gyms = gym.size + [...gymLeft].filter((t) => !gym.has(t)).length;
  return {
    rows, total, need: TOTAL, end: [total + end.low, total + end.high], totalState: total >= TOTAL ? "done" : !sure || total + end.high < TOTAL ? "check" : crowd.length ? "hold" : "open",
    core, cap, over: Math.max(core - most, 0), coreState: sure && core > most ? "over" : crowd.length && core + coreHeld > cap ? "hold" : !sure || core + sums[8] > cap ? "check" : "done",
    must: add(rows.map((r) => r.need)), filled: add(rows.map((r) => Math.min(r.got, r.need))),
    gym: gym.size, gymState: gym.size >= 6 ? "done" : gyms >= 6 ? "open" : "check", open, crowd, stray, other: sums[8], unknown: [...unknown], blank, one: !!common, sure,
  };
}

/** 챗봇에 묻는 글에 넣을 학점 요약. 다시 계산하지 않아도 되게 기준과 함께 적습니다 */
export function creditText({ rows, total, need, must, filled, core, cap, over, coreState, gym, open, crowd, stray, unknown, blank, one, other }) {
  const out = [...(one ? [] : ["1학년 과목의 학점"]), ...blank.map((t) => TERM_LABEL[t]), ...unknown], told = { over: `, ${over}학점 넘음`, hold: ", 넘친 그룹을 정리해야 알 수 있음", check: ", 모르는 학점이 있어 확인 필요" }[coreState] || "";
  return [`교과별(괄호는 필수): ${rows.map((r) => `${r.name} ${r.got}(${r.need})`).join(", ")}`, `필수 학점은 ${must} 가운데 ${filled}을 채웠어요`, `교과 합계 ${total}(${need} 이상), 국어·수학·영어 합계 ${core}(${cap} 이하${told}), 체육 ${gym}학기(6학기)`,
    ...(open.seats ? [`아직 고르지 않은 자리 ${open.seats}개${open.dim ? `(${open.dim}개는 학점을 모름)` : `(${open.low === open.high ? open.low : `${open.low}~${open.high}`}학점)`}`] : []),
    ...crowd.map((x) => `정한 수보다 많이 담아 세지 않은 그룹: ${TERM_LABEL[x.t]} ${x.names.join(", ")} (이 가운데 ${x.max}과목만 들을 수 있음)`), ...(stray.length ? [`그룹에 없어서 세지 않은 과목: ${stray.join(", ")}`] : []),
    ...(other ? [`어느 교과인지 모르는 ${other}학점은 합계에만 더했어요`] : []), ...(out.length ? [`학점을 확인하지 못해 빼고 센 것: ${out.join(", ")}`] : [])];
}

/** 내 계획에 "모두 듣는 과목"을 더한 것. 대학 조건과 순서를 따질 때 씁니다. */
export const withFixed = (plan, rules, offer) =>
  Object.fromEntries([["1", learned(rules, offer)], ...TERMS.map((t) => [t, [...new Set([...fixedIn(rules, t), ...(plan[t] || [])])]])]);

/** 이 학교에서 앞 과목(p)을 먼저 듣고 그다음 학기에 뒤 과목(n)을 들을 수 있는지. terms: 과목이 열리는 학기 */
const orderly = (terms, p, n) => terms(p).some((a) => terms(n).some((b) => order[b] > order[a]));
/** 선택 그룹에 그 과목이 있는 학기 (모두 듣는 과목 포함). 시간표만 있는 학기는 세지 않습니다 */
const inGroups = (rules) => (n) => TERMS.filter((t) => groupOf(rules[t], n) !== null);

/** 그룹별로 [담은 수, 골라야 하는 수] */
export function usage(plan, rules, t) {
  const rule = rules?.[t];
  return (rule?.n || []).map((n, g) => [(plan[t] || []).filter((x) => groupOf(rule, x) === g).length, n]);
}

const even = (a, b) => a.score === b.score && a.votes === b.votes && a.weight === b.weight;

/** 담아 볼 순서들. 들을 수 있는 학기가 적은 과목부터 보고, 다섯 과목까지는 모든 순서를 봅니다.
 *  더 많으면 모두 볼 수 없어서, 방금 밀려난 과목(left)을 맨 앞으로 옮겨 가며 다시 담아 봅니다 */
function* orders(list, room, left) {
  let way = [...list].sort((a, b) => room(a) - room(b));
  yield way;
  const mix = function* (rest, done) { if (!rest.length) yield done; for (const x of rest) yield* mix(rest.filter((y) => y !== x), [...done, x]); };
  if (list.length <= 5) yield* mix(way, []);
  else for (let i = 0; i < 2 * list.length; i++) yield way = [...left(), ...way.filter((r) => !left().includes(r))];
}

/** 추천을 그룹마다 정한 수만큼 담습니다. 그룹을 넣지 않은 학기는 비워 두고, 이미 담은 과목(plan)은 건드리지 않습니다.
 *  past: 꺼 둔 학기에 골라 둔 것 { plan, rules }. 거기에는 담지 않고, 앞 과목을 배웠는지 볼 때만 씁니다 */
export function autoFill(model, recs, offer, plan, rules = {}, past = {}) {
  let next = Object.fromEntries(TERMS.map((t) => [t, [...(plan[t] || [])]]));
  const pick = new Map(recs.map((r) => [r.name, r])), mine = planned(plan), all = { ...past.rules, ...rules };
  const at = (n) => ["1", ...TERMS].find((t) => next[t]?.includes(n) || past.plan?.[t]?.includes(n) || fixedIn(all, t).includes(n));
  const inGroup = (n, from = rules) => TERMS.filter((t) => typeof groupOf(from[t], n) === "number");
  const shut = new Set(); // 동점이라 비워 둔 그룹. 덜 관련 있는 과목이 그 자리를 채우지 않게 합니다
  const key = (t, n) => `${t}|${groupOf(rules[t], n)}`, full = (k) => { const [t, g] = k.split("|"), [used, max] = usage(next, rules, t)[g]; return used >= max; };
  const room = (t, n) => !shut.has(key(t, n)) && !full(key(t, n));
  const copy = () => Object.fromEntries(TERMS.map((t) => [t, [...next[t]]]));
  /** n을 t에 담을 수 있게, t와 같거나 늦은 학기에 있는 앞 과목을 더 앞 학기로 옮깁니다. 앞 학기에 열지 않거나 모두 듣는 과목이면 같은 학기까지는 그대로 둡니다.
   *  다만 꼭 먼저 배워야 하는 과목은, 순서대로 들을 수 있는 학기가 있으면(뒤 학기의 자리가 찼을 뿐이면) 같은 학기에 담지 않습니다.
   *  앞 학기에도 여는데 자리가 없거나 직접 담은 과목이면 옮기지 않습니다. 그때는 n을 t에 담지 않습니다 */
  const pull = (n, t) => {
    const undo = next;
    next = copy();
    for (const p of model.ahead(n)) {
      const now = at(p);
      if (!now || order[now] < order[t]) continue;
      const early = inGroup(p, all).filter((x) => order[x] < order[t]).reverse();
      if (now === t && (!next[t].includes(p) || !early.length)) {
        if (!model.needs(n, offer).includes(p) || !orderly(inGroups(all), p, n)) continue;
        next = undo;
        return false;
      }
      const x = next[now]?.includes(p) && !mine.has(p) && early.find((x) => rules[x] && room(x, p) && model.ahead(p).every((q) => !at(q) || order[at(q)] <= order[x]));
      if (!x) { next = undo; return false; }
      next[now] = next[now].filter((y) => y !== p);
      next[x].push(p);
    }
    return true;
  };
  const place = (r, trail) => {
    if (at(r.name)) return true;
    if (trail.includes(r.name) || r.subject.adv) return false;
    const undo = next;
    next = copy();
    const fail = () => { next = undo; return false; };
    let floor = 0;
    for (const p of model.ahead(r.name)) {
      if (!model.byName.has(p) || alreadyTaken(model, offer, all, p)) continue;
      if (at(p) || (pick.has(p) && place(pick.get(p), [...trail, r.name]))) floor = Math.max(floor, order[at(p)] + 1);
      // 앞 과목이 든 그룹이 다 찼으면 이 과목도 담지 않습니다. 앞 과목을 그룹에 넣지 않았으면 알 수 없으니 막지 않습니다.
      else if (inGroup(p, all).length) return fail();
    }
    // 앞 과목 다음 학기에 열리면 그 학기에, 아니면 앞 과목을 더 앞으로 옮길 수 있는 학기에 담습니다 (전주고는 미적분Ⅰ을 2-1과 3-2에, 미적분Ⅱ를 2-2에만 엽니다)
    const terms = inGroup(r.name).filter((x) => room(x, r.name));
    const t = terms.find((x) => order[x] >= floor) || terms.filter((x) => order[x] < floor).reverse().find((x) => pull(r.name, x));
    if (!t) return fail();
    next[t].push(r.name);
    return true;
  };
  /** 그 과목을 담는 데 필요한 자리: 제 그룹과, 아직 담지 않은 앞 과목의 그룹 */
  const wants = (n, trail = []) => [...inGroup(n).map((t) => key(t, n)), ...model.ahead(n).filter((p) => !trail.includes(p) && !at(p)).flatMap((p) => wants(p, [...trail, n]))];
  /** 추천 정도가 같은 과목들을 함께 담습니다. 다 들어가지 않으면 아무거나 고르지 않고, 서로 다투는 자리를 비워 둡니다. (candidates가 후보로 보여 줍니다) */
  const fillBlock = (block) => {
    const start = next, wait = [];
    for (;;) {
      const able = block.filter((r) => { next = start; return !at(r.name) && place(r, []); }); // 혼자라면 담기는 과목
      let best = [], left = [];
      for (const way of orders(able, (r) => inGroup(r.name).length, () => left)) {
        next = start;
        left = way.filter((r) => !place(r, []));
        if (!left.length) break;
        if (best.length && left.length < best[0].left.length) best = [];
        if (!best.length || left.length === best[0].left.length) best.push({ plan: next, left });
      }
      if (!left.length) break;
      // 가장 많이 담았을 때도 밀려난 과목이 필요로 하는 자리 가운데, 동점인 과목이 채운 그룹이 다투는 자리입니다
      const fought = new Set(best.flatMap(({ plan, left }) => { next = plan; return left.flatMap((r) => wants(r.name)).filter(full); }));
      next = start;
      for (const k of fought) if (shut.has(k) || full(k)) fought.delete(k);
      if (!fought.size) { next = best[0].plan; break; }
      // 이 자리가 없으면 담지 못하는 과목은, 학생이 고른 뒤에 앉을 자리도 남겨 둡니다
      const spot = new Map(able.map((r) => { next = start; place(r, []); return [r, key(at(r.name), r.name)]; }));
      for (const k of fought) shut.add(k);
      for (const [r, k] of spot) { next = start; if (!place(r, [])) wait.push(k); }
    }
    for (const k of wait) shut.add(k);
  };
  const queue = recs.filter((r) => !r.subject.adv); // 고급 과목은 어려워서 늘 후보로만 보여 줍니다
  for (let i = 0, j; i < queue.length; i = j) {
    for (j = i + 1; j < queue.length && even(queue[i], queue[j]);) j++;
    fillBlock(queue.slice(i, j));
  }
  return next;
}

/** 추천으로 다 차지 않는 그룹에서, 추천이 가장 많은 교과의 과목을 후보로 고릅니다. 담지는 않습니다.
 *  wait: 앞 학기 과목을 먼저 골라야 후보가 생기는 그룹 */
export function candidates(model, recs, offer, next, rules = {}, past = {}) {
  const weight = {}, all = { ...past.rules, ...rules }, whole = withFixed({ ...next, ...past.plan }, all, offer), done = planned(whole);
  for (const r of recs) if (r.score >= 3) weight[r.subject.group] = (weight[r.subject.group] || 0) + 1;
  const grouped = (n) => TERMS.some((t) => typeof groupOf(all[t], n) === "number");
  const ready = (n) => model.ahead(n).every((p) => !model.byName.has(p) || done.has(p) || alreadyTaken(model, offer, all, p) || !grouped(p));
  return Object.fromEntries(TERMS.map((t) => [t, usage(next, rules, t).map(([used, max], g) => {
    if (used >= max) return { list: [], wait: false };
    const left = members(rules[t], g).filter((n) => !done.has(n)), kind = (n) => weight[model.byName.get(n).group] || 0;
    // 꼭 먼저 배워야 하는 과목이 같은 학기에 있고, 이 과목을 뒤 학기에 들을 수 있으면 이 학기의 후보로 권하지 않습니다
    const early = (n) => model.needs(n, offer).some((p) => whole[t].includes(p) && orderly(inGroups(all), p, n));
    const best = Math.max(0, ...left.map(kind)), pool = left.filter((n) => ready(n) && !early(n));
    // 추천 정도가 같아서 하나로 정하지 못한 과목이 있으면 그 과목들을
    const strong = recs.filter((r) => r.score >= 3 && pool.includes(r.name));
    if (strong.length > max - used) return { list: strong.filter((r) => even(r, strong[0])).map((r) => r.name), wait: false };
    const list = best ? pool.filter((n) => kind(n) === best) : [];
    const known = list.filter((n) => recs.some((r) => r.name === n)); // 이유가 있는 과목으로 충분하면 그것만
    return { list: known.length > max - used ? known : list, wait: !list.length && left.some((n) => best && kind(n) === best && !ready(n)) };
  })]));
}

/** 학과를 바꿀 때 전에 고른 대학을 정리합니다. 같은 대학에 맞는 모집단위가 있으면 바꾸고, 없으면 뺍니다. */
export const fits = (target, dept) =>
  !dept || serves(target, dept.name) || !!target.areas?.includes(dept.area) || !!target.areas?.includes("전체");
export function moveTargets(all, ids, dept) {
  const out = [], swapped = [], dropped = [];
  for (const id of ids) {
    const t = all.find((x) => x.id === id);
    if (!t) continue;
    if (fits(t, dept)) { out.push(id); continue; }
    const same = all.filter((x) => x.univ === t.univ);
    const to = same.find((x) => serves(x, dept.name)) || same.find((x) => fits(x, dept));
    if (to && !out.includes(to.id) && !ids.includes(to.id)) { out.push(to.id); swapped.push([t.name, to.name]); } else dropped.push(t.name);
  }
  return { ids: out, swapped, dropped };
}

/** 추천으로 담았던 과목만 뺍니다. 직접 담은 과목은 남습니다. */
export function dropAuto(plan, auto) {
  const gone = new Set(auto);
  return Object.fromEntries(TERMS.map((t) => [t, (plan[t] || []).filter((n) => !gone.has(n))]));
}

/** 「과목」 뒤에 받침에 맞는 조사를 붙입니다. josa("물리학", "을/를") → 「물리학」을 */
export function josa(word, pair) {
  const [withEnd, without] = pair.split("/");
  const last = word.at(-1), code = last.charCodeAt(0) - 0xac00;
  const end = code >= 0 && code < 11172 ? code % 28 > 0 : "Ⅰ1".includes(last); // Ⅰ=일, Ⅱ=이
  return `「${word}」${end ? withEnd : without}`;
}

/** past: 꺼 둔 학기에 골라 둔 것 { plan, rules }. 앞 과목을 배웠는지 볼 때만 씁니다 */
export function warnings(model, plan, offer, rules = {}, past = {}) {
  const out = [], asked = new Set();
  for (const t of TERMS) {
    const rule = rules?.[t];
    if (!rule) continue;
    usage(plan, rules, t).forEach(([used, max], g) => {
      if (used > max) out.push({ text: `${TERM_LABEL[t]} ${groupName(model, rule, g)}에서는 ${max}과목을 고르는데 ${used}과목을 담았어요. ${used - max}과목을 빼 주세요.` });
    });
    for (const n of plan[t] || []) if (groupOf(rule, n) === null) out.push({ name: n, text: `${TERM_LABEL[t]}에 담은 ${josa(n, "은/는")} 어느 그룹에도 들어 있지 않아요.` });
  }
  const mine = withFixed(plan, rules, offer);
  rules = { ...past.rules, ...rules };
  plan = withFixed({ ...plan, ...past.plan }, rules, offer);
  /** 먼저 배우는 p와 n이 같은 학기인데 이 학교에서는 그럴 수밖에 없으면 까닭을 덧붙입니다. 뒤 학기 그룹을 다 알고, 둘 다 학교가 정한 과목은 아닐 때만.
   *  실선 순서는 순서대로 들을 수 있는 학기가 없을 때, 점선 순서는 n 다음 과목까지 들으려면 그럴 수밖에 없을 때입니다 */
  const only = (p, n, t) => {
    const when = (x) => termsOf(offer, rules, x), later = (a, b) => order[b] > order[a], set = fixedIn(rules, t);
    if ((set.includes(p) && set.includes(n)) || !TERMS.every((x) => rules[x] || !later(t, x))) return "";
    if (model.needs(n, offer).includes(p)) return orderly(when, p, n) ? "" : ` 우리 학교에는 ${josa(p, "을/를")} 먼저 배우고 ${josa(n, "을/를")} 들을 수 있는 학기가 없어요. 함께 들을 수 있는지 학교에 확인해 주세요.`;
    const d = model.after(n).find((d) => { const to = placeOf(plan, d); return to && later(t, to) && model.needs(d, offer).includes(n) && !when(p).some((a) => when(n).some((b) => later(a, b) && when(d).some((c) => later(b, c)))); });
    return d ? ` ${josa(d, "을/를")} 들으려면 이렇게 들어야 해요. 함께 들을 수 있는지 학교에 확인해 주세요.` : "";
  };
  for (const t of TERMS) for (const n of mine[t] || []) {
    // 위계가 있고 앞 학기에 고를 수 있던 앞 과목일 때만 고른 자리에 바로 띄웁니다(term, brief). 학교가 같은 학기에 열거나 열지 않아서 생긴 것과 점선 순서는 아래 목록에만 적습니다.
    // unsure: 앞 과목을 여는 학기에 그룹을 아직 넣지 않아서, 고르지 않은 것인지 알 수 없음
    const must = (p) => model.needs(n, offer).includes(p), first = (p) => (must(p) ? "먼저 배워야 하는" : "보통 먼저 배우는");
    const inline = (p, text) => {
      const seen = !must(p) ? [] : TERMS.filter((x) => order[x] < order[t] && (rules?.[x] ? typeof groupOf(rules[x], p) === "number" : offer.terms(p).includes(x)));
      return seen.length ? { term: t, brief: text, unsure: !seen.some((x) => rules?.[x]) } : {};
    };
    for (const p of model.ahead(n)) {
      if (!model.byName.has(p) || plan["1"].includes(p)) continue;
      const at = placeOf(plan, p);
      if (!at && alreadyTaken(model, offer, rules, p)) {
        if (!asked.has(p)) out.push({ name: n, ask: p, text: `${josa(p, "은/는")} 2학년 시간표에 없어요. 1학년에 배우는 학교일 수 있으니 확인해 주세요.` });
        asked.add(p);
      } else if (!at) out.push({ name: n, ask: p, ...inline(p, `${josa(p, "을/를")} 먼저 배워야 하는데 고르지 않았어요.`), text: `${must(p) ? `${josa(n, "은/는")} ${josa(p, "을/를")} 먼저 배워야 하는 과목이에요.` : `「${n}」 전에 보통 ${josa(p, "을/를")} 먼저 배워요.`} 계획에 ${josa(p, "이/가")} 없어요.` });
      else if (order[at] > order[t]) out.push({ name: n, ...inline(p, `먼저 배울 ${josa(p, "이/가")} 더 뒤인 ${TERM_LABEL[at]}에 있어요.`), text: `${josa(n, "이/가")} ${first(p)} 「${p}」보다 앞 학기에 있어요.` });
      else if (order[at] === order[t]) out.push({ name: n, ...inline(p, `먼저 배울 ${josa(p, "과/와")} 같은 학기예요.`), text: `${josa(n, "과/와")} ${first(p)} ${josa(p, "이/가")} 같은 학기예요.${only(p, n, t)}` });
    }
    if (t[0] === "2" && groupOf(rules?.[t], n) === null && !offer.terms(n).includes(t) && !offer.missing.includes(t === "2-1" ? 1 : 2))
      out.push({ name: n, text: `${josa(n, "은/는")} 이 학교 ${TERM_LABEL[t]} 시간표에서 보이지 않았어요.` });
  }
  return out;
}

/** 전국 편제표에서 b를 여는 학교 가운데 a를 더 앞 학기에 여는 비율. 노선도의 순서가 얼마나 흔한지 보여 줍니다.
 *  학교마다 가장 새 표만 보고, 2·3학년 네 학기가 다 있는 표만 셉니다. 부산은 열 수 있는 과목을 모두 적은 표라 뺍니다 */
export function orderRate(model, plans, a, b) {
  const [i, j] = [model.rank(a), model.rank(b)], out = { n: 0, first: 0 };
  for (const s of model.schools) {
    const t = Object.values(plans[s[3]] || {}).at(-1)?.t;
    if (!t || s[1].startsWith("부산") || !["2-1", "2-2", "3-1", "3-2"].every((x) => t[x])) continue;
    const at = (n) => (s[8]?.includes(n) || t["1"]?.[0].includes(n) ? 0 : TERMS.findIndex((x) => t[x]?.some((g, k) => g.indexOf(n, k ? 1 : 0) >= 0)) + 1 || Infinity);
    const y = at(j);
    if (y === Infinity) continue;
    out.n++;
    if (at(i) < y) out.first++;
  }
  return out;
}

/** 노선도: 교과 하나를 단계별 열로 배치합니다. edges의 셋째 값이 참이면 이 학교(offer.region)에서 꼭 지켜야 하는 순서, late: 여러 과목을 배운 뒤에 듣는 고급 과목 */
export function lineMap(model, group, offer, highlight) {
  const lang = group === "제2외국어/한문";
  const nodes = new Map();
  const use = model.edges.filter(([a, b]) => {
    const s = model.byName.get(b);
    if (!s || s.group !== group) return false;
    if (s.adv && !offer.has(b) && !highlight.has(b)) return false; // 고급 과목은 관계있을 때만
    if (!lang) return true;
    const base = b.replace(/^심화 | 회화$/g, "");
    return offer.has(a) || offer.has(b) || highlight.has(b) || offer.has(base);
  });
  const depth = (n) => {
    const p = use.filter((e) => e[1] === n).map((e) => depth(e[0]));
    return p.length ? Math.max(...p) + 1 : COMMON.includes(n) || lang ? 0 : 1;
  };
  for (const n of new Set(use.flatMap(([a, b]) => [a, b]))) nodes.set(n, depth(n));
  const cols = [];
  for (const [n, d] of nodes) (cols[d] ||= []).push(n);
  // 부모 순서에 맞춰 줄을 정해 선이 덜 엇갈리게 합니다.
  const rows = new Map();
  let row = 0;
  const walk = (n) => {
    if (rows.has(n)) return;
    const kids = use.filter((e) => e[0] === n && !rows.has(e[1])).map((e) => e[1]);
    rows.set(n, row);
    if (!kids.length) row += 1;
    kids.forEach(walk);
  };
  for (const [n] of nodes) if (!use.some((e) => e[1] === n)) walk(n);
  const alone = model.ref.subjects.filter((s) => s.group === group && s.type !== "공통" && !nodes.has(s.name) && (offer.has(s.name) || highlight.has(s.name)));
  const loose = alone.filter((s) => !s.adv).map((s) => s.name), late = alone.filter((s) => s.adv).map((s) => s.name);
  return { nodes: [...nodes].map(([name, col]) => ({ name, col, row: rows.get(name) })), edges: use.map(([a, b, must]) => [a, b, binds(must, offer)]), rows: row, cols: cols.length, loose, late };
}

// ---------- 챗봇에게 물어볼 글 ----------
/** 지금 계획을 질문으로 정리합니다. 챗봇은 이 화면을 모르므로 그룹까지 풀어 적고, 모르는 것은 모른다고 적습니다. */
export function askText(model, { offer, dept, targets = [], plan, rules = {}, terms = TERMS, example = false, from = "", note = "", credit = null }) {
  const list = (names) => names.join(", "), picked = (names) => `${list(names)}${josa(names.at(-1), "을/를").slice(-1)}`;
  const past = learned(rules, offer), about = [`학교: ${offer.name} (${offer.region}, ${offer.kind})`, `희망 학과: ${dept ? dept.name : "아직 못 정했어요"}`];
  if (targets.length) about.push(`견주어 볼 대학: ${list(targets.map((t) => t.name))}`);
  if (past.length) about.push(`1학년에 배우는 과목: ${list(past)}`);
  if (from) about.push(`선택 그룹: ${from}에서 가져왔어요. 학교 계획이라 바뀔 수 있어요`);
  if (note) about.push(`학교가 정한 조건: ${note}`);
  let left = 0, unsure = false;
  for (const t of terms) {
    const rule = rules[t], mine = plan[t] || [], rows = [];
    if (rule) {
      const fixed = fixedIn(rules, t), stray = mine.filter((n) => groupOf(rule, n) === null);
      if (fixed.length) rows.push(`모두 듣는 과목: ${list(fixed)}`);
      usage(plan, rules, t).forEach(([used, max], g) => {
        const got = mine.filter((n) => groupOf(rule, n) === g), gap = max - used;
        left += Math.max(gap, 0);
        rows.push(`${list(members(rule, g))} 중 ${max}과목: ${!used ? "아직 못 골랐어요" : gap > 0 ? `${picked(got)} 골랐고 ${gap}과목이 남았어요` : gap < 0 ? `${picked(got)} 골라서 ${-gap}과목이 넘쳐요` : `${picked(got)} 골랐어요`}`);
      });
      if (stray.length) rows.push(`그룹에 없는데 담은 과목: ${list(stray)}`);
    } else {
      const open = [...(t === "2-1" ? offer.s1 : t === "2-2" ? offer.s2 : [])];
      if (mine.length) rows.push(`담은 과목: ${list(mine)}`);
      if (open.length) rows.push(`${model.year}학년도 시간표에 있는 과목: ${list(open)}`);
      if (rows.length) unsure = true;
    }
    if (rows.length) about.push("", `[${TERM_LABEL[t]}]${t[0] === "3" ? " 실제로 열리는지는 학교에 확인해야 해요" : ""}`, ...rows.map((x) => `- ${x}`));
  }
  if (unsure) about.push("", "학교에서 몇 과목을 고르게 하는지는 아직 다 확인하지 못했어요.");
  const full = withFixed(plan, rules, offer);
  const lack = targets.flatMap((t) => evaluate(model, t, offer, full, rules).filter((r) => r.state !== "done" && r.state !== "later").map((r) => `- ${t.name}: ${r.label}${/^유형/.test(r.level) ? ` (${r.level}로 지원할 때)` : ""}`)); // 서울대 간호대학처럼 지원 유형에 따라 다른 곳
  if (lack.length) about.push("", "[아직 못 채운 대학 권장과목]", ...lack);
  if (credit) about.push("", "[학점: 학교가 정한 과목과 고른 과목을 더한 값]", ...creditText(credit).map((x) => `- ${x}`));
  // 고쳐 쓰기 쉽게 질문을 맨 위에 둡니다
  const asks = [];
  if (terms.some((t) => plan[t]?.length)) {
    asks.push(dept ? `이 계획이 ${dept.name}에 잘 맞는지, 빠진 과목이나 순서가 어색한 곳이 있는지 알려 주세요.` : "이 계획이 어떤 학과와 잘 맞는지 알려 주세요.");
    if (left) asks.push(`남은 ${left}자리는 무엇으로 채우면 좋을지 이유와 함께 견주어 주세요.`);
  } else asks.push(dept ? `${dept.name}에 가려면 어떤 과목을 고르면 좋을지 이유와 함께 알려 주세요.` : "진로를 아직 못 정했어요. 어떤 기준으로 과목을 고르면 좋을지 알려 주세요.");
  if (lack.length) asks.push("못 채운 대학 권장과목은 언제 무엇으로 채우면 좋을지 알려 주세요.");
  return ["고등학교 과목 선택을 상담해 주세요.", ...(example ? ["(둘러보기용 예시라서 선택 그룹과 숫자는 이 학교의 실제 편제와 달라요.)"] : []),
    "", "[궁금한 점]", ...asks.map((x) => `- ${x}`), "", ...about].join("\n");
}

/** 챗봇에게 과목 하나를 물어볼 글 */
export function askSubject(model, { offer, dept, name }) {
  const s = model.byName.get(name), at = offer.terms(name);
  const asks = [`「${name}」에서 무엇을 배우고 어떤 활동을 하는지 쉽게 알려 주세요.`, "어떤 학생에게 잘 맞고, 어떤 점이 어려울 수 있는지 알려 주세요.",
    dept && `${dept.name}에 가려는 학생에게 도움이 되는지 이유와 함께 알려 주세요.`, "이 과목 전에 배우면 좋은 과목과 이어서 배울 과목을 알려 주세요."].filter(Boolean);
  const about = [`학교: ${offer.name} (${offer.region}, ${offer.kind})`, `희망 학과: ${dept ? dept.name : "아직 못 정했어요"}`,
    `과목: ${name} (${s.extra ? "선택 과목 안내서에 없고 학교 편제표에 적힌 이름이에요" : `${s.group}, ${s.type === "공통" ? "공통 과목" : `${s.type} 선택`}`})`,
    at.length && `우리 학교: ${at.map((t) => TERM_LABEL[t]).join(", ")} 시간표에 있어요`, s.about && `안내서의 소개: ${s.about}`].filter(Boolean);
  return ["고등학교 선택 과목이 궁금해요.", "", "[궁금한 점]", ...asks.map((x) => `- ${x}`), "", ...about].join("\n");
}

// ---------- 주소 저장 ----------
// 과목 이름을 네 글자로 줄여 주소를 짧게 만듭니다. 이름에서 계산하므로 과목이 늘어도 예전 링크가 그대로 열립니다.
const hash = (text) => {
  let h = 0x811c9dc5;
  for (const c of text.normalize("NFC")) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return h.toString(36).padStart(7, "0");
};
const CLASH = { "독일어 회화Ⅱ": "독일어 회화 Ⅱ", "심리학": "심리학 (예전)" }; // 먼저 쓰던 과목과 부호가 겹치는 이름은 부호를 따로 만듭니다
export const subjectCode = (name) => hash(CLASH[name] || name).slice(-4);
const SHARE_TERM = { 1: "0", "2-1": "a", "2-2": "b", "1-1": "d", "1-2": "e", "3-1": "f", "3-2": "g" }; // c는 3학년이 한 칸이던 때의 링크

/** 한 학기 그룹 ↔ "모두 듣는 과목-(고르는 수)(과목…)-…" */
const packRule = (rule) => {
  const codes = (g) => members(rule, g).map(subjectCode).sort().join("");
  return [codes("fix"), ...rule.n.map((n, g) => n.toString(36) + codes(g))].join("-");
};
function unpackRule(model, text, lost = []) { // lost: 지금 자료에 없는 과목의 부호와, 주소가 잘려 네 글자가 안 되는 부호를 모읍니다
  const [fixed, ...groups] = text.split("-"), read = (codes) => (codes.match(/.{1,4}/g) || []).map((c) => model.codes.get(c) || (lost.push(c), "")).filter(Boolean);
  const set = [...read(fixed).map((x) => [x, "fix"]), ...groups.flatMap((g, i) => read(g.slice(1)).map((x) => [x, i]))];
  return { n: groups.map((g) => parseInt(g[0], 36)), set: Object.fromEntries(set.sort((a, b) => model.rank(a[0]) - model.rank(b[0]))) };
}
const packRules = (rules) => ["1", ...TERMS].filter((t) => rules?.[t]).map((t) => SHARE_TERM[t] + packRule(rules[t]));

export function encodeState(st) {
  const p = new URLSearchParams();
  if (st.school) p.set("s", st.school);
  if (st.dept) p.set("d", st.dept);
  if (st.targets?.length) p.set("u", st.targets.join("|"));
  for (const t of TERMS) if (st.plan?.[t]?.length) p.set("p" + t, st.plan[t].join("|"));
  if (st.auto?.length) p.set("a", st.auto.join("|"));
  if (st.example) p.set("x", "1");
  if (st.plan && planned(st.plan).size) p.set("v", "2");
  const rules = packRules(st.rules);
  if (rules.length) p.set("k", rules.join("."));
  if (rules.length && st.year) p.set("y", st.year); // 편제표를 불러올 때 고른 입학 연도
  // 꺼 둔 학기와, 다시 켤 때 되살릴 내용
  if (st.off && st.off.join() !== DEFAULT_OFF.join()) p.set("o", st.off.join("|"));
  for (const [t, k] of Object.entries(st.parked || {})) {
    if (k.rule) p.set("j" + t, packRule(k.rule));
    if (k.plan?.length) p.set("q" + t, k.plan.join("|"));
    if (k.auto?.length) p.set("b" + t, k.auto.join("|"));
  }
  return p.toString();
}
/** model은 과목 부호로 적은 그룹(k, j)을 읽을 때 필요합니다. 과목 이름을 그대로 적던 예전 주소(g, h, r)도 읽습니다. */
export function decodeState(str, model) {
  const p = new URLSearchParams(str);
  // 3학년이 한 칸이던 때의 주소: 몇 학기 과목인지 알 수 없어 모두 1학기에 넣고 알려 줍니다
  const move = [..."pgrhqb"].filter((k) => p.has(k + "3") && !p.has(`${k}3-1`)), third = move.some((k) => "pgr".includes(k)); // 새 항목이 함께 있으면 새 항목을 씁니다
  for (const k of move) p.set(`${k}3-1`, p.get(k + "3"));
  if (p.has("o")) p.set("o", p.get("o").split("|").map((t) => (t === "3" ? "3-1|3-2" : t)).join("|"));
  const today = (n) => model?.ref.renamed?.[n] || n; // 표기를 고친 과목은 지금 이름으로 읽습니다
  const rules = {}, parked = {}, lost = [], broken = [];
  const list = (k) => (p.get(k) || "").split("|").filter(Boolean), names = (k) => list(k).map(today).filter((n) => !model || model.byName.has(n)), picks = (k) => { lost.push(...list(k).map(today).filter((n) => model && !model.byName.has(n))); return names(k); };
  const readRule = (text) => {
    const [n, ...set] = (text ?? "").split("|");
    const num = (n || "").split(",").map(Number);
    const fixedOnly = n === "" && set.length > 0;
    if (!fixedOnly && (!n || num.length > MAX_GROUPS || num.some((x) => !Number.isInteger(x) || x < 0 || x > 12))) return null;
    return { n: fixedOnly ? [] : num, set: Object.fromEntries(set.filter((x) => x[0] === "f" || (!fixedOnly && +x[0] < num.length)).map((x) => [today(x.slice(1)), x[0] === "f" ? "fix" : +x[0]])) };
  };
  // 지금 자료에 없는 과목이나 수가 맞지 않는 그룹이 화면에 들어가지 않게 거릅니다. 꺼 둔 학기에 치워 둔 것도 같습니다
  const sound = (t, rule) => {
    if (!model || !rule || rule.old) return rule;
    const out = soundRule(model, rule, lost);
    if (!out && (rule.n.length || Object.keys(rule.set).length)) broken.push(t);
    return out;
  };
  for (const t of ["1", ...TERMS]) {
    const old = !p.has("g" + t), read = readRule(p.get((old ? "r" : "g") + t)); // r로 시작하는 예전 주소는 적지 않은 과목이 모두 첫 묶음이었습니다
    const rule = sound(t, read && old ? { ...read, old: true } : read);
    if (rule) rules[t] = rule;
    const away = sound(t, p.has("j" + t) && model ? unpackRule(model, p.get("j" + t), lost) : readRule(p.get("h" + t)));
    if (away || p.has("q" + t)) parked[t] = { rule: away, plan: picks("q" + t), auto: names("b" + t) };
  }
  if (model) for (const part of (p.get("k") || "").split(".").filter(Boolean)) {
    const t = Object.keys(SHARE_TERM).find((x) => SHARE_TERM[x] === part[0]);
    const rule = t && sound(t, unpackRule(model, part.slice(1), lost));
    if (rule) rules[t] = rule;
  }
  const plan = Object.fromEntries(TERMS.map((t) => [t, picks("p" + t)])), used = (t) => rules[t] || p.has("p" + t);
  const off = p.has("o") ? list("o").filter((t) => TERMS.includes(t) && !used(t)) : DEFAULT_OFF.filter((t) => !used(t));
  return { school: p.get("s") || "", dept: p.get("d") || "", targets: list("u"), plan, auto: names("a"), rules, off, parked, ...(p.get("y") ? { year: p.get("y") } : {}), ...(p.has("x") ? { example: true } : {}),
    ...(lost.length ? { lost: new Set(lost).size } : {}), ...(broken.length ? { broken } : {}),
    ...(third ? { third } : {}) };
}

// ---------- 그룹 공유 링크 ----------
/** 학교와 선택 그룹, 그리고 어느 입학 연도의 편제표인지(year, 알 때만) 담습니다. 희망 학과와 고른 과목은 넣지 않습니다.
 *  그룹이 같아도 해마다 과목의 학점이 다를 수 있어서 연도를 함께 적습니다 */
export function encodeShare(school, rules, year = "") {
  const body = [school, ...(/^20\d\d$/.test(year) ? [`y${year}`] : []), ...packRules(rules)].join(".");
  return `${body}.${hash(body).slice(-3)}`;
}

/** 링크가 잘렸거나 잘못됐으면 null */
export function decodeShare(model, text) {
  const cut = text.lastIndexOf("."), body = text.slice(0, cut);
  if (cut < 0 || hash(body).slice(-3) !== text.slice(cut + 1)) return null;
  const [code, ...rest] = body.split("."), school = model.schools.find((s) => s[3] === code);
  const year = /^y20\d\d$/.test(rest[0]) ? rest[0].slice(1) : "", parts = year ? rest.slice(1) : rest; // 연도가 없는 예전 링크도 엽니다
  const rules = {}, lost = [];
  for (const part of parts) {
    const t = part[0] === "c" ? "3-1" : Object.keys(SHARE_TERM).find((k) => SHARE_TERM[k] === part[0]);
    if (!t) return null;
    const rule = unpackRule(model, part.slice(1), lost);
    if (rule.n.length > MAX_GROUPS || checkRule(rule).some(Boolean)) return null;
    rules[t] = rule;
  }
  return school && Object.keys(rules).length ? { school, rules, ...(year ? { year } : {}), ...(parts.some((x) => x[0] === "c") ? { third: true } : {}), ...(lost.length ? { lost: new Set(lost).size } : {}) } : null;
}

export function allTargets(ref) {
  return [
    ...ref.snu.map((u) => ({ kind: "snu", univ: "서울대", id: `서울대:${u.name}`, name: `서울대 ${u.name}`, reqs: u.reqs, depts: u.depts, areas: u.areas, majors: u.majors || [], source: u.source, note: u.note })),
    ...ref.universities.map((u) => ({ kind: "univ", majors: [], univ: u.univ, areas: u.areas, id: `${u.univ}:${u.major}`, name: `${u.univ} ${u.major}`, depts: u.depts || [u.dept], star: u.star, page: u.page, cells: u.cells, reqs: u.reqs, source: u.source, recheck: u.recheck, unknown: u.unknown, note: u.note })),
  ];
}
