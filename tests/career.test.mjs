// "다른 진로도 알아보기": 학과 유사도(career.js)와 우리 학교에서 고를 수 있는지(outlook.js)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "../js/career.js";
import * as E from "../js/engine.js";
import { outlook } from "../js/outlook.js";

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
  assert.deepEqual(p.rows.map((r) => [r.name, r.count, r.rank]), [["병학과", 2, 1], ["갑학과", 2, 2], ["을학과", 2, 2]]);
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
  const p = C.byPicks(alone, ["가"]); assert.deepEqual(p.rows.map((r) => [r.name, r.count, r.rate, r.share]), [["갑학과", 1, 1, 0], ["을학과", 1, 1, 0]]);
  assert.equal(C.cosine(X, [], ["물리학"]), 0); assert.equal(C.similarity(X, "없는 학과", "의예과"), 0); assert.deepEqual(C.nearest(X, "").rows, []);
  assert.deepEqual([C.byPicks(X, []).total, C.byPicks(X, []).rows], [0, []], "고른 과목이 없으면 결과를 만들지 않는다");
  for (const d of X.depts) for (const r of [...C.nearest(X, d.name, { k: X.n }).all, ...C.byPicks(X, EIGHT, { dept: d.name, k: X.n }).all]) for (const v of [r.score ?? 0, r.rate ?? 0, r.share ?? 0, r.near ?? 0]) assert.ok(Number.isFinite(v));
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
  assert.ok(science.all.some((r) => r.name === "기계공학과"), "개인 기준에는 희망 학과도 견주어 넣는다");
  const less = C.byPicks(X, EIGHT.slice(0, 7), { dept: "기계공학과" }); assert.equal(less.total, 7); assert.notDeepEqual(less.rows, science.rows);
  // 차례: 겹치는 과목 수 → 가중 일치율 → 희망 학과와의 유사도 → 가나다
  for (const dept of ["", "의예과", "기계공학과"]) { const a = C.byPicks(X, [...EIGHT, "세계사", "정보"], { dept }).all; for (let i = 1; i < a.length; i++) { const [x, y] = [a[i - 1], a[i]], key = [x.count - y.count, x.share - y.share, x.near - y.near].find((d) => Math.abs(d) > 1e-12); assert.ok(key === undefined ? x.name.localeCompare(y.name, "ko") < 0 && x.rank === y.rank : key > 0 && x.rank < y.rank, `${x.name} → ${y.name}`); } }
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
  assert.match(at(["세포와 물질대사"]).places[0].order.join(), /「생명과학」을 먼저 배워야 하는 과목/);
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
  const none = C.byPicks(X, EIGHT), med = C.byPicks(X, EIGHT, { dept: "의예과" }), mech = C.byPicks(X, EIGHT, { dept: "기계공학과" });
  assert.equal(none.rows.filter((r) => r.count === 8 && r.rank === 1).length, 8); assert.deepEqual(none.more, ["의예과", "치의예과", "한의예과", "해양공학과", "화장품과학과", "화학과", "환경공학과"], "희망 학과가 없으면 15곳이 똑같이 1위다");
  assert.deepEqual(names(med), ["의예과", "약학과", "치의예과", "수의학과", "생명과학과", "식품공학과", "화장품과학과", "한의예과"]);
  assert.deepEqual(names(mech), ["해양공학과", "융합학과", "환경공학과", "신소재공학과", "화학과", "화장품과학과", "생명공학과", "식품공학과"]);
});
