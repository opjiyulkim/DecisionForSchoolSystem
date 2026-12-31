// 어떤 과목을 우리 학교에서 언제 고를 수 있는지와, 담을 때 주의할 점.
// 학과 유사도(career.js)와 따로 셉니다. 계획을 바꾸지 않고 사본에 담아 보며, 순서와 학점은 engine.js의 판정을 그대로 씁니다.
import { TERMS, credits, groupOf, usage, warnings } from "./engine.js";

/** names: 찾아볼 과목. "제2외국어"처럼 묶어 적은 이름이면 그 범주에 드는 과목들
 *  table: 지금 쓰는 편제표(plans.json의 한 해치). 없으면 학점은 모르는 것으로 둡니다
 *  → places: 선택 그룹에서 고를 수 있는 곳 [{ t, g, names, max, left, full, credit, order, over }]
 *      full: 그룹이 찼으면 지금 담은 과목들, credit: 학점(모르면 0), order: 담으면 새로 생기는 순서 안내, over: 담으면 국어·수학·영어 상한을 넘는 학점
 *    taught: 선택 그룹에는 없고 2학년 시간표에만 있는 학기 */
export function outlook(model, names, { plan, rules, offer, table = null, past = {} }) {
  const spots = new Map(), taught = new Set();
  const put = (p, n, t) => Object.fromEntries(TERMS.map((x) => [x, [...(p[x] || []).filter((y) => y !== n), ...(x === t ? [n] : [])]]));
  for (const n of names) for (const t of TERMS) {
    const g = groupOf(rules[t], n);
    if (typeof g === "number") spots.set(`${t}|${g}`, { t, g, names: [...(spots.get(`${t}|${g}`)?.names || []), n] });
  }
  for (const n of names) for (const t of offer.open(n)) if (groupOf(rules[t], n) === null) taught.add(t);
  for (const { t } of spots.values()) taught.delete(t);
  const now = new Set(warnings(model, plan, offer, rules, past).map((w) => w.text)), sum = (p) => (table ? credits(model, p, rules, offer, table) : null), base = sum(plan);
  const places = [...spots.values()].map(({ t, g, names }) => {
    const [used, max] = usage(plan, rules, t)[g], left = Math.max(max - used, 0), n = names[0], tried = put(plan, n, t), inside = (x) => groupOf(rules[t], x) === g;
    // 이 과목을 담으면 새로 생기는 경고. 정한 수를 넘었다는 말은 full로 따로 알립니다
    const order = warnings(model, tried, offer, rules, past).filter((w) => !now.has(w.text) && !/과목을 고르는데 /.test(w.text)).map((w) => w.text);
    // 이 그룹을 비웠을 때와 이 과목 하나만 골랐을 때의 차이가 이 과목의 학점입니다
    const bare = { ...put(plan, n), [t]: (plan[t] || []).filter((x) => !inside(x)) }, credit = base ? sum(put(bare, n, t)).total - sum(bare).total : 0;
    const next = left && base && base.coreState !== "over" ? sum(tried) : null;
    return { t, g, names, max, left, full: left ? [] : (plan[t] || []).filter(inside), credit, order, over: next?.coreState === "over" ? next.over : 0 };
  });
  return { places, taught: TERMS.filter((t) => taught.has(t)) };
}
