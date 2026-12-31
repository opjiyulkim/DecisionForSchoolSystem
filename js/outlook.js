// 어떤 과목을 우리 학교에서 언제 고를 수 있는지와, 담을 때 주의할 점.
// 학과 유사도(career.js)와 따로 셉니다. 계획을 바꾸지 않고 사본에 담아 보며, 순서와 학점은 engine.js의 판정을 그대로 씁니다.
import { TERMS, TERM_LABEL, credits, groupOf, usage, warnings } from "./engine.js";

const OVER = /과목을 고르는데 /, STRAY = /어느 그룹에도 들어 있지 않아요/, MUST = /먼저 배워야 하는/; // engine.js의 warnings가 적는 말. 테스트가 지킵니다

/** 고를 수 있는 곳만 빠르게 찾습니다. names: 찾아볼 과목("제2외국어"처럼 묶어 적은 이름이면 그 범주에 드는 과목들)
 *  → places: 선택 그룹(학교의 계획)에 있는 곳 [{ t, g, names }], taught: 선택 그룹에는 없고 2학년 시간표에만 있는 학기 */
export function seats(names, { rules, offer }) {
  const spots = new Map(), taught = new Set();
  for (const n of names) for (const t of TERMS) {
    const g = groupOf(rules[t], n);
    if (typeof g === "number") spots.set(`${t}|${g}`, { t, g, names: [...(spots.get(`${t}|${g}`)?.names || []), n] });
  }
  for (const n of names) for (const t of offer.open(n)) if (groupOf(rules[t], n) === null) taught.add(t);
  for (const { t } of spots.values()) taught.delete(t);
  return { places: [...spots.values()].sort((a, b) => TERMS.indexOf(a.t) - TERMS.indexOf(b.t) || a.g - b.g), taught: TERMS.filter((t) => taught.has(t)) };
}

/** seats에 담을 때 주의할 점을 더합니다. table: 지금 쓰는 편제표(plans.json의 한 해치). 없으면 학점은 모르는 것으로 둡니다
 *  → places: [{ t, g, names, max, left, full, credit, order, over }]
 *      full: 그룹이 찼으면 지금 담은 과목들, credit: 학점(모르면 0), order: 담으면 새로 생기는 순서 안내 [{ text, must }], over: 담으면 국어·수학·영어 상한을 넘는 학점 */
export function outlook(model, names, { plan, rules, offer, table = null, past = {} }) {
  const put = (p, n, t) => Object.fromEntries(TERMS.map((x) => [x, [...(p[x] || []).filter((y) => y !== n), ...(x === t ? [n] : [])]]));
  const { places: spots, taught } = seats(names, { rules, offer }), told = (p) => warnings(model, p, offer, rules, past).map((w) => w.text);
  const now = new Set(told(plan)), sum = (p) => (table ? credits(model, p, rules, offer, table) : null), base = sum(plan);
  const places = spots.map(({ t, g, names }) => {
    const [used, max] = usage(plan, rules, t)[g], left = Math.max(max - used, 0), n = names[0], tried = put(plan, n, t), inside = (x) => groupOf(rules[t], x) === g;
    // 이 과목을 담으면 새로 생기는 경고. 정한 수를 넘었다는 말은 full로 따로 알립니다
    const order = told(tried).filter((text) => !now.has(text) && !OVER.test(text)).map((text) => ({ text, must: MUST.test(text) }));
    // 이 그룹을 비웠을 때와 이 과목 하나만 골랐을 때의 차이가 이 과목의 학점입니다
    const bare = { ...put(plan, n), [t]: (plan[t] || []).filter((x) => !inside(x)) }, credit = base ? sum(put(bare, n, t)).total - sum(bare).total : 0;
    const next = left && base && base.coreState !== "over" ? sum(tried) : null;
    return { t, g, names, max, left, full: left ? [] : (plan[t] || []).filter(inside), credit, order, over: next?.coreState === "over" ? next.over : 0 };
  });
  return { places, taught };
}

/** 지금 계획에서 신청하기 전에 정리해야 할 것. 진로 탐색을 막지는 않고, 확정되지 않은 계획이라고 알리는 데 씁니다
 *  crowd: 정한 수보다 많이 담은 그룹, stray: 그 학기의 그룹에 없는 과목, order: 꼭 지켜야 하는 순서가 어긋난 과목 (모두 문장), blank: 선택 그룹을 모르는 2·3학년 학기
 *  앞 과목을 여는 학기의 그룹을 몰라 확실하지 않은 순서(unsure)는 넣지 않습니다. 학교가 모두에게 가르치는 과목일 수 있습니다 */
export function planIssues(model, { plan, rules, offer, past = {} }) {
  const all = warnings(model, plan, offer, rules, past), pick = (re) => all.filter((w) => re.test(w.text) && !w.unsure).map((w) => w.text);
  return { crowd: pick(OVER), stray: pick(STRAY), order: pick(MUST), blank: TERMS.filter((t) => t[0] !== "1" && !rules[t]).map((t) => TERM_LABEL[t]) };
}
