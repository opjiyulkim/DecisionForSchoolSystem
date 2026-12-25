// 화면과 무관한 계산만 모은 파일입니다. (tests/engine.test.mjs 에서 검사)

export const TERMS = ["2-1", "2-2", "3"];
export const TERM_LABEL = { 1: "1학년", "2-1": "2학년 1학기", "2-2": "2학년 2학기", 3: "3학년" };
export const GROUPS = ["국어", "수학", "영어", "사회", "과학", "기술·가정/정보", "제2외국어/한문", "교양", "체육", "예술"];

// [먼저, 다음] — 일반적인 학습 순서. 법으로 정해진 선이수 조건이 아닙니다.
const EDGES = [
  ["공통국어", "문학"], ["공통국어", "독서와 작문"], ["공통국어", "화법과 언어"],
  ["독서와 작문", "주제 탐구 독서"], ["문학", "문학과 영상"], ["화법과 언어", "직무 의사소통"],
  ["공통수학", "대수"], ["공통수학", "확률과 통계"], ["공통수학", "기하"],
  ["대수", "미적분Ⅰ"], ["미적분Ⅰ", "미적분Ⅱ"], ["대수", "경제 수학"], ["대수", "인공지능 수학"], ["확률과 통계", "실용 통계"],
  ["공통영어", "영어Ⅰ"], ["영어Ⅰ", "영어Ⅱ"], ["영어Ⅰ", "영어 독해와 작문"], ["영어Ⅱ", "심화 영어"], ["영어 독해와 작문", "심화 영어 독해와 작문"],
  ["통합사회", "사회와 문화"], ["통합사회", "현대사회와 윤리"], ["통합사회", "세계시민과 지리"], ["한국사", "세계사"],
  ["사회와 문화", "정치"], ["사회와 문화", "법과 사회"], ["사회와 문화", "경제"], ["정치", "국제 관계의 이해"],
  ["현대사회와 윤리", "윤리와 사상"], ["현대사회와 윤리", "인문학과 윤리"],
  ["세계시민과 지리", "한국지리 탐구"], ["세계시민과 지리", "도시의 미래 탐구"], ["세계사", "동아시아 역사 기행"],
  ["통합과학", "물리학"], ["통합과학", "화학"], ["통합과학", "생명과학"], ["통합과학", "지구과학"],
  ["물리학", "역학과 에너지"], ["물리학", "전자기와 양자"], ["화학", "물질과 에너지"], ["화학", "화학 반응의 세계"],
  ["생명과학", "세포와 물질대사"], ["생명과학", "생물의 유전"], ["지구과학", "지구시스템과학"], ["지구과학", "행성우주과학"],
  ["정보", "인공지능 기초"], ["정보", "데이터 과학"], ["한문", "한문 고전 읽기"],
  // 과학 계열의 심화 과목
  ["대수", "고급 대수"], ["기하", "고급 기하"], ["미적분Ⅱ", "고급 미적분"],
  ["물리학", "고급 물리학"], ["화학", "고급 화학"], ["생명과학", "고급 생명과학"], ["지구과학", "고급 지구과학"],
  ["물리학", "물리학 실험"], ["화학", "화학 실험"], ["생명과학", "생명과학 실험"], ["지구과학", "지구과학 실험"],
];
export const COMMON = ["공통국어", "공통수학", "공통영어", "통합사회", "한국사", "통합과학"];
// 앞 단계를 건너뛰면 실제로 따라가기 어려운 교과. 추천할 때 앞 과목을 함께 끌어옵니다.
const STRICT = new Set(["수학", "과학", "제2외국어/한문"]);

export const SCIENCE_CAREER = ["역학과 에너지", "전자기와 양자", "물질과 에너지", "화학 반응의 세계", "세포와 물질대사", "생물의 유전", "지구시스템과학", "행성우주과학"];
const AREA = {
  일반사회: ["사회와 문화", "정치", "법과 사회", "경제", "국제 관계의 이해"],
  역사: ["세계사", "동아시아 역사 기행"],
  지리: ["세계시민과 지리", "한국지리 탐구", "도시의 미래 탐구"],
  윤리: ["현대사회와 윤리", "윤리와 사상", "인문학과 윤리"],
};

