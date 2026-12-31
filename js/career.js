// 다른 진로도 알아보기: 학과별 관련 과목이 얼마나 겹치는지 셉니다.
// 과목 추천(engine.js)과 따로 떼어 둔 순수 함수입니다. 학교 자료를 받지 않으므로 학교를 바꿔도 결과가 같습니다.

/** 안내서가 언어를 정하지 않고 묶어서 적은 이름. 학교가 언어를 몇 개 열든, 몇 개를 고르든 하나로 셉니다 */
export const LANGUAGE = ["제2외국어", "제2외국어 회화", "심화 제2외국어", "제2외국어권 문화"];

/** 과목의 무게를 유사도에 쓰는 방법. root는 IDF의 제곱근이라, 곱하면 겹치는 과목의 IDF를 그대로 더한 값이 됩니다 */
export const WEIGHT = { idf: (x) => x, root: Math.sqrt };
export const FINAL = "root"; // 두 방법을 모든 학과에서 견주어 고른 것. 까닭은 README의 "다른 진로도 알아보기"에 있습니다

const plain = (s) => String(s).normalize("NFKC").replace(/[^0-9A-Za-z가-힣]/g, "").toUpperCase(); // 띄어쓰기, 가운뎃점, 로마 숫자 모양의 차이를 없앱니다
const close = (a, b) => (Math.abs(a - b) < 1e-12 ? 0 : a - b); // 더한 차례만 달라 생기는 끝자리 차이는 같은 값으로 봅니다
const abc = (a, b) => a.localeCompare(b, "ko") || (a < b ? -1 : a > b ? 1 : 0);
const sum = (list) => list.reduce((a, b) => a + b, 0);

const made = new WeakMap();
/** 학과마다의 과목 집합과 과목의 무게(IDF). 자료(reference.json) 하나에 한 번만 만들어 다시 씁니다
 *  n: 견줄 수 있는 학과 수, df: 그 과목이 관련 과목인 학과 수, idf: ln(n / df) */
export function careerIndex(ref) {
  if (made.has(ref)) return made.get(ref);
  const subjects = ref.subjects || [], names = new Map(), langs = subjects.filter((s) => s.group === "제2외국어/한문").map((s) => s.name);
  for (const s of subjects) names.set(plain(s.name), s.name);
  for (const [old, now] of Object.entries(ref.renamed || {})) if (names.has(plain(now)) && !names.has(plain(old))) names.set(plain(old), names.get(plain(now)));
  // "일본어", "일본어 회화", "심화 일본어", "일본 문화"를 네 범주로. "OO어 회화"가 있는 이름만 언어로 봅니다
  const group = new Map(LANGUAGE.map((x) => [x, x])), spoken = langs.filter((n) => langs.includes(`${n} 회화`));
  for (const n of langs) {
    const at = spoken.includes(n) ? 0 : n.endsWith(" 회화") && spoken.includes(n.slice(0, -3)) ? 1 : n.startsWith("심화 ") && spoken.includes(n.slice(3)) ? 2 : n.endsWith(" 문화") ? 3 : -1;
    if (at >= 0) group.set(n, LANGUAGE[at]);
  }
  for (const x of LANGUAGE) names.set(plain(x), x);
  const rank = new Map([...subjects.map((s) => s.name), ...LANGUAGE].map((n, i) => [n, i]));
  const canon = (name) => { const found = names.get(plain(name)); return found === undefined ? null : group.get(found) ?? found; };
  const sorted = (set) => [...set].sort((a, b) => rank.get(a) - rank.get(b)); // 늘 같은 차례로 더해 같은 과목 구성이면 값도 똑같게 합니다

  const depts = [], df = new Map(), odd = new Set();
  for (const d of ref.departments || []) {
    const items = new Set();
    for (const s of d.subjects || []) { const c = canon(s); if (c === null) odd.add(s); else items.add(c); }
    if (!items.size) continue; // 견줄 과목이 없는 학과
    depts.push({ name: d.name, area: d.area || "", items: sorted(items), set: items });
    for (const c of items) df.set(c, (df.get(c) || 0) + 1);
  }
  const n = depts.length, idf = new Map([...df].map(([c, k]) => [c, Math.log(n / k)]));
  const members = (c) => (LANGUAGE.includes(c) ? langs.filter((x) => group.get(x) === c) : [c]); // 범주로 묶은 이름이면 그 안의 과목들
  const index = { n, df, idf, depts, byName: new Map(depts.map((d) => [d.name, d])), canon, members, sorted, odd: [...odd], cache: new Map() };
  made.set(ref, index);
  return index;
}

