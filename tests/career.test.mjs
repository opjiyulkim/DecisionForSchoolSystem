// "다른 진로도 알아보기": 학과 유사도(career.js)와 우리 학교에서 고를 수 있는지(outlook.js)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as C from "../js/career.js";
import * as E from "../js/engine.js";
import * as V from "../js/career-view.js";
import { chances, outlook, planIssues, seats } from "../js/outlook.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../assets/data/${n}`, import.meta.url)));
const ref = load("reference.json"), schools = load("schools.json"), plans = load("plans.json").schools;
const X = C.careerIndex(ref), model = E.createModel(ref, schools);
const near = (a, b, text = "", by = 1e-9) => assert.ok(Math.abs(a - b) < by, `${text} ${a} ≠ ${b}`);
const names = (r) => r.rows.map((x) => x.name);
const EIGHT = ["생명과학", "화학", "생물의 유전", "세포와 물질대사", "화학 반응의 세계", "물질과 에너지", "기하", "미적분Ⅱ"];

/** 손으로 따라 계산할 수 있는 작은 자료. 과목 "가"~"마"와 외국어 두 개 */
const small = (departments, extra = {}) => ({
  subjects: [...["가", "나", "다", "라", "마"].map((name) => ({ name, group: "과학" })), ...["일본어", "일본어 회화", "심화 일본어", "일본 문화", "중국어", "중국어 회화", "심화 중국어", "중국 문화", "한문"].map((name) => ({ name, group: "제2외국어/한문" }))],
  departments: Object.entries(departments).map(([name, subjects]) => ({ name, area: "공학", subjects })), renamed: {}, ...extra,
});

test("작은 자료에서 손으로 계산한 값과 같다", () => {
  // 학과 4개. 가: 3개 학과, 나: 2개, 다: 1개, 라: 1개, 마: 1개
  const x = C.careerIndex(small({ 갑학과: ["가", "나", "다"], 을학과: ["가", "나"], 병학과: ["가", "라"], 정학과: ["마"] }));
  const g = Math.log(4 / 3), n = Math.log(4 / 2), one = Math.log(4 / 1);
  assert.equal(x.n, 4);
  assert.deepEqual([...x.df], [["가", 3], ["나", 2], ["다", 1], ["라", 1], ["마", 1]]);
  for (const [c, v] of [["가", 0.287682], ["나", 0.693147], ["다", 1.386294]]) near(x.idf.get(c), v, `IDF ${c}`, 1e-6);
  // √IDF: 겹치는 과목의 IDF 합 ÷ √(갑의 IDF 합 × 을의 IDF 합)
  near(C.similarity(x, "갑학과", "을학과", "root"), (g + n) / Math.sqrt((g + n + one) * (g + n)), "√IDF 갑·을");
  near(C.similarity(x, "갑학과", "을학과", "root"), 0.643704, "√IDF 갑·을 값", 1e-6); // 0.980829 ÷ √(2.367124 × 0.980829)
  near(C.similarity(x, "갑학과", "병학과", "root"), g / Math.sqrt((g + n + one) * (g + one)), "√IDF 갑·병");
  // IDF: 겹치는 과목의 IDF² 합 ÷ √(…)
  near(C.similarity(x, "갑학과", "을학과", "idf"), (g * g + n * n) / Math.sqrt((g * g + n * n + one * one) * (g * g + n * n)), "IDF 갑·을");
  assert.deepEqual(names(C.nearest(x, "갑학과")), ["을학과", "병학과"], "겹치는 과목이 없는 정학과는 넣지 않는다");
  // 내 선택 과목 {가, 나, 라}: 을은 2과목, 병은 2과목. 병이 드문 과목(라)을 가져 앞선다
  const p = C.byPicks(x, ["가", "나", "라"]);
  assert.deepEqual(p.rows.map((r) => [r.name, r.count, r.rank]), [["병학과", 2, 1], ["을학과", 2, 2], ["갑학과", 2, 3]], "갑과 을은 가중 일치율이 같고, 관련 과목이 적은 을의 가중 자카드가 크다");
  near(p.rows[0].rate, 2 / 3); near(p.rows[0].share, (g + one) / (g + n + one)); near(p.rows[1].share, (g + n) / (g + n + one));
});

test("과목 구성이 같으면 유사도가 정확히 1, 겹치지 않으면 0", () => {
  for (const w of ["root", "idf"]) {
    for (const d of X.depts) assert.equal(C.cosine(X, d.items, d.items, w), 1, d.name);
    assert.equal(C.similarity(X, "경제학과", "무역·유통학과", w), 1);
    assert.equal(C.cosine(X, ["물리학", "기하"], ["세계사", "정치"], w), 0);
  }
  const zero = X.depts.flatMap((a) => X.depts.filter((b) => b.name !== a.name && !a.items.some((c) => b.set.has(c))).map((b) => [a.name, b.name]));
  assert.ok(zero.length, "실제 자료에도 하나도 겹치지 않는 학과가 있다");
  for (const [a, b] of zero) { assert.equal(C.similarity(X, a, b), 0); assert.ok(!C.nearest(X, a, { k: X.n }).all.some((r) => r.name === b), "0인 학과로 목록을 채우지 않는다"); }
});

test("코사인 유사도는 견주는 차례를 바꿔도 같고 0과 1 사이다", () => {
  for (const w of ["root", "idf"]) for (const a of X.depts) for (const b of X.depts) {
    const x = C.cosine(X, a.items, b.items, w);
    assert.equal(x, C.cosine(X, b.items, a.items, w), `${a.name}·${b.name}`);
    assert.ok(x >= 0 && x <= 1);
    assert.equal(C.similarity(X, a.name, b.name, w), x);
  }
});

test("자기 학과는 빼고, 구성이 똑같은 다른 학과는 남긴다", () => {
  for (const d of X.depts) {
    const r = C.nearest(X, d.name);
    assert.ok(r.rows.length <= 8 && !r.all.some((x) => x.name === d.name), d.name);
    assert.ok(r.rows.every((x) => x.score > 0 && x.count === x.shared.length && x.count > 0));
    for (const [i, x] of r.rows.entries()) if (i) assert.ok(r.rows[i - 1].score > x.score - 1e-12, "점수가 큰 차례");
  }
  assert.deepEqual(names(C.nearest(X, "기계공학과")).slice(0, 2), ["전기공학과", "제어계측공학과"], "관련 과목이 같은 학과");
  assert.deepEqual(C.nearest(X, "기계공학과").rows.map((x) => x.rank), [1, 1, 3, 4, 4, 6, 7, 8]);
  assert.deepEqual(C.nearest(X, "기계공학과").more, ["토목공학과"], "8위와 점수가 같은데 들지 못한 학과");
});