const norm = (s) => s.normalize("NFKC").replace(/\s/g, "").toLowerCase();

export function createModel(ref, schoolData) {
  const byName = new Map(ref.subjects.map((s) => [s.name, s]));
  const edges = [...EDGES];
  for (const s of ref.subjects) {
    const m = s.group === "제2외국어/한문" && /^(.+?) 회화$/.exec(s.name);
    if (m) edges.push([m[1], s.name], [m[1], `심화 ${m[1]}`]);
  }
  const before = new Map(), after = new Map();
  for (const [a, b] of edges) {
    if (!before.has(b)) before.set(b, []);
    if (!after.has(a)) after.set(a, []);
    before.get(b).push(a);
    after.get(a).push(b);
  }
  return {
    ref, byName, edges,
    schools: schoolData.schools, year: schoolData.year,
    before: (n) => before.get(n) || [],
    after: (n) => after.get(n) || [],
    keys: schoolData.schools.map((s) => norm(s[0] + s[1])),
  };
}

const flat = (s) => s.normalize("NFKC").replace(/[\s·・]/g, "").toLowerCase();
export const matches = (text, q) => q.trim().split(/\s+/).every((w) => flat(text).includes(flat(w)));
/** 이름 중간에 걸린 것보다 단어 첫머리가 맞는 것을 먼저. "의과대학"이 "수의과대학"보다 앞에 오게 합니다. */
export function byWordStart(list, q, nameOf) {
  const words = q.trim().split(/\s+/).filter(Boolean).map(flat);
  const late = (x) => {
    const parts = nameOf(x).split(/[\s·・()]+/).map(flat);
    return words.filter((w) => !flat(nameOf(x)).startsWith(w) && !parts.some((p) => p.startsWith(w))).length;
  };
  return [...list].sort((a, b) => late(a) - late(b));
}

export function searchSchools(model, query, limit = 20) {
  const words = query.trim().split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return [];
  const first = words.join("");
  const hits = [];
  model.schools.forEach((s, i) => {
    if (!words.every((w) => model.keys[i].includes(w))) return;
    const name = norm(s[0]);
    const rank = name === first || name === first + "등학교" || name === first + "고등학교" ? 0 : name.startsWith(first) ? 1 : 2;
    hits.push([rank, i]);
  });
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map(([, i]) => model.schools[i]);
}