/** 코사인 유사도를 이루는 세 값: 겹치는 과목의 무게 합(dot)과 양쪽 과목의 무게 합(a, b). 유사도 = dot / √(a × b) */
export function parts(index, a, b, weight = FINAL) {
  const w = (c) => (weight === "root" ? index.idf.get(c) || 0 : WEIGHT[weight](index.idf.get(c) || 0) ** 2), one = index.sorted(new Set(a)), other = new Set(b), add = (list) => sum(list.map(w));
  return { dot: add(one.filter((c) => other.has(c))), a: add(one), b: add(index.sorted(other)) };
}

/** 두 과목 묶음의 코사인 유사도. 0은 겹치는 과목이 없음, 1은 구성이 같음. 한쪽이 비었거나 무게가 모두 0이면 0 */
export function cosine(index, a, b, weight = FINAL) {
  const x = parts(index, a, b, weight), long = Math.sqrt(x.a * x.b);
  return long > 0 ? Math.min(x.dot / long, 1) : 0;
}

/** 두 학과의 유사도. 한 번 계산한 값은 남겨 둡니다 (순서를 바꿔도 같은 값) */
export function similarity(index, a, b, weight = FINAL) {
  const x = index.byName.get(a), y = index.byName.get(b);
  if (!x || !y) return 0;
  const key = `${weight}|${[a, b].sort().join("|")}`;
  if (!index.cache.has(key)) index.cache.set(key, cosine(index, x.items, y.items, weight));
  return index.cache.get(key);
}

/** 차례대로 놓인 학과에 순위를 매깁니다. 점수가 모두 같아 가나다순으로만 갈린 학과는 같은 순위입니다 (1, 1, 3, …)
 *  → rows: 앞의 k개, more: 마지막 줄과 순위가 같은데 k개에 들지 못한 학과. 화면에서 함께 알립니다, all: 겹치는 과목이 있는 모든 학과 */
function ranked(rows, k, same) {
  for (const [i, r] of rows.entries()) r.rank = i && same(rows[i - 1], r) ? rows[i - 1].rank : i + 1;
  const top = rows.slice(0, k);
  return { rows: top, more: rows.slice(k).filter((r) => r.rank === top.at(-1)?.rank).map((r) => r.name), all: rows };
}
const rare = (index, list) => [...list].sort((a, b) => close(index.idf.get(b), index.idf.get(a))); // 드문 과목부터

/** 희망 학과 기준: 관련 과목이 가장 많이 겹치는 학과. 자기 학과와 하나도 겹치지 않는 학과는 넣지 않습니다
 *  차례: 유사도 → 공통 과목 수 → 가나다. 반올림하기 전의 값으로 견줍니다 */
export function nearest(index, name, { k = 8, weight = FINAL } = {}) {
  const base = index.byName.get(name);
  if (!base) return { rows: [], more: [], all: [] };
  const rows = index.depts.filter((d) => d.name !== name)
    .map((d) => { const shared = d.items.filter((c) => base.set.has(c)); return { name: d.name, area: d.area, size: d.items.length, shared: rare(index, shared), count: shared.length, score: similarity(index, name, d.name, weight) }; })
    .filter((r) => r.score > 0)
    .sort((a, b) => close(b.score, a.score) || b.count - a.count || abc(a.name, b.name));
  return ranked(rows, k, (a, b) => !close(a.score, b.score) && a.count === b.count);
}