test("점수가 같으면 공통 과목 수, 가나다순이고 학과를 적은 차례에 흔들리지 않는다", () => {
  const list = { 하학과: ["가", "나"], 나학과: ["가", "나"], 다학과: ["가", "나"], 가학과: ["가", "나"], 큰학과: ["가", "나", "다", "라"], 다른학과: ["마"] };
  const flip = Object.fromEntries(Object.entries(list).reverse());
  const want = ["가학과", "나학과", "다학과"];
  for (const d of [list, flip]) {
    const r = C.nearest(C.careerIndex(small(d)), "하학과");
    assert.deepEqual(names(r).slice(0, 3), want); assert.deepEqual(r.rows.map((x) => x.rank), [1, 1, 1, 4]);
  }
  // 점수가 같아도 공통 과목이 많은 학과가 먼저다. 8개 학과에서 가는 2곳(ln 4), 나와 다는 4곳(ln 2)에 나와 {가}와 {나, 다}의 점수가 같다
  const tie = C.nearest(C.careerIndex(small({ 기준학과: ["가", "나", "다"], 가학과: ["가"], 하학과: ["나", "다"], ㄱ: ["나", "라"], ㄴ: ["나", "라"], ㄷ: ["다", "마"], ㄹ: ["다", "마"], ㅁ: ["라"] })), "기준학과").rows.slice(0, 2);
  near(tie[0].score, tie[1].score); assert.deepEqual(tie.map((r) => [r.name, r.count, r.rank]), [["하학과", 2, 1], ["가학과", 1, 2]]);
  // 실제 자료의 차례를 뒤집어도 모든 학과의 결과가 같다
  const back = C.careerIndex({ ...ref, departments: [...ref.departments].reverse().map((d) => ({ ...d, subjects: [...d.subjects].reverse() })) });
  for (const d of X.depts) assert.deepEqual(C.nearest(back, d.name).rows.map((r) => [r.name, r.score]), C.nearest(X, d.name).rows.map((r) => [r.name, r.score]), d.name);
  assert.deepEqual(names(C.byPicks(back, [...EIGHT].reverse())), names(C.byPicks(X, EIGHT)));
  // 반올림하면 같아 보여도 반올림하기 전의 값으로 놓는다
  for (const d of X.depts) { const s = C.nearest(X, d.name, { k: X.n }).all; for (let i = 1; i < s.length; i++) if (s[i - 1].score.toFixed(2) === s[i].score.toFixed(2)) assert.ok(s[i - 1].score > s[i].score - 1e-12); }
});

test("겹쳐 적힌 과목, 이름이 바뀐 과목, 띄어쓰기 차이를 하나로 센다", () => {
  const x = C.careerIndex(small({ 갑학과: ["가", "가", " 가 "], 을학과: ["가", "나"] }, { renamed: { "예전 나": "나" } }));
  assert.deepEqual(x.byName.get("갑학과").items, ["가"]); assert.equal(x.df.get("가"), 2);
  assert.equal(x.canon("예전 나"), "나"); assert.equal(X.canon("미적분II"), "미적분Ⅱ"); assert.equal(X.canon("기술 가정"), "기술·가정"); assert.equal(X.canon("기후변화와 환경 생태"), "기후변화와 환경생태");
  const once = C.byPicks(X, ["물리학", "화학"]), twice = C.byPicks(X, ["물리학", "화학", "물리학"]);
  assert.equal(twice.total, 2); assert.deepEqual(twice, once);
  assert.deepEqual(X.odd, [], "학과의 관련 과목은 모두 과목 자료에 있는 이름");
  assert.equal(X.n, ref.departments.length, "학과 수는 자료에서 읽는다");
});