export function schoolOffer(model, school) {
  const names = (ids) => new Set(ids.map((i) => model.ref.subjects[i].name));
  const s1 = names(school[4]), s2 = names(school[5]);
  return {
    name: school[0], region: school[1], kind: school[2], code: school[3], s1, s2,
    etc: [...new Set([...school[6], ...school[7]])],
    missing: [!s1.size && !school[6].length ? 1 : 0, !s2.size && !school[7].length ? 2 : 0].filter(Boolean),
    terms: (n) => [s1.has(n) ? "2-1" : null, s2.has(n) ? "2-2" : null].filter(Boolean),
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
      items: r.group ? inGroup(model, r.group) : r.area ? AREA[r.area] : r.lang ? languages(model, r.lang) : r.items,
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

/** state: done(내 계획으로 채움) | open(2학년 개설 과목으로 채울 수 있음) | check(3학년 개설 확인 필요) */
export function evaluate(model, target, offer, plan) {
  const mine = planned(plan);
  return requirementsOf(model, target).map((r) => {
    const got = r.items.filter((n) => mine.has(n));
    const open = r.items.filter((n) => offer.has(n));
    const enough = (list) => list.length >= r.min && r.must.every((m) => list.includes(m));
    const lack = Math.max(r.min - open.length, r.must.filter((m) => !open.includes(m)).length, 0);
    return { ...r, got, open, lack, state: enough(got) ? "done" : enough(open) ? "open" : "check" };
  });
}

/** 2학년 시간표에는 없지만 다음 과목이 2학년에 열려서 1학년에 이미 배웠을 만한 과목 */
export function likelyTaken(model, offer, name) {
  if (offer.missing.length || offer.has(name) || !STRICT.has(model.byName.get(name)?.group)) return false;
  return model.after(name).some((n) => offer.has(n) || likelyTaken(model, offer, n));
}

export function recommend(model, { offer, dept, targets = [] }) {
  const map = new Map();
  const add = (name, score, reason) => {
    if (!model.byName.has(name)) return;
    const cur = map.get(name) || { name, score: 0, reasons: [] };
    cur.score += score;
    if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    map.set(name, cur);
  };
  const related = new Set(relatedSubjects(model, dept, offer));
  for (const n of related) add(n, 3, `${dept.name} 관련 과목`);
  for (const t of targets) {
    for (const r of requirementsOf(model, t)) {
      const full = r.level === "권장" ? 5 : 8; // 핵심/권장을 나눈 대학은 권장과목을 조금 약하게
      if (!r.fixed) {
        // 영역만 권장한 경우 과목을 특정하지 않으므로, 이미 관련 있는 과목에만 이유를 덧붙입니다.
        for (const n of r.items) if (map.has(n)) add(n, 1, `${t.name} 권장: ${r.label}`);
        continue;
      }
      if (r.min >= r.items.length) for (const n of r.items) add(n, full, `${t.name} 권장: ${n}`);
      else {
        for (const n of r.must) add(n, 8, `${t.name} 권장: ${n} 포함`);
        const pool = r.items.filter((n) => !r.must.includes(n));
        const rank = (n) => (related.has(n) ? 2 : 0) + (offer.has(n) ? 1 : 0);
        const best = [...pool].sort((a, b) => rank(b) - rank(a));
        // 조건을 채울 만큼만 강하게, 나머지는 약하게 추천
        best.forEach((n, i) => {
          if (r.items.length > 12 && !offer.has(n)) return;
          add(n, i < r.min - r.must.length ? 6 : 1, `${t.name} 권장: ${r.label}`);
        });
      }
    }
  }
  // 앞 단계 과목 끌어오기
  const queue = [...map.values()].filter((x) => x.score >= 3).map((x) => x.name);
  const seen = new Set(queue);
  while (queue.length) {
    const n = queue.shift();
    if (!STRICT.has(model.byName.get(n)?.group)) continue;
    for (const p of model.before(n)) {
      if (!model.byName.has(p) || likelyTaken(model, offer, p)) continue;
      const strong = map.get(n).score >= 8 ? 5 : 1;
      add(p, strong, `「${n}」의 앞 단계`);
      if (!seen.has(p)) { seen.add(p); queue.push(p); }
    }
  }
  // 관련 과목의 심화 과목은 후보로만 쓰도록 약하게. 수학은 미적분Ⅱ나 기하까지 듣는 진로일 때만 권합니다.
  const strong = (n) => (map.get(n)?.score || 0) >= 3;
  for (const s of model.ref.subjects) {
    if (!s.adv || (s.group === "수학" && !strong("미적분Ⅱ") && !strong("기하"))) continue;
    const p = model.before(s.name).find(strong);
    if (p) add(s.name, 2, `「${p}」의 심화`);
  }
  // 점수가 같으면 그 학과가 많이 권하는 교과를 먼저 (고를 수 있는 수가 정해져 있어서 순서가 중요합니다)
  const weight = {};
  for (const n of related) { const g = model.byName.get(n).group; weight[g] = (weight[g] || 0) + 1; }
  return [...map.values()]
    .filter((x) => !likelyTaken(model, offer, x.name))
    .map((x) => ({ ...x, subject: model.byName.get(x.name), terms: offer.terms(x.name) }))
    .sort((a, b) => b.score - a.score || (weight[b.subject.group] || 0) - (weight[a.subject.group] || 0) || model.ref.subjects.indexOf(a.subject) - model.ref.subjects.indexOf(b.subject));
}

const order = { 1: -1, "2-1": 0, "2-2": 1, 3: 2 };
const placeOf = (plan, name) => TERMS.find((t) => (plan[t] || []).includes(name));

// ---------- 학교의 선택 그룹 ----------
// rules = { "2-1": { n: [2, 3], set: { 과목: 그룹 번호 | "fix"(모두 듣는 과목) } } }
// 나이스 시간표에는 "몇 과목을 고르는지"가 없어서 학생이 넣습니다. 넣지 않은 학기는 어림하지 않고 비워 둡니다.
export const MAX_GROUPS = 8;
export const groupOf = (rule, name) => rule?.set[name] ?? null; // null: 어느 그룹에도 넣지 않은 과목
export const fixedIn = (rules, t) => Object.entries(rules?.[t]?.set || {}).filter((e) => e[1] === "fix").map((e) => e[0]);
/** 1학년에 이미 배웠다고 표시한 과목. rules["1"]에 "모두 듣는 과목"처럼 저장합니다. */
export const learned = (rules) => fixedIn(rules, "1");
export const members = (rule, g) => Object.keys(rule.set).filter((n) => rule.set[n] === g);

/** "A그룹(수학)"처럼, 한 교과로만 된 그룹에는 교과 이름을 붙입니다. */
export function groupName(model, rule, g) {
  const kinds = new Set(members(rule, g).map((n) => model.byName.get(n)?.group));
  return `${"ABCDEFGH"[g]}그룹${kinds.size === 1 ? `(${[...kinds][0]})` : ""}`;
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

/** 내 계획에 "모두 듣는 과목"을 더한 것. 대학 조건과 순서를 따질 때 씁니다. */
export const withFixed = (plan, rules) =>
  Object.fromEntries([["1", learned(rules)], ...TERMS.map((t) => [t, [...new Set([...fixedIn(rules, t), ...(plan[t] || [])])]])]);

/** 그룹별로 [담은 수, 골라야 하는 수] */
export function usage(plan, rules, t) {
  const rule = rules?.[t];
  return (rule?.n || []).map((n, g) => [(plan[t] || []).filter((x) => groupOf(rule, x) === g).length, n]);
}

/** 추천을 그룹마다 정한 수만큼 담습니다. 그룹을 넣지 않은 학기는 비워 두고, 이미 담은 과목은 건드리지 않습니다. */
export function autoFill(model, recs, offer, plan, rules = {}) {
  let next = Object.fromEntries(TERMS.map((t) => [t, [...(plan[t] || [])]]));
  const pick = new Map(recs.map((r) => [r.name, r]));
  const at = (n) => ["1", ...TERMS].find((t) => next[t]?.includes(n) || fixedIn(rules, t).includes(n));
  const inGroup = (n) => TERMS.filter((t) => typeof groupOf(rules[t], n) === "number");
  const room = (t, n) => {
    const [used, max] = usage(next, rules, t)[groupOf(rules[t], n)];
    return used < max;
  };
  const place = (r, trail) => {
    if (at(r.name)) return true;
    if (trail.includes(r.name)) return false;
    const undo = next;
    next = Object.fromEntries(TERMS.map((t) => [t, [...next[t]]]));
    const fail = () => { next = undo; return false; };
    let floor = 0;
    if (STRICT.has(r.subject.group)) {
      for (const p of model.before(r.name)) {
        if (!model.byName.has(p) || likelyTaken(model, offer, p)) continue;
        if (at(p) || (pick.has(p) && place(pick.get(p), [...trail, r.name]))) floor = Math.max(floor, order[at(p)] + 1);
        // 앞 과목이 든 그룹이 다 찼으면 이 과목도 담지 않습니다. 앞 과목을 그룹에 넣지 않았으면 알 수 없으니 막지 않습니다.
        else if (inGroup(p).length) return fail();
      }
    }
    // 앞 과목 다음 학기에 열리면 그 학기, 아니면 같은 학기
    const terms = inGroup(r.name);
    const t = [...terms.filter((x) => order[x] >= floor), ...terms.filter((x) => order[x] === floor - 1)].find((x) => room(x, r.name));
    if (!t) return fail();
    next[t].push(r.name);
    return true;
  };
  for (const r of recs) if (r.score >= 3) place(r, []);
  for (const r of recs) if (r.score < 3 && !r.subject.adv) place(r, []); // 자리가 남으면 덜 강한 추천으로. 심화 과목은 어려워서 후보로만 보여 줍니다
  return next;
}

/** 추천으로 다 차지 않는 그룹에서, 추천이 가장 많은 교과의 과목을 후보로 고릅니다. 담지는 않습니다.
 *  wait: 앞 학기 과목을 먼저 골라야 후보가 생기는 그룹 */
export function candidates(model, recs, offer, next, rules = {}) {
  const weight = {}, done = planned(withFixed(next, rules));
  for (const r of recs) if (r.score >= 3) weight[r.subject.group] = (weight[r.subject.group] || 0) + 1;
  const grouped = (n) => TERMS.some((t) => typeof groupOf(rules[t], n) === "number");
  const ready = (n) => !STRICT.has(model.byName.get(n).group)
    || model.before(n).every((p) => !model.byName.has(p) || done.has(p) || likelyTaken(model, offer, p) || !grouped(p));
  return Object.fromEntries(TERMS.map((t) => [t, usage(next, rules, t).map(([used, max], g) => {
    if (used >= max) return { list: [], wait: false };
    const left = members(rules[t], g).filter((n) => !done.has(n)), kind = (n) => weight[model.byName.get(n).group] || 0;
    const best = Math.max(0, ...left.map(kind)), pool = left.filter(ready);
    const list = best ? pool.filter((n) => kind(n) === best) : [];
    const known = list.filter((n) => recs.some((r) => r.name === n)); // 이유가 있는 과목으로 충분하면 그것만
    return { list: known.length > max - used ? known : list, wait: !!best && !list.length };
  })]));
}

/** 학과를 바꿀 때 전에 고른 대학을 정리합니다. 같은 대학에 맞는 모집단위가 있으면 바꾸고, 없으면 뺍니다. */
export const fits = (target, dept) =>
  !dept || !!target.depts?.includes(dept.name) || !!target.areas?.includes(dept.area) || !!target.areas?.includes("전체");
export function moveTargets(all, ids, dept) {
  const out = [], swapped = [], dropped = [];
  for (const id of ids) {
    const t = all.find((x) => x.id === id);
    if (!t) continue;
    if (fits(t, dept)) { out.push(id); continue; }
    const same = all.filter((x) => x.univ === t.univ);
    const to = same.find((x) => x.depts?.includes(dept.name)) || same.find((x) => fits(x, dept));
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

export function warnings(model, plan, offer, rules = {}) {
  const out = [], asked = new Set();
  for (const t of TERMS) {
    const rule = rules?.[t];
    if (!rule) continue;
    usage(plan, rules, t).forEach(([used, max], g) => {
      if (used > max) out.push({ text: `${TERM_LABEL[t]} ${groupName(model, rule, g)}에서는 ${max}과목을 고르는데 ${used}과목을 담았어요. ${used - max}과목을 빼 주세요.` });
    });
    for (const n of plan[t] || []) if (groupOf(rule, n) === null) out.push({ name: n, text: `${TERM_LABEL[t]}에 담은 ${josa(n, "은/는")} 어느 그룹에도 들어 있지 않아요.` });
  }
  plan = withFixed(plan, rules);
  for (const t of TERMS) for (const n of plan[t] || []) {
    const strict = STRICT.has(model.byName.get(n)?.group);
    for (const p of model.before(n)) {
      if (!strict || !model.byName.has(p)) continue;
      if (plan["1"].includes(p)) continue;
      const at = placeOf(plan, p);
      if (!at && likelyTaken(model, offer, p)) {
        if (!asked.has(p)) out.push({ name: n, ask: p, text: `${josa(p, "은/는")} 2학년 시간표에 없어요. 1학년에 배우는 학교일 수 있으니 확인해 주세요.` });
        asked.add(p);
      } else if (!at) out.push({ name: n, ask: p, text: `「${n}」 전에 보통 ${josa(p, "을/를")} 먼저 배워요. 계획에 ${josa(p, "이/가")} 없어요.` });
      else if (order[at] > order[t]) out.push({ name: n, text: `${josa(n, "이/가")} 앞 단계인 「${p}」보다 먼저 놓여 있어요.` });
      else if (order[at] === order[t] && t !== "3") out.push({ name: n, text: `${josa(n, "과/와")} 앞 단계인 ${josa(p, "이/가")} 같은 학기예요.` });
    }
    if (t !== "3" && groupOf(rules?.[t], n) === null && !offer.terms(n).includes(t) && !offer.missing.includes(t === "2-1" ? 1 : 2))
      out.push({ name: n, text: `${josa(n, "은/는")} 이 학교 ${TERM_LABEL[t]} 시간표에서 보이지 않았어요.` });
  }
  return out;
}

/** 노선도: 교과 하나를 단계별 열로 배치합니다. */
export function lineMap(model, group, offer, highlight) {
  const lang = group === "제2외국어/한문";
  const nodes = new Map();
  const use = model.edges.filter(([a, b]) => {
    const s = model.byName.get(b);
    if (!s || s.group !== group) return false;
    if (s.adv && !offer.has(b) && !highlight.has(b)) return false; // 심화 과목은 관계있을 때만
    if (!lang) return true;
    const base = b.replace(/^심화 | 회화$/g, "");
    return offer.has(a) || offer.has(b) || highlight.has(b) || offer.has(base);
  });
  const depth = (n) => {
    const p = use.filter((e) => e[1] === n).map((e) => depth(e[0]));
    return p.length ? Math.max(...p) + 1 : COMMON.includes(n) || lang ? 0 : 1;
  };
  for (const n of new Set(use.flat())) nodes.set(n, depth(n));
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
  const loose = model.ref.subjects
    .filter((s) => s.group === group && s.type !== "공통" && !nodes.has(s.name) && (offer.has(s.name) || highlight.has(s.name)))
    .map((s) => s.name);
  return { nodes: [...nodes].map(([name, col]) => ({ name, col, row: rows.get(name) })), edges: use, rows: row, cols: cols.length, loose };
}

// ---------- 주소 저장 ----------
export function encodeState(st) {
  const p = new URLSearchParams();
  if (st.school) p.set("s", st.school);
  if (st.dept) p.set("d", st.dept);
  if (st.targets?.length) p.set("u", st.targets.join("|"));
  for (const t of TERMS) if (st.plan?.[t]?.length) p.set("p" + t, st.plan[t].join("|"));
  if (st.auto?.length) p.set("a", st.auto.join("|"));
  if (st.example) p.set("x", "1");
  if (st.plan && planned(st.plan).size) p.set("v", "2");
  for (const t of ["1", ...TERMS]) {
    const r = st.rules?.[t];
    if (r) p.set("g" + t, [r.n.join(","), ...Object.entries(r.set).map(([k, v]) => `${v === "fix" ? "f" : v}${k}`)].join("|"));
  }
  return p.toString();
}
export function decodeState(str) {
  const p = new URLSearchParams(str);
  const list = (k) => (p.get(k) || "").split("|").filter(Boolean);
  const rules = {};
  for (const t of ["1", ...TERMS]) {
    const old = !p.has("g" + t); // r로 시작하는 예전 주소는 적지 않은 과목이 모두 첫 묶음이었습니다
    const [n, ...set] = (p.get((old ? "r" : "g") + t) ?? "").split("|");
    const num = (n || "").split(",").map(Number);
    const fixedOnly = n === "" && set.length > 0;
    if (!fixedOnly && (!n || num.length > MAX_GROUPS || num.some((x) => !Number.isInteger(x) || x < 0 || x > 12))) continue;
    rules[t] = { n: fixedOnly ? [] : num, set: Object.fromEntries(set.filter((x) => x[0] === "f" || (!fixedOnly && +x[0] < num.length)).map((x) => [x.slice(1), x[0] === "f" ? "fix" : +x[0]])) };
    if (old) rules[t].old = true;
  }
  return { school: p.get("s") || "", dept: p.get("d") || "", targets: list("u"), plan: Object.fromEntries(TERMS.map((t) => [t, list("p" + t)])), auto: list("a"), rules, ...(p.has("x") ? { example: true } : {}),
    ...(!p.has("v") && !p.has("a") && TERMS.some((t) => p.has("p" + t)) ? { old: true } : {}) }; // old: 자동 담기 기록이 없던 때 저장한 주소
}
// ---------- 그룹 공유 링크 ----------
// 과목 이름을 네 글자로 줄여 링크를 짧게 만듭니다. 이름에서 계산하므로 과목이 늘어도 예전 링크가 그대로 열립니다.
const hash = (text) => {
  let h = 0x811c9dc5;
  for (const c of text.normalize("NFC")) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return h.toString(36).padStart(7, "0");
};
export const subjectCode = (name) => hash(name).slice(-4);
const SHARE_TERM = { 1: "0", "2-1": "a", "2-2": "b", 3: "c" };

/** 학교와 선택 그룹만 담습니다. 희망 학과와 고른 과목은 넣지 않습니다. */
export function encodeShare(school, rules) {
  const parts = ["1", ...TERMS].filter((t) => rules[t]).map((t) => {
    const codes = (list) => list.map(subjectCode).sort().join("");
    return SHARE_TERM[t] + [codes(fixedIn(rules, t)), ...rules[t].n.map((n, g) => n.toString(36) + codes(members(rules[t], g)))].join("-");
  });
  const body = [school, ...parts].join(".");
  return `${body}.${hash(body).slice(-3)}`;
}

/** 링크가 잘렸거나 잘못됐으면 null */
export function decodeShare(model, text) {
  const cut = text.lastIndexOf("."), body = text.slice(0, cut);
  if (cut < 0 || hash(body).slice(-3) !== text.slice(cut + 1)) return null;
  const [code, ...parts] = body.split("."), school = model.schools.find((s) => s[3] === code);
  const names = new Map(model.ref.subjects.map((s) => [subjectCode(s.name), s.name]));
  const at = (n) => model.ref.subjects.indexOf(model.byName.get(n));
  const read = (codes) => (codes.match(/.{4}/g) || []).map((c) => names.get(c)).filter(Boolean);
  const rules = {};
  for (const part of parts) {
    const t = Object.keys(SHARE_TERM).find((k) => SHARE_TERM[k] === part[0]);
    if (!t) return null;
    const [fixed, ...groups] = part.slice(1).split("-");
    const rule = { n: groups.map((g) => parseInt(g[0], 36)), set: Object.fromEntries([...read(fixed).map((x) => [x, "fix"]), ...groups.flatMap((g, i) => read(g.slice(1)).map((x) => [x, i]))].sort((a, b) => at(a[0]) - at(b[0]))) };
    if (rule.n.length > MAX_GROUPS || checkRule(rule).some(Boolean)) return null;
    rules[t] = rule;
  }
  return school && Object.keys(rules).length ? { school, rules } : null;
}

export function allTargets(ref) {
  return [
    ...ref.snu.map((u) => ({ kind: "snu", univ: "서울대", id: `서울대:${u.name}`, name: `서울대 ${u.name}`, reqs: u.reqs, depts: u.depts, areas: u.areas })),
    ...ref.universities.map((u) => ({ kind: "univ", univ: u.univ, areas: u.areas, id: `${u.univ}:${u.major}`, name: `${u.univ} ${u.major}`, depts: u.depts || [u.dept], star: u.star, page: u.page, cells: u.cells, reqs: u.reqs, source: u.source, recheck: u.recheck, unknown: u.unknown, note: u.note })),
  ];
}