/** 계획에 있는 과목을 어떻게 담겼는지로 나눕니다. own: 직접 고른 과목, auto: 추천으로 담은 과목, fixed: 학교가 정한 과목
 *  picked: 고른 과목, byAuto: 그 가운데 추천으로 담은 이름, full: 학교가 정한 과목까지 모두, common: 모두가 배우는 공통 과목(넣지 않음) */
export function splitPlan(picked, byAuto, full, common = []) {
  const mine = [...new Set(picked)], auto = new Set(byAuto), skip = new Set([...mine, ...common]);
  return { own: mine.filter((n) => !auto.has(n)), auto: mine.filter((n) => auto.has(n)), fixed: [...new Set(full)].filter((n) => !skip.has(n)) };
}

/** 내 선택 과목 기준으로 견줄 과목. 직접 고른 과목은 늘 넣고, 나머지는 켰을 때만 넣습니다 */
export const picksOf = (held, also = {}) => [...held.own, ...(also.auto ? held.auto : []), ...(also.fixed ? held.fixed : [])];

/** 고른 과목을 견줄 수 있는 것(used), 자료에 없는 이름(unknown), 어느 학과의 관련 과목에도 없는 것(unrelated)으로 나눕니다
 *  제2외국어처럼 한 범주로 묶이는 과목은 used에 한 번만 들어가고, 무엇을 묶었는지는 from에 남깁니다 */
export function sortPicks(index, picks) {
  const from = new Map(), unknown = [], unrelated = [];
  for (const p of new Set(picks)) {
    const c = index.canon(p);
    if (c === null) unknown.push(p);
    else if (!index.idf.has(c)) unrelated.push(p);
    else from.set(c, [...(from.get(c) || []), p]);
  }
  return { used: index.sorted(from.keys()), from, unknown, unrelated };
}

/** 내가 선택한 과목 기준: 모든 학과를 다시 견줍니다. 겹치는 과목이 하나도 없는 학과는 넣지 않습니다
 *  rate = 겹치는 과목 수 / 고른 과목 수, share = 겹치는 과목의 IDF 합 / 고른 과목의 IDF 합
 *  차례: 겹치는 과목 수 → share → 희망 학과(dept)와의 유사도 → 가나다 */
export function byPicks(index, picks, { dept = "", k = 8, weight = FINAL } = {}) {
  const sorted = sortPicks(index, picks), mine = new Set(sorted.used), all = sum(sorted.used.map((c) => index.idf.get(c)));
  const rows = !mine.size ? [] : index.depts
    .map((d) => { const shared = d.items.filter((c) => mine.has(c)); return { name: d.name, area: d.area, size: d.items.length, shared: rare(index, shared), count: shared.length, rate: shared.length / mine.size, share: all > 0 ? Math.min(sum(shared.map((c) => index.idf.get(c))) / all, 1) : 0, near: dept ? similarity(index, dept, d.name, weight) : 0 }; })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || close(b.share, a.share) || close(b.near, a.near) || abc(a.name, b.name));
  return { ...sorted, total: mine.size, ...ranked(rows, k, (a, b) => a.count === b.count && !close(a.share, b.share) && !close(a.near, b.near)) };
}

/** 한 학과의 관련 과목을 희망 학과(dept)와 내 계획(mine: 담은 과목 이름)에 견주어 나눕니다
 *  shared: 두 학과에 함께 있는 것, have: 내 계획에 있는 것, fresh: 희망 학과에는 없고 아직 담지도 않은 것, rest: 아직 담지 않은 것 모두 */
export function compareItems(index, name, dept, mine) {
  const items = index.byName.get(name)?.items || [], base = index.byName.get(dept)?.set || new Set(), own = new Set([...mine].map(index.canon));
  const rest = items.filter((c) => !own.has(c));
  return { shared: items.filter((c) => base.has(c)), have: items.filter((c) => own.has(c)), fresh: rest.filter((c) => !base.has(c)), rest };
}