test("빈 자료와 0으로 나누는 경우에도 숫자가 깨지지 않는다", () => {
  for (const data of [{}, small({}), small({ 갑학과: [] }), small({ 갑학과: ["없는 과목"] })]) {
    const x = C.careerIndex(data);
    assert.equal(x.n, 0); assert.deepEqual(C.nearest(x, "갑학과"), { rows: [], more: [], all: [] }); assert.deepEqual(C.byPicks(x, ["가"]).rows, []);
  }
  const alone = C.careerIndex(small({ 갑학과: ["가"], 을학과: ["가"] })); // 모든 학과에 나오는 과목뿐이라 IDF가 모두 0
  assert.equal(alone.idf.get("가"), 0); assert.equal(C.similarity(alone, "갑학과", "을학과"), 0);
  const p = C.byPicks(alone, ["가"]); assert.deepEqual(p.rows.map((r) => [r.name, r.count, r.rate, r.share]), [["갑학과", 1, 1, 0], ["을학과", 1, 1, 0]]); assert.deepEqual(p.rows.map((r) => r.jac), [0, 0]);
  assert.equal(C.cosine(X, [], ["물리학"]), 0); assert.equal(C.similarity(X, "없는 학과", "의예과"), 0); assert.deepEqual(C.nearest(X, "").rows, []);
  assert.deepEqual([C.byPicks(X, []).total, C.byPicks(X, []).rows], [0, []], "고른 과목이 없으면 결과를 만들지 않는다");
  for (const d of X.depts) for (const r of [...C.nearest(X, d.name, { k: X.n }).all, ...C.byPicks(X, EIGHT, { dept: d.name, k: X.n }).all]) for (const v of [r.score ?? 0, r.rate ?? 0, r.share ?? 0, r.near ?? 0, r.jac ?? 0]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
});

test("제2외국어는 언어가 여럿이어도 범주마다 하나로 센다", () => {
  assert.deepEqual(["일본어", "중국어 회화", "심화 독일어", "프랑스어권 문화", "러시아 문화", "제2외국어"].map(X.canon), ["제2외국어", "제2외국어 회화", "심화 제2외국어", "제2외국어권 문화", "제2외국어권 문화", "제2외국어"]);
  assert.deepEqual(["한문", "한문 고전 읽기", "언어생활과 한자"].map(X.canon), ["한문", "한문 고전 읽기", "언어생활과 한자"], "한문은 외국어 범주가 아니다");
  const one = C.byPicks(X, ["세계사", "일본어"]), many = C.byPicks(X, ["세계사", "일본어", "중국어", "독일어", "아랍어"]);
  assert.equal(many.total, 2); assert.deepEqual(many.rows, one.rows, "외국어를 여러 개 골라도 점수가 오르지 않는다");
  assert.deepEqual(many.from.get("제2외국어"), ["일본어", "중국어", "독일어", "아랍어"]);
  // 언어 이름을 줄줄이 적은 학과와 "제2외국어"라고 적은 학과의 벡터가 같다
  const x = C.careerIndex(small({ 갑학과: ["가", "제2외국어"], 을학과: ["가", "일본어", "중국어"], 병학과: ["나"] }));
  assert.equal(C.similarity(x, "갑학과", "을학과"), 1); assert.equal(x.df.get("제2외국어"), 2);
  // 자료의 외국어 과목은 네 범주 어딘가에 하나씩 들어간다
  const langs = ref.subjects.filter((s) => s.group === "제2외국어/한문" && !/한문|한자/.test(s.name)).map((s) => s.name);
  assert.deepEqual(C.LANGUAGE.flatMap(X.members).sort(), [...langs].sort()); assert.equal(new Set(C.LANGUAGE.map((c) => X.members(c).length)).size, 1);
});

test("자료에 없는 과목은 미분류로 두고 분석에서 뺀 개수를 알 수 있다", () => {
  const extra = ref.extras.find((n) => X.canon(n) === null), r = C.byPicks(X, ["물리학", extra, "고급 물리학", "세상에 없는 과목"]);
  assert.equal(r.total, 1); assert.deepEqual(r.unknown, [extra, "세상에 없는 과목"]); assert.deepEqual(r.unrelated, ["고급 물리학"]);
  assert.deepEqual(r.rows, C.byPicks(X, ["물리학"]).rows);
  const only = C.byPicks(X, ["고급 물리학"]); assert.deepEqual([only.total, only.rows.length], [0, 0]);
  for (const c of X.df.keys()) assert.ok(C.LANGUAGE.includes(c) || model.byName.has(c), "없는 과목을 만들지 않는다");
});

/** 학교의 편제표를 불러온 상태 */
function open(code, year) {
  const offer = E.schoolOffer(model, model.schools.find((s) => s[3] === code)), rules = E.usePlan(model, plans[code], year, {});
  return { offer, rules, table: plans[code][year], plan: Object.fromEntries(E.TERMS.map((t) => [t, []])) };
}
const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") freeze(v); return Object.freeze(o); };

test("학교를 바꿔도 희망 학과 기준의 유사도와 차례는 그대로다", () => {
  const before = JSON.stringify(X.depts.map((d) => C.nearest(X, d.name)));
  for (const [code, year] of [["7530879", "2026"], ["7150396", "2026"], ["7530764", "2027"]]) {
    const s = open(code, year);
    for (const c of C.byPicks(X, [...s.offer.all]).used) outlook(model, X.members(c), s);
    assert.equal(C.careerIndex(model.ref), X, "벡터와 IDF는 한 번만 만든다");
    assert.equal(JSON.stringify(X.depts.map((d) => C.nearest(X, d.name))), before, code);
  }
  const size = X.cache.size; C.nearest(X, "의예과"); assert.equal(X.cache.size, size, "계산한 유사도를 다시 쓴다");
});

test("직접 고른 과목을 바꾸면 결과가 바뀌고, 학과 기준 8위 밖의 학과도 나온다", () => {
  const science = C.byPicks(X, EIGHT, { dept: "기계공학과" }), society = C.byPicks(X, ["정치", "법과 사회", "경제", "국제 관계의 이해"], { dept: "기계공학과" });
  assert.notDeepEqual(names(science), names(society)); assert.equal(science.rows[0].count, 8);
  const eight = names(C.nearest(X, "기계공학과")), out = names(science).filter((n) => !eight.includes(n));
  assert.equal(out.length, 8, `학과 기준 8위 밖에서 나온 학과: ${out}`);
  assert.equal(science.all.length + 1, C.byPicks(X, EIGHT).all.length, "희망 학과만 빼고 모든 학과를 다시 견준다");
  const less = C.byPicks(X, EIGHT.slice(0, 7), { dept: "기계공학과" }); assert.equal(less.total, 7); assert.notDeepEqual(less.rows, science.rows);
  // 앞의 것이 같을 때만 다음 것을 본다
  for (const [sort, keys] of Object.entries(C.SORTS)) for (const dept of ["의예과", "기계공학과"]) { const a = C.byPicks(X, [...EIGHT, "세계사", "정보"], { dept, sort }).all; for (let i = 1; i < a.length; i++) { const [x, y] = [a[i - 1], a[i]], key = keys.map((k) => x[k] - y[k]).find((d) => Math.abs(d) > 1e-12); assert.ok(key === undefined ? x.name.localeCompare(y.name, "ko") < 0 && x.rank === y.rank : key > 0 && x.rank < y.rank, `${sort}: ${x.name} → ${y.name}`); } }
});

test("추천으로 담은 과목과 학교가 정한 과목은 켰을 때만 센다", () => {
  const { offer, rules, plan } = open("7530879", "2026"), dept = ref.departments.find((d) => d.name === "기계공학과");
  const own = { ...plan, "2-1": ["세계사"] }, full = E.autoFill(model, E.recommend(model, { offer, dept, targets: [], rules }), offer, own, rules);
  const auto = [...E.planned(full)].filter((n) => n !== "세계사"); assert.ok(auto.length > 3);
  const held = C.splitPlan(E.planned(full), auto, E.planned(E.withFixed(full, rules, offer)), E.COMMON);
  assert.deepEqual(held.own, ["세계사"]); assert.deepEqual([...held.auto].sort(), [...auto].sort());
  assert.ok(held.fixed.includes("대수") && held.fixed.includes("정보") && !held.fixed.some((n) => E.COMMON.includes(n) || E.planned(full).has(n)));
  assert.deepEqual(C.picksOf(held), ["세계사"], "처음에는 직접 고른 과목만");
  assert.deepEqual(C.picksOf(held, { auto: true }), ["세계사", ...held.auto]); assert.deepEqual(C.picksOf(held, { fixed: true }), ["세계사", ...held.fixed]);
  const [a, b, c] = [{}, { auto: true }, { auto: true, fixed: true }].map((also) => C.byPicks(X, C.picksOf(held, also)).total); assert.ok(a === 1 && b > a && c > b);
  // 추천으로 담은 과목을 손대면 직접 고른 과목이 된다
  assert.deepEqual(C.splitPlan(E.planned(full), auto.slice(1), [], []).own.length, 2);
});

test("희망 학과와 내 계획에 견주어 과목을 나눈다", () => {
  const r = C.compareItems(X, "의예과", "기계공학과", ["물리학", "생명과학", "일본어"]), all = X.byName.get("의예과").items;
  assert.deepEqual([...new Set([...r.have, ...r.rest])].sort(), [...all].sort()); assert.deepEqual(r.have, all.filter((c) => ["물리학", "생명과학"].includes(c)));
  assert.ok(r.shared.every((c) => X.byName.get("기계공학과").set.has(c)) && r.fresh.every((c) => !X.byName.get("기계공학과").set.has(c) && !r.have.includes(c)));
  assert.deepEqual(C.compareItems(X, "통번역학과", "", ["일본어"]).have, X.byName.get("통번역학과").items.filter((c) => c === "제2외국어"));
  assert.deepEqual(C.compareItems(X, "없는 학과", "의예과", []), { shared: [], have: [], fresh: [], rest: [] });
});

test("우리 학교에서 고를 수 있는 학기, 순서, 그룹, 학점을 계획을 바꾸지 않고 알려 준다", () => {
  const s = open("7530879", "2026"); s.plan["2-1"] = ["물리학", "화학", "사회와 문화"]; freeze(s.plan); freeze(s.rules);
  const at = (names, more = {}) => outlook(model, names, { ...s, ...more });
  assert.deepEqual(at(["역학과 에너지"]), { places: [{ t: "2-2", g: 0, names: ["역학과 에너지"], max: 3, left: 3, full: [], credit: 3, order: [], over: 0 }], taught: [] });
  const full = at(["생명과학"]).places[0]; assert.deepEqual([full.left, full.full], [0, ["물리학", "화학", "사회와 문화"]]); assert.deepEqual(full.order, [], "정한 수를 넘는다는 말은 순서 안내에 섞지 않는다");
  const cell = at(["세포와 물질대사"]).places[0].order; assert.match(cell[0].text, /「생명과학」을 먼저 배워야 하는 과목/); assert.equal(cell[0].must, true, "꼭 지켜야 하는 순서");
  assert.deepEqual(at(X.members("제2외국어")).places.map((p) => [p.t, p.names]), [["2-1", ["중국어", "일본어"]]]);
  assert.deepEqual(at(["음악 감상과 비평"]).places.map((p) => p.t), ["2-2", "3-1"], "두 학기에 여는 과목");
  assert.deepEqual(at(["고급 물리학"]), { places: [], taught: [] });
  assert.equal(at(["역학과 에너지"], { table: null }).places[0].credit, 0, "학점을 모르면 0");
  // 선택 그룹이 없으면 2학년 시간표에만 있는 것으로 나눈다. 끈 학기는 보지 않는다
  const bare = at(["물리학"], { rules: {}, plan: Object.fromEntries(E.TERMS.map((t) => [t, []])) }); assert.deepEqual(bare, { places: [], taught: s.offer.terms("물리학") }); assert.ok(bare.taught.length);
  const off = E.schoolOffer(model, model.schools.find((x) => x[3] === "7530879"), ["2-1"]); assert.ok(!at(["물리학"], { rules: {}, offer: off, plan: {} }).taught.includes("2-1"));
});

test("담으면 국어·수학·영어 학점이 상한을 넘는 과목을 알린다", () => {
  // 상한까지 채운 계획을 찾아, 한 과목 더 담았을 때의 판정이 졸업 학점 점검과 같은지 본다
  let found = 0;
  for (const [code, years] of Object.entries(plans)) {
    if (found > 40) break;
    for (const year of Object.keys(years)) {
      const s = open(code, year); if (!E.credits(model, s.plan, s.rules, s.offer, s.table)) continue;
      for (const t of E.TERMS) for (const [g, max] of (s.rules[t]?.n || []).entries()) { const list = Object.keys(s.rules[t].set).filter((n) => s.rules[t].set[n] === g).sort((a, b) => (model.area(a) < 3 ? 0 : 1) - (model.area(b) < 3 ? 0 : 1)); for (const n of list) if (s.plan[t].filter((x) => list.includes(x)).length < max - (t === "3-2" ? 1 : 0) && !E.planned(s.plan).has(n)) s.plan[t].push(n); }
      const now = E.credits(model, s.plan, s.rules, s.offer, s.table); if (now.coreState === "over") continue;
      for (const n of Object.keys(s.rules["3-2"]?.set || {})) for (const p of E.planned(s.plan).has(n) ? [] : outlook(model, [n], s).places.filter((p) => p.t === "3-2" && p.left)) {
        const next = E.credits(model, { ...s.plan, "3-2": [...s.plan["3-2"], n] }, s.rules, s.offer, s.table);
        assert.equal(p.over, next.coreState === "over" ? next.over : 0, `${code} ${year} ${n}`); found += p.over > 0;
      }
    }
  }
  assert.ok(found > 0, "상한을 넘는 경우를 실제로 찾았다");
});

test("실제 자료: 네 학과의 상위 8개와 여덟 과목을 고른 학생", () => {
  const want = {
    기계공학과: [["전기공학과", 19, 1], ["제어계측공학과", 19, 1], ["로봇공학과", 19, 0.976], ["자동차공학과", 19, 0.935], ["전자공학과", 19, 0.935], ["항공우주공학과", 19, 0.877], ["산업공학과", 17, 0.743], ["교통공학과", 17, 0.73]],
    의예과: [["약학과", 17, 0.935], ["치의예과", 15, 0.916], ["수의학과", 16, 0.91], ["생명과학과", 14, 0.804], ["식품공학과", 15, 0.794], ["임상병리학과", 13, 0.772], ["화장품과학과", 13, 0.734], ["한의예과", 15, 0.728]],
    경영학과: [["금융보험학과", 32, 0.973], ["경제학과", 32, 0.952], ["무역·유통학과", 32, 0.952], ["세무·회계학과", 32, 0.927], ["호텔·관광경영학과", 30, 0.919], ["행정학과", 21, 0.653], ["법학과", 21, 0.626], ["보건행정학과", 21, 0.578]],
    국어국문학과: [["철학과", 14, 0.631], ["신문방송학과", 12, 0.622], ["동양어학과", 13, 0.594], ["고고학과", 11, 0.576], ["문예창작학과", 9, 0.535], ["사학과", 10, 0.478], ["문화재보존학과", 11, 0.439], ["문화콘텐츠학과", 15, 0.43]],
  };
  for (const [dept, rows] of Object.entries(want)) assert.deepEqual(C.nearest(X, dept).rows.map((r) => [r.name, r.count, Math.round(r.score * 1000) / 1000]), rows, dept);
  const none = C.byPicks(X, EIGHT), med = C.byPicks(X, EIGHT, { dept: "의예과" }), mech = C.byPicks(X, EIGHT, { dept: "기계공학과" }), by = (dept) => names(C.byPicks(X, EIGHT, { dept, sort: "near" }));
  assert.equal(none.all.filter((r) => r.count === 8).length, 15, "여덟 과목이 모두 관련 과목인 학과는 15곳");
  assert.deepEqual(names(none), ["치의예과", "화장품과학과", "신소재공학과", "생명과학과", "의예과", "화학과", "수의학과", "약학과"]); assert.deepEqual(names(mech), names(none));
  assert.deepEqual(names(med), ["치의예과", "화장품과학과", "신소재공학과", "생명과학과", "화학과", "수의학과", "약학과", "생명공학과"]);
  assert.deepEqual(by("의예과"), ["약학과", "치의예과", "수의학과", "생명과학과", "식품공학과", "화장품과학과", "한의예과", "신소재공학과"]);
  assert.deepEqual(by("기계공학과"), ["해양공학과", "융합학과", "환경공학과", "신소재공학과", "화학과", "화장품과학과", "생명공학과", "식품공학과"]);
  assert.deepEqual([med.home.name, med.home.count, med.home.at, mech.home.count, mech.home.at], ["의예과", 8, 5, 5, 35]);
});

// ---------- 개선한 개인 분석 ----------

test("학과끼리의 유사도 7,021쌍이 처음 만든 것과 같다", () => {
  const pairs = X.depts.flatMap((a, i) => X.depts.slice(i + 1).map((b) => [a, b]));
  assert.equal(pairs.length, (X.n * (X.n - 1)) / 2);
  // 정의대로 다시 계산한 값과 견준다
  for (const [a, b] of pairs) { const w = (list) => list.reduce((x, c) => x + Math.log(X.n / X.df.get(c)), 0); near(C.similarity(X, a.name, b.name), w(a.items.filter((c) => b.set.has(c))) / Math.sqrt(w(a.items) * w(b.items)), `${a.name}·${b.name}`); }
  // 자료가 그대로이면 커밋 c327b9a의 값과 아홉 자리까지 같다
  if (ref.stamp === "7c36dfc3") assert.equal(createHash("sha256").update(pairs.map(([a, b]) => `${a.name}|${b.name}|${C.similarity(X, a.name, b.name).toFixed(9)}`).join("\n")).digest("hex"), "d472b666d8f3b7ca3888799921fad4246a21da044045e09269fc305319e4f542");
});

test("가중 자카드 유사도: 손계산, 같은 집합 1, 겹치지 않으면 0, 빈 집합과 IDF 0", () => {
  const x = C.careerIndex(small({ 갑학과: ["가", "나", "다"], 을학과: ["가", "나"], 병학과: ["가", "라"], 정학과: ["마"] })), g = Math.log(4 / 3), n = Math.log(2), one = Math.log(4);
  // {가, 나, 라}와 갑{가, 나, 다}: 겹침 가+나, 합집합 가+나+다+라
  near(C.jaccard(x, ["가", "나", "라"], ["가", "나", "다"]), (g + n) / (g + n + one + one)); near(C.jaccard(x, ["가", "나", "라"], ["가", "나", "다"]), 0.261316, "0.980829 ÷ 3.753418", 1e-6);
  for (const d of X.depts) { assert.equal(C.jaccard(X, d.items, d.items), 1); assert.equal(C.jaccard(X, d.items, [...d.items].reverse()), 1); assert.equal(C.jaccard(X, d.items, []), 0); }
  assert.equal(C.jaccard(X, ["물리학"], ["세계사"]), 0); assert.equal(C.jaccard(X, [], []), 0);
  const flat = C.careerIndex(small({ 갑학과: ["가", "나"], 을학과: ["가"] })); assert.equal(flat.idf.get("가"), 0, "모든 학과에 나오는 과목의 무게는 0"); assert.equal(C.jaccard(flat, ["가"], ["가"]), 0);
  const both = C.byPicks(flat, ["가", "나"]); assert.deepEqual(both.rows.map((r) => [r.name, r.count, r.share, r.jac]), [["갑학과", 2, 1, 1], ["을학과", 1, 0, 0]]);
  // 언제나 자카드 ≤ 가중 일치율
  for (const picks of [EIGHT, ["세계사", "일본어", "중국어", "정치"], ["확률과 통계"]]) for (const r of C.byPicks(X, picks).all) assert.ok(r.jac <= r.share + 1e-12 && r.jac > 0, r.name);
});

test("희망 학과를 바꿔도 많이 겹치는 순에서는 다른 학과끼리의 차례가 그대로다", () => {
  for (const picks of [EIGHT, ["물리학", "화학"], ["세계사", "정치", "경제", "사회와 문화"], [...EIGHT, "세계사", "정보", "물리학", "경제", "일본어", "문학과 영상", "인간과 심리", "보건"]]) {
    const full = C.byPicks(X, picks).all, base = full.map((r) => r.name);
    for (const d of X.depts) { const r = C.byPicks(X, picks, { dept: d.name }); assert.deepEqual(r.all.map((x) => x.name), base.filter((n) => n !== d.name), d.name); assert.ok(!r.rows.some((x) => x.name === d.name)); assert.equal(r.rows.length, Math.min(8, r.all.length), "희망 학과를 뺀 자리를 다음 학과로 채운다"); assert.equal(r.home.name, d.name); assert.equal(r.home.at, full.find((x) => x.name === d.name)?.rank || 0, d.name); }
  }
  assert.notDeepEqual(names(C.byPicks(X, EIGHT, { dept: "의예과", sort: "near" })), names(C.byPicks(X, EIGHT, { dept: "기계공학과", sort: "near" })), "가까운 순은 희망 학과를 따른다");
  const no = C.byPicks(X, EIGHT, { sort: "near" }); assert.deepEqual(names(no), names(C.byPicks(X, EIGHT))); assert.equal(no.home, null); assert.ok(no.rows.every((r) => r.near === null), "희망 학과가 없으면 그 유사도를 쓰지 않는다");
});

test("고른 과목이 1, 2, 4, 8, 15개 이상일 때", () => {
  const more = [...EIGHT, "물리학", "정보", "세계사", "확률과 통계", "대수", "미적분Ⅰ", "보건", "독서와 작문"];
  for (const k of [1, 2, 4, 8, 16]) { const r = C.byPicks(X, more.slice(0, k)); assert.equal(r.total, k); assert.ok(r.rows.length === 8 && r.rows.every((x) => x.rate === x.count / k && x.rank >= 1)); for (let i = 1; i < 8; i++) assert.ok(r.rows[i].count <= r.rows[i - 1].count); }
  const one = C.byPicks(X, ["생명과학"]); assert.equal(one.all.length, X.df.get("생명과학")); assert.ok(one.all.every((r) => r.rate === 1));
});

test("다른 계열에서 찾아보기는 관련이 적은 학과로 채우지 않는다", () => {
  const r = C.byPicks(X, EIGHT, { dept: "의예과" }), shown = names(r), far = C.elsewhere(r.all, { area: "의약", shown });
  assert.ok(far.length && far.every((g) => g.area !== "의약" && g.rows.length <= 2 && g.rows.every((x) => x.area === g.area && x.rate >= 0.5 && !shown.includes(x.name))));
  assert.ok(!far.some((g) => g.area === "인문"), "절반이 겹치는 인문 계열 학과는 없다"); assert.deepEqual(C.elsewhere([], {}), []);
  for (const g of far) for (const x of g.rows) assert.equal(r.all.find((y) => y.name === x.name).rank, x.rank, "순위와 점수를 바꾸지 않는다");
});

// ---------- 화면 (career-view.js) ----------

/** 경주여자고등학교 2026년 입학생이 의예과를 희망하며 여덟 과목을 고른 상태 */
function gyeongju(more = {}, plan = {}) {
  const s = open("8750082", "2026"); Object.assign(s.plan, { "2-1": ["생명과학", "화학"], "2-2": ["기하", "생물의 유전", "화학 반응의 세계"], "3-1": ["미적분Ⅱ", "세포와 물질대사", "물질과 에너지"] }, plan);
  const auto = more.auto || [], held = C.splitPlan(E.planned(s.plan), auto, E.planned(E.withFixed(s.plan, s.rules, s.offer)), E.COMMON);
  return { model, index: X, ...s, home: "의예과", held, also: {}, sort: "overlap", tab: "mine", area: "", opened: new Set(), past: {}, label: "2026년 입학생 편제표", example: false, ...more };
}
const strip = (html) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, " ").trim();
const wrong = /undefined|NaN|Infinity|null|\[object|적합도|합격|준비도|반드시 들어야|부족한 과목|AI가/;
const graph = (html, size) => { const svg = html.match(new RegExp(`<svg class="radial ${size}".*?</svg>`, "s"))[0]; return { svg, view: svg.match(/viewBox="([^"]+)"/)[1].split(" ").map(Number), hub: strip(svg.match(/<g class="hub">.*?<\/g>/s)[0]), lines: [...svg.matchAll(/<line class="spoke" data-dept="([^"]+)" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke-width="([^"]+)"/g)].map((m) => ({ name: m[1], x1: +m[2], y1: +m[3], x2: +m[4], y2: +m[5], w: +m[6] })), nodes: [...svg.matchAll(/<g class="node" data-dept="([^"]+)".*?<\/g>/gs)].map((m) => ({ name: m[1], text: strip(m[0]), label: m[0].match(/aria-label="([^"]+)"/)[1] })) }; };
const cards = (html) => [...html.match(/<ol class="near".*?<\/ol>/s)[0].matchAll(/<li data-dept="([^"]+)".*?<\/li>/gs)].map((m) => ({ name: m[1], text: strip(m[0]), rank: +strip(m[0]).match(/순위 (\d+)/)[1], big: strip(m[0].match(/<span class="big">.*?<\/span>/s)[0]) }));

test("방사형 노선도: 1위는 12시, 시계 방향으로 고르게, 곧은 선이 서로 만나지 않는다", () => {
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) { const at = Array.from({ length: n }, (_, i) => V.place(i, n, 0, 0, 100, 100)); near(at[0].x, 0); near(at[0].y, -100); for (let i = 1; i < n; i++) { const a = Math.atan2(at[i].y, at[i].x) - Math.atan2(at[i - 1].y, at[i - 1].x); near(((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), (2 * Math.PI) / n); } if (n > 1) { near(at.reduce((x, p) => x + p.x, 0), 0, "", 1e-6); near(at.reduce((x, p) => x + p.y, 0), 0, "", 1e-6); } }
  const html = V.careerSection(gyeongju());
  for (const [size, n, W] of [["wide", 8, 1040], ["mid", 8, 740], ["mini", 4, 338]]) { const g = graph(html, size), rows = C.byPicks(X, EIGHT, { dept: "의예과" }).rows.slice(0, n); assert.deepEqual(g.nodes.map((x) => x.name), rows.map((r) => r.name)); assert.equal(g.lines.length, n); assert.equal(g.view[2], W);
    for (const l of g.lines) { near((l.x1 - W / 2) * l.y2 - l.y1 * (l.x2 - W / 2), 0, "선은 가운데에서 곧게 뻗는다", 60); assert.ok(Math.hypot(l.x1 - W / 2, l.y1) > 50, "가운데 역을 지나지 않는다"); assert.ok(l.y2 > g.view[1] && l.y2 < g.view[1] + g.view[3]); }
    assert.doesNotMatch(g.svg, /<path|<polygon|<polyline/); }
  assert.equal(V.careerSection(gyeongju()), html, "자료가 같으면 그림도 늘 같다");
});

test("선 굵기는 점수에 비례하고 같은 점수면 같다. 그림과 목록의 순위와 숫자가 같다", () => {
  assert.deepEqual([0, 0.25, 0.5, 1].map(V.thick), [2, 3.8, 5.5, 9]);
  const mine = V.careerSection(gyeongju()), dept = V.careerSection(gyeongju({ tab: "dept" })), same = (html, word) => { const c = cards(html), g = graph(html, "wide"); assert.deepEqual(g.nodes.map((x) => x.name), c.map((x) => x.name)); g.nodes.forEach((x, i) => { assert.ok(x.text.startsWith(`${c[i].rank} ${c[i].name}`), x.text); assert.ok(x.text.includes(c[i].big.split(" ")[0]) && x.label.startsWith(`${c[i].rank}위 ${c[i].name}, `)); }); assert.match(html, word); };
  same(mine, /앞의 숫자가 뒤의 숫자에 가까울수록 선이 굵어요/); same(dept, /관련 과목 구성이 많이 겹쳐요/);
  assert.deepEqual(new Set(graph(mine, "wide").lines.map((l) => l.w)), new Set([9]), "모두 8/8이면 굵기도 같다"); assert.equal(graph(mine, "wide").hub, "내 선택 과목 8개");
  const near8 = C.nearest(X, "의예과").rows; assert.deepEqual(graph(dept, "wide").lines.map((l) => l.w), near8.map((r) => V.thick(r.score))); assert.equal(graph(dept, "wide").hub, "현재 희망 학과 의예과 관련 과목 17개");
  assert.match(mine, /노선도에는 앞의 4곳만 그렸어요/);
  for (const html of [mine, dept]) { assert.doesNotMatch(strip(html), wrong); assert.match(html, /거리와 방향에는 다른 뜻이 없어요/); }
});

test("희망 학과는 목록에서 빼고 카드로, 가까운 순은 희망 학과가 있을 때만", () => {
  const html = V.careerSection(gyeongju()); assert.match(strip(html), /현재 희망 학과 의예과 의약 8\/8 과목 일치 직접 선택한 8과목이 모두 관련돼요\. 내 계획 전체로는 관련 과목 17개 중 11개를 들어요\. 많이 겹치는 순으로는 119개 학과 가운데 5위예요/); assert.ok(!cards(html).some((c) => c.name === "의예과")); assert.equal(cards(html).length, 8);
  const near = V.careerSection(gyeongju({ sort: "near" })); assert.deepEqual(cards(near).map((c) => c.name).slice(0, 3), ["약학과", "치의예과", "수의학과"]); assert.match(strip(near), /가운데 5위예요/, "카드의 순위는 보는 차례를 바꿔도 같다");
  const none = V.careerSection(gyeongju({ home: "" })); assert.match(none, /data-sort="near"[^>]* disabled/); assert.match(none, /희망 학과를 고르면 그 학과와 가까운 순으로도 볼 수 있어요/); assert.doesNotMatch(none, /homecard/);
  assert.ok(cards(html).every((c) => (["의약"].some((a) => c.text.includes(` ${a} `)) ? !c.text.includes("다른 계열") : c.text.includes("다른 계열"))), "다른 계열이면 표시");
});

test("처음 보이는 탭은 직접 고른 과목이 다섯 개 이상이면 내 선택 과목 기준", () => {
  const tab = (more, plan) => V.analyze(gyeongju({ tab: "", ...more }, plan)).tab;
  assert.equal(tab(), "mine"); assert.equal(tab({}, { "2-2": [], "3-1": [] }), "dept"); assert.equal(tab({ home: "" }, { "2-2": [], "3-1": [] }), "mine"); assert.equal(tab({ auto: EIGHT }), "dept", "추천으로 담은 과목은 세지 않는다"); assert.equal(tab({ tab: "dept" }), "dept");
});

test("몇 과목을 분석했고 무엇을 왜 뺐는지 결과보다 먼저 적고, 분모가 맞는다", () => {
  const lab = V.careerSection(gyeongju({}, { "3-1": ["미적분Ⅱ", "세포와 물질대사", "물질과 에너지", "생명과학 실험"] })), t = strip(lab);
  assert.match(t, /직접 선택한 9과목 중 8과목을 분석했어요\./); assert.match(t, /생명과학 실험은 학과별 관련 과목 자료가 없어 이번 계산에서 제외했어요/); assert.ok(lab.indexOf("제외했어요") < lab.indexOf('class="graph"') && lab.indexOf("8과목을 분석했어요") < lab.indexOf('class="graph"')); assert.ok(cards(lab).every((c) => c.big.startsWith("8/8")));
  assert.deepEqual(cards(lab).map((c) => c.name), cards(V.careerSection(gyeongju())).map((c) => c.name), "자료가 없는 과목을 더해도 순위가 같다");
  const extra = ref.extras.find((n) => X.canon(n) === null), odd = strip(V.careerSection(gyeongju({}, { "3-2": [extra, "일본어", "중국어"] }))); assert.match(odd, /직접 선택한 11과목 중 10과목을 분석했어요/); assert.ok(odd.includes(`${extra}${E.josa(extra, "은/는").slice(-1)} 안내서에 없는 과목이라 어느 학과와 관련되는지 알 수 없어 제외했어요`)); assert.match(odd, /일본어, 중국어는 「제2외국어」 한 과목으로 셌어요\. 그래서 모두 9과목으로 계산했어요/);
  const list = strip(lab.match(/<dl class="picks">.*?<\/dl>/s)[0]); for (const w of ["분석한 과목 8 생명과학", "관련 과목 자료가 없는 과목 1 생명과학 실험", "학교가 정해서 뺀 과목 24"]) assert.ok(list.includes(w), w);
  const auto = strip(V.careerSection(gyeongju({ auto: ["기하", "미적분Ⅱ"] }))); assert.match(auto, /직접 선택한 6과목을 모두 분석했어요/); assert.match(auto, /추천으로 담아서 뺀 과목 2 기하, 미적분Ⅱ/);
  const on = gyeongju({ auto: ["기하", "미적분Ⅱ"], also: { auto: true, fixed: true } }), all = strip(V.careerSection(on)); assert.match(all, /직접 선택한 6과목, 학교가 정한 24과목, 추천으로 담은 2과목, 모두 32과목/); assert.match(all, /스포츠 쪽 학과가 앞에 오기 쉬워요/);
  for (const ctx of [gyeongju(), on]) { const m = V.analyze(ctx).mine, c = V.counted(ctx, m); assert.equal(c.raw - c.out - [...m.from.values()].reduce((a, l) => a + l.length - 1, 0), m.total, "분모 = 고른 과목 - 뺀 과목 - 하나로 합친 과목"); }
});

test("과목 일치의 분모: 대신 고를 관련 과목이 없던 자리는 세지 않는다", () => {
  const x = C.careerIndex(small({ 갑학과: ["가", "나", "다"], 을학과: ["라", "마"], 병학과: ["일본어"] })), gap = x.byName.get("갑학과").set;
  const run = (rules, plan, fixed = []) => { const own = Object.values(plan).flat(), held = { own, auto: [], fixed }, r = C.sortPicks(x, [...own, ...fixed]), out = chances(x, r, { plan, rules, held }); return { ...out.split(gap), grouped: out.grouped, unsure: out.unsure }; }, rule = (n, set) => ({ n, set });
  // 라 대신 가, 마 대신 다를 고를 수 있었고, 일본어 대신은 중국어뿐이라 세지 않는다
  assert.deepEqual(run({ "2-1": rule([1, 1], { 가: 0, 라: 0, 일본어: 1, 중국어: 1 }), "2-2": rule([1, 1], { 나: 0, 마: 1, 다: 1 }) }, { "2-1": ["라", "일본어"], "2-2": ["나", "마"] }), { hit: ["나"], swap: ["라", "마"], shut: ["제2외국어"], blind: [], room: 3, grouped: true, unsure: false });
  // 두 자리에서 대신 고를 것이 "가" 하나뿐이면 한 자리만 센다. 다른 것으로 옮길 수 있으면 두 자리 모두 센다
  assert.equal(run({ "3-1": rule([1], { 라: 0, 가: 0 }), "3-2": rule([1], { 마: 0, 가: 0 }) }, { "3-1": ["라"], "3-2": ["마"] }).room, 1);
  assert.equal(run({ "3-1": rule([1], { 라: 0, 가: 0, 나: 0 }), "3-2": rule([1], { 마: 0, 가: 0 }) }, { "3-1": ["라"], "3-2": ["마"] }).room, 2);
  // 다른 학기에 이미 고른 과목과 학교가 정한 과목은 대신 고를 수 있는 것이 아니다
  assert.deepEqual(run({ "2-1": rule([1], { 가: 0 }), "3-1": rule([1], { 라: 0, 가: 0 }) }, { "2-1": ["가"], "3-1": ["라"] }).shut, ["라"]);
  assert.deepEqual(run({ "3-1": rule([1], { 나: "fix", 마: "fix", 라: 0, 나: 0 }) }, { "3-1": ["라"] }, ["나", "마"]), { hit: ["나"], swap: [], shut: ["라", "마"], blind: [], room: 1, grouped: true, unsure: false });
  // 그룹을 모르는 학기의 과목과 그룹에 없는 과목은 후하게 세지 않고 모두 분모에 넣는다
  const blind = run({ "2-1": rule([1], { 가: 0 }) }, { "2-1": ["라"], "3-1": ["마"] }); assert.deepEqual([blind.blind, blind.room, blind.grouped, blind.unsure], [["라", "마"], 2, false, true]);
});

test("고를 수 있는 만큼 다 고른 계획은 분모와 분자가 같다 (향남고 가상의 20과목, 전국 편제표)", () => {
  // 항공우주공학과 관련 과목을 가장 많이 고른 계획. 고른 과목 수를 분모로 쓰면 13/20밖에 되지 않는다. 중국어나 매체 의사소통의 그룹에는 관련 과목이 하나도 없다
  const picks = { "2-1": ["물리학", "화학", "지구과학", "중국어", "미술 창작"], "2-2": ["역학과 에너지", "화학 반응의 세계", "지구시스템과학", "중국어 회화", "기하"], "3-1": ["전자기와 양자", "물질과 에너지", "행성우주과학", "미적분Ⅱ", "인공지능 기초"], "3-2": ["융합과학 탐구", "과학의 역사와 문화", "도시의 미래 탐구", "매체 의사소통", "로봇과 공학세계"] };
  const s = open("7530879", "2026"); Object.assign(s.plan, picks); const held = C.splitPlan(E.planned(s.plan), [], E.planned(E.withFixed(s.plan, s.rules, s.offer)), E.COMMON), ctx = { model, index: X, ...s, home: "항공우주공학과", held, also: {}, sort: "overlap", tab: "mine", area: "", opened: new Set(["career-all", "career-how"]), past: {}, label: "2026년 입학생 편제표", example: false };
  const html = V.careerSection(ctx), t = strip(html), big = Object.fromEntries(cards(html).map((c) => [c.name, c.big.split(" ")[0]]));
  assert.match(t, /직접 선택한 20과목을 모두 분석했어요/); assert.match(t, /현재 희망 학과 항공우주공학과 공학 13\/13 과목 일치 분석한 20과목 중 13과목이 관련 과목이에요\. 매체 의사소통, 도시의 미래 탐구 외 5과목은 대신 고를 관련 과목이 없어서 세지 않았어요\. 내 계획 전체로는 관련 과목 22개 중 17개를 들어요\. 많이 겹치는 순으로는 119개 학과 가운데 8위예요/);
  assert.deepEqual(big, { 교통공학과: "15/15", 토목공학과: "15/15", 건축공학과: "15/16", 건축학과: "15/16", 도시공학과: "14/16", 융합학과: "14/14", "과학 교과 교육과": "13/14", 환경공학과: "13/16" });
  assert.deepEqual(graph(html, "wide").lines.map((l) => l.w), Object.values(big).map((x) => V.thick(x.split("/").reduce((a, b) => a / b))), "선 굵기도 적은 숫자와 같은 비율이다");
  assert.deepEqual(cards(html).map((c) => c.name), names(C.byPicks(X, held.own, { dept: "항공우주공학과" })), "순위는 분모와 관계없이 그대로다"); assert.match(cards(html)[2].text, /관련 과목이 아닌 것: 행성우주과학 관련 과목 24개 중 19개가 내 계획에 있어요/); assert.match(cards(html)[0].text, /나머지 5과목은 대신 고를 관련 과목이 없었어요/);
  assert.match(t, /15\/16 관련 과목을 고를 수 있던 16자리 중 15자리에서 골랐다는 뜻이에요/); assert.match(strip(V.careerDialog(ctx, "성악과")), /1\/8 선택 과목 일치/, "관련이 적은 학과까지 후하게 나오지 않는다"); assert.doesNotMatch(t, wrong);
  // 편제표마다 관련 과목을 가장 많이 고른 계획을 만들면 늘 n/n이고, 분모는 겹친 수보다 작거나 분석한 수보다 크지 않다
  const four = ["2-1", "2-2", "3-1", "3-2"], every = Object.entries(plans).flatMap(([code, y]) => Object.keys(y).map((k) => [code, k])).filter((_, i) => i % 60 === 0); let seen = 0, low = 0;
  for (const [code, year] of every) { const { rules } = E.planRules(model, plans[code][year]); for (const d of ["항공우주공학과", "경영학과", "국어국문학과"]) {
    const set = X.byName.get(d).set, spots = four.flatMap((t) => (rules[t]?.n || []).flatMap((n, g) => { const all = E.members(rules[t], g); return Array.from({ length: Math.min(n || 0, all.length) }, () => ({ t, all })); })), owner = new Map(), got = new Map();
    const put = (s, tried) => s.all.some((n) => { const c = X.canon(n); return c !== null && set.has(c) && !tried.has(c) && tried.add(c) && (!owner.has(c) || put(owner.get(c), tried)) && owner.set(c, s) && got.set(s, n); }); for (const s of spots) put(s, new Set());
    const used = new Set(got.values()); for (const s of spots) if (!got.has(s)) { const n = s.all.find((x) => !used.has(x)); if (n) { got.set(s, n); used.add(n); } }
    const plan = Object.fromEntries(four.map((t) => [t, spots.filter((s) => s.t === t && got.has(s)).map((s) => got.get(s))])), own = Object.values(plan).flat(), mine = C.byPicks(X, own, { dept: d }); if (!mine.home?.count) continue;
    const { split } = chances(X, mine, { plan, rules, held: { own, auto: [], fixed: [] } }); assert.equal(split(set).room, mine.home.count, `${code} ${year} ${d}`); for (const r of mine.all) { const { room } = split(X.byName.get(r.name).set); assert.ok(room >= r.count && room <= mine.total); } seen++; if (mine.home.count / mine.total < 0.8) low++; } }
  assert.ok(seen > 60 && low > seen / 2, `고른 과목 수를 분모로 쓰면 절반 넘게 80%도 되지 않던 계획들이다 (${low}/${seen})`);
});

test("과목을 적게 고르거나 고르지 않았을 때", () => {
  const one = V.careerSection(gyeongju({ home: "" }, { "2-1": ["생명과학"], "2-2": [], "3-1": [] })), t = strip(one); assert.match(t, /고른 과목이 1개뿐이에요\. 과목을 하나만 더 담아도 결과가 크게 달라질 수 있어요/); assert.ok(one.indexOf("1개뿐이에요") < one.indexOf('class="graph"')); assert.ok(cards(one).every((c) => c.big === "1/1 과목 일치" && !c.text.includes("100%"))); assert.match(t, /과목을 5개 이상 고르면 다른 계열에서도/);
  assert.match(strip(V.careerSection(gyeongju({}, { "2-2": [], "3-1": ["미적분Ⅱ", "물질과 에너지"] }))), /고른 과목이 4개뿐이에요/); assert.doesNotMatch(strip(V.careerSection(gyeongju())), /개뿐이에요/);
  for (const [plan, word] of [[{ "2-1": [], "2-2": [], "3-1": [] }, /직접 선택한 과목이 아직 없어요/], [{ "2-1": [], "2-2": [], "3-1": ["생명과학 실험"] }, /모두 분석에서 빠져서 견줄 수 없어요/]]) { const html = V.careerSection(gyeongju({}, plan)); assert.match(html, word); assert.doesNotMatch(html, /class="near"|class="radial|homecard/, "순위를 지어내지 않는다"); }
  assert.match(V.careerSection(gyeongju({ home: "", tab: "dept", opened: new Set(["career-all"]) })), /희망 학과를 고르면 볼 수 있어요/, "전체 학과를 펼친 채 희망 학과를 지워도 멈추지 않는다"); assert.equal(V.careerSection(gyeongju({ offer: null, home: "" })), "");
});

test("정한 수를 넘거나 그룹에 없거나 순서가 어긋난 계획이면 결과보다 먼저 알린다", () => {
  const over = gyeongju({}, { "2-1": ["생명과학", "화학", "물리학", "지구과학"], "3-1": ["미적분Ⅱ", "세포와 물질대사", "물질과 에너지"], "3-2": ["보건", "경제"] }), is = planIssues(model, over), html = V.careerSection(over), t = strip(html);
  assert.deepEqual([is.crowd.length, is.stray.length, is.order.length], [1, 1, 0]); assert.match(t, /아직 신청할 수 있다고 정해진 계획이 아니에요 2학년 1학기 A그룹에서는 3과목을 고르는데 4과목을 담았어요/); assert.match(t, /「경제」는 어느 그룹에도 들어 있지 않아요/); assert.match(t, /담은 과목은 바꾸지 않았어요/); assert.ok(html.indexOf('class="alert"') < html.indexOf('class="graph"')); assert.equal(cards(html).length, 8, "진로 탐색은 계속할 수 있다");
  const first = planIssues(model, gyeongju({}, { "2-1": ["화학"] })); assert.equal(first.order.length, 2); assert.match(first.order[0], /「생명과학」을 먼저 배워야 하는/); assert.deepEqual(planIssues(model, gyeongju()), { crowd: [], stray: [], order: [], blank: [] }); assert.doesNotMatch(V.careerSection(gyeongju()), /class="alert/);
  const bare = strip(V.careerSection(gyeongju({ rules: {}, label: "", table: null }))); assert.match(bare, /신청할 수 있는지는 아직 몰라요 선택 그룹이 없어서, 고른 과목을 함께 들을 수 있는지 확인하지 못했어요/);
  // 엔진의 졸업 학점 점검과 같은 것을 가리킨다
  const c = E.credits(model, over.plan, over.rules, over.offer, over.table); assert.deepEqual([c.crowd.length, c.stray], [1, ["경제"]]);
});

test("목록에는 새로 연관되는 과목과 편성 학기를, 상세 창에는 새 과목부터 보여 준다", () => {
  const html = V.careerSection(gyeongju()), of = (n) => cards(html).find((c) => c.name === n).text; assert.match(of("약학과"), /새롭게 연관되는 과목 보건 3학년 1·2학기/); assert.match(of("치의예과"), /새롭게 연관되는 과목 없음/); assert.match(of("약학과"), /직접 선택한 8과목이 모두 관련돼요/);
  for (const c of cards(html)) assert.ok((c.text.match(/100%/g) || []).length === 0 && (c.text.match(/8\/8/g) || []).length === 1, "같은 말을 되풀이하지 않는다");
  const d = V.careerDialog(gyeongju(), "약학과"), t = strip(d); assert.match(t, /약학과 의약 관련 과목 18개 ✕ 93\.5% 의예과와 과목 유사도 8\/8 선택 과목 일치 1개 새 관련 과목/); assert.match(t, /새롭게 연관되는 과목 의예과의 관련 과목에는 없고, 내 계획에도 아직 없는 과목이에요\. 2026년 입학생 편제표 기준이에요/); assert.match(t, /보건 3학년 1학기 D그룹 · 3학점 3학년 2학기 C그룹 · 3학점/);
  const order = ["새롭게 연관되는 과목", "직접 선택한 관련 과목 8", "학교가 정한 관련 과목", "의예과와 공통 과목 17", "아직 담지 않은 공통 과목과 고를 수 있는 학기"].map((x) => t.indexOf(x)); assert.ok(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), String(order)); assert.match(d, /class="cf">.*data-close.*data-move="약학과"/s); assert.match(d, /class="x" data-close aria-label="닫기"/); assert.doesNotMatch(t, wrong);
  assert.match(V.careerDialog(gyeongju(), "약학과", new Map([["own", true]])), /data-fold="own" open/, "펼친 칸을 되살린다"); assert.doesNotMatch(V.careerDialog(gyeongju(), "의예과"), /data-move/, "희망 학과 창에는 바꾸기가 없다");
  // 담을 때 꼭 알아야 할 것은 접힌 칸에만 두지 않는다
  const mat = strip(V.careerDialog(gyeongju(), "신소재공학과").split('class="folds"')[0]); assert.match(mat, /전자기와 양자 3학년 1학기 C그룹 · 3학점 「전자기와 양자」는 「물리학」을 먼저 배워야/);
  const full = strip(V.careerDialog(gyeongju({}, { "3-2": ["과학의 역사와 문화", "융합과학 탐구"], "3-1": ["미적분Ⅱ", "세포와 물질대사", "물질과 에너지", "기후변화와 환경생태"] }), "약학과").split('class="folds"')[0]); assert.match(full, /보건 .*3학년 2학기 C그룹은 2과목을 다 골랐어요/);
});

test("모든 학과의 창과 화면이 여러 상태에서 깨지지 않고, 계획을 바꾸지 않는다", () => {
  const all = [gyeongju(), gyeongju({ home: "" }), gyeongju({ offer: null, held: C.splitPlan([], [], []) }), gyeongju({ also: { fixed: true } }), gyeongju({ rules: {}, label: "", table: null })];
  for (const ctx of all) { freeze(ctx.plan); freeze(ctx.rules); const was = JSON.stringify([ctx.plan, ctx.rules, ctx.home]); for (const d of X.depts) { const t = strip(V.careerDialog(ctx, d.name)); assert.doesNotMatch(t, wrong, d.name); assert.ok(t.startsWith(d.name)); } for (const tab of ["dept", "mine"]) for (const sort of ["overlap", "near"]) assert.doesNotMatch(strip(V.careerSection({ ...ctx, tab, sort, opened: new Set(["career-all", "career-how", "career-picks"]) })), wrong); assert.equal(JSON.stringify([ctx.plan, ctx.rules, ctx.home]), was); }
  for (const d of X.depts) { const html = V.careerSection(gyeongju({ home: d.name, tab: "dept" })), g = graph(html, "wide"); assert.equal(g.nodes.length, 8); assert.ok(g.hub.replaceAll(" ", "").includes(d.name.replaceAll(" ", "")), g.hub); }
  const every = V.everyDept(gyeongju({ area: "교육" })); assert.equal((every.match(/<li /g) || []).length, C.byPicks(X, EIGHT, { dept: "의예과" }).all.filter((r) => r.area === "교육").length); assert.match(every, /data-area="교육"[^>]*aria-pressed="true"/);
});

test("고를 수 있는 학기를 빠르게 찾은 결과가 자세히 본 결과와 같다", () => {
  for (const [code, year] of [["8750082", "2026"], ["7530879", "2026"]]) { const s = open(code, year); for (const c of X.df.keys()) { const a = seats(X.members(c), s), b = outlook(model, X.members(c), s); assert.deepEqual(a.places.map((p) => [p.t, p.g, p.names]), b.places.map((p) => [p.t, p.g, p.names])); assert.deepEqual(a.taught, b.taught); } }
  // 한 언어는 선택 그룹에, 다른 언어는 같은 학기 시간표에만 있으면 고를 수 있는 곳(그룹)만 적는다
  const s = open("7530879", "2026"), rules = { "2-1": { n: [1], set: { 중국어: 0 } } }, offer = { ...s.offer, open: (n) => (n === "일본어" ? ["2-1", "2-2"] : []) }; assert.deepEqual(seats(["중국어", "일본어"], { rules, offer }), { places: [{ t: "2-1", g: 0, names: ["중국어"] }], taught: ["2-2"] });
});
