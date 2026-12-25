import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../js/engine.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../assets/data/${n}`, import.meta.url)));
const ref = load("reference.json");
const m = E.createModel(ref, load("schools.json"));
const T = E.allTargets(ref);
const target = (id) => T.find((t) => t.id === id);
const offerOf = (q) => E.schoolOffer(m, E.searchSchools(m, q)[0]);
const dept = (n) => ref.departments.find((d) => d.name === n);
const empty = () => ({ "2-1": [], "2-2": [], 3: [] });

test("학교 검색: 줄임말, 지역 함께 쓰기, 빈 입력", () => {
  assert.equal(E.searchSchools(m, "화명고")[0][0], "화명고등학교");
  assert.equal(E.searchSchools(m, "부산 화명")[0][0], "화명고등학교");
  assert.deepEqual(E.searchSchools(m, "  "), []);
  assert.deepEqual(E.searchSchools(m, "없는학교이름"), []);
});

test("위계와 안내서에 나온 과목 이름이 모두 과목 목록에 있다", () => {
  for (const [a, b] of m.edges) {
    assert.ok(m.byName.has(a) || E.COMMON.includes(a), a);
    assert.ok(m.byName.has(b), b);
  }
  for (const d of ref.departments) for (const s of d.subjects) assert.ok(m.byName.has(s) || s.includes("제2외국어"), s);
  for (const t of T) for (const r of E.requirementsOf(m, t)) {
    assert.ok(r.items.length >= r.min, t.id + r.label);
    for (const n of r.items) assert.ok(m.byName.has(n), t.id + n);
  }
});

test("화명고 + 기계공학과 + 서울대 기계공학부", () => {
  const offer = offerOf("화명고");
  const t = target("서울대:공과대학 기계공학부");
  const ev = E.evaluate(m, t, offer, empty());
  assert.deepEqual(ev.map((r) => r.state), ["open", "check", "open"]);
  assert.equal(ev[1].lack, 1); // 미적분Ⅱ는 2학년에 없음
  const recs = E.recommend(m, { offer, dept: dept("기계공학과"), targets: [t] });
  const top = recs.slice(0, 8).map((r) => r.name);
  for (const n of ["물리학", "기하", "미적분Ⅱ", "역학과 에너지"]) assert.ok(top.includes(n), n + " " + top);
  const plan = E.autoFill(m, recs, offer, empty());
  assert.ok(plan["2-1"].includes("대수") && plan["2-1"].includes("물리학"));
  assert.ok(plan["2-2"].includes("미적분Ⅰ") && plan["2-2"].includes("기하"));
  assert.ok(plan["3"].includes("미적분Ⅱ"));
  assert.ok(E.evaluate(m, t, offer, plan).every((r) => r.state === "done"));
});

test("의대는 세포와 물질대사·생물의 유전을 모두 요구한다", () => {
  const offer = offerOf("화명고");
  const r = E.evaluate(m, target("서울대:의과대학"), offer, { ...empty(), 3: ["역학과 에너지", "물질과 에너지", "행성우주과학"] });
  assert.notEqual(r.find((x) => x.min === 3).state, "done");
});

test("자동 담기는 직접 담은 과목을 유지하고 두 번 눌러도 같다", () => {
  const offer = offerOf("가락고");
  const recs = E.recommend(m, { offer, dept: dept("컴퓨터공학과"), targets: [] });
  const mine = { "2-1": ["중국어"], "2-2": [], 3: [] };
  const a = E.autoFill(m, recs, offer, mine);
  assert.ok(a["2-1"].includes("중국어"));
  assert.deepEqual(E.autoFill(m, recs, offer, a), a);
  assert.deepEqual(mine["2-1"], ["중국어"]);
});

test("모든 일반고 × 학과 몇 개: 중복 없이, 시간표에 있는 학기에만 담긴다", () => {
  for (const s of m.schools.filter((x) => x[2] === "일반고")) {
    const offer = E.schoolOffer(m, s);
    for (const [d, t] of [["의예과", "서울대:의과대학"], ["경영학과", "서울대:경영대학"], ["물리학과", "경희대:물리학과"]]) {
      const recs = E.recommend(m, { offer, dept: dept(d), targets: [target(t)] });
      const plan = E.autoFill(m, recs, offer, empty());
      const all = E.TERMS.flatMap((x) => plan[x]);
      assert.equal(new Set(all).size, all.length);
      for (const x of ["2-1", "2-2"]) for (const n of plan[x]) assert.ok(offer.terms(n).includes(x), `${s[0]} ${n}`);
      assert.ok(!E.warnings(m, plan, offer).some((w) => w.text.includes("먼저 놓여")), s[0] + JSON.stringify(plan));
    }
  }
});

test("순서가 뒤집히면 알려 준다", () => {
  const offer = offerOf("화명고");
  const w = E.warnings(m, { "2-1": ["미적분Ⅰ"], "2-2": ["대수"], 3: [] }, offer);
  assert.ok(w.some((x) => x.text.includes("먼저 놓여")));
});

test("주소에 저장한 계획을 그대로 되살린다", () => {
  const st = { school: "7150364", dept: "의예과", targets: ["서울대:의과대학"], plan: { "2-1": ["대수", "영어Ⅰ"], "2-2": [], 3: ["미적분Ⅱ"] }, auto: ["대수"], rules: { "2-1": { n: [3, 1], set: { 문학: "fix", 일본어: 1 } } } };
  assert.deepEqual(E.decodeState(E.encodeState(st)), st);
});

test("노선도 자리가 겹치지 않는다", () => {
  const offer = offerOf("화명고");
  for (const g of E.GROUPS) {
    const map = E.lineMap(m, g, offer, new Set());
    const spots = map.nodes.map((n) => `${n.col},${n.row}`);
    assert.equal(new Set(spots).size, spots.length, g);
  }
});

test("조사와 추천 상한", () => {
  assert.equal(E.josa("물리학", "을/를"), "「물리학」을");
  assert.equal(E.josa("대수", "을/를"), "「대수」를");
  assert.equal(E.josa("미적분Ⅰ", "이/가"), "「미적분Ⅰ」이");
  assert.equal(E.josa("미적분Ⅱ", "이/가"), "「미적분Ⅱ」가");
});

test("학과를 바꾸면 추천으로 담은 과목만 빠지고 직접 담은 과목은 남는다", () => {
  const offer = offerOf("화명고");
  const mine = { ...empty(), "2-1": ["일본어"] };
  const before = E.autoFill(m, E.recommend(m, { offer, dept: dept("기계공학과") }), offer, mine);
  const auto = [...E.planned(before)].filter((n) => n !== "일본어");
  assert.ok(auto.includes("물리학"));
  const left = E.dropAuto(before, auto);
  assert.deepEqual(left, mine);
  const recs = E.recommend(m, { offer, dept: dept("국어국문학과") });
  const after = E.autoFill(m, recs, offer, left);
  const fresh = E.autoFill(m, recs, offer, mine);
  assert.deepEqual(after, fresh);
  assert.ok(!E.planned(after).has("물리학") && after["3"].includes("독서와 작문"));
});

test("예전에 저장한 주소(자동 담기 기록 없음)도 열린다", () => {
  const st = E.decodeState("s=7150364&d=" + encodeURIComponent("의예과") + "&p2-1=" + encodeURIComponent("대수"));
  assert.deepEqual(st.auto, []);
  assert.deepEqual(st.plan["2-1"], ["대수"]);
});

test("'이 중 몇 과목' 조건을 전부로 보지 않는다", () => {
  const offer = offerOf("화명고");
  const state = (id, list) => E.evaluate(m, target(id), offer, { ...empty(), 3: list }).map((r) => r.state === "done");
  assert.deepEqual(state("부산대:경영학과", ["확률과 통계"]), [true]);
  assert.deepEqual(state("부산대:기계공학부", ["기하", "물리학", "화학", "역학과 에너지"]), [true, true]);
  assert.deepEqual(state("부산대:기계공학부", ["기하", "물리학", "화학"]), [true, false]);
  assert.deepEqual(state("서울시립대:화학공학과", ["미적분Ⅱ", "물리학", "화학", "역학과 에너지", "물질과 에너지"]), [true, true, true]);
  assert.deepEqual(state("서울시립대:국제관계학과", ["경제", "정치", "세계사", "영어Ⅰ"]), [true, false]);
  assert.deepEqual(state("고려대:물리학과", ["미적분Ⅱ", "역학과 에너지", "전자기와 양자"]), [true, true]);
  assert.deepEqual(state("중앙대:생명과학과", ["미적분Ⅱ", "생명과학", "화학", "생물의 유전", "세포와 물질대사"]), [true, true, true]);
});

test("권장과목이 없는 곳과 자료를 확인하지 못한 곳을 구분한다", () => {
  for (const id of ["서울시립대:철학과", "서울시립대:경영학부", "성균관대:전체 모집단위", "연세대:간호대학"]) {
    assert.deepEqual(target(id).reqs, [], id);
    assert.ok(!target(id).unknown, id);
  }
  assert.ok(target("KAIST:전체 모집단위").unknown);
});

test("대학·모집단위가 겹치지 않고, 조건이 있어야 할 곳이 비어 있지 않다", () => {
  assert.equal(new Set(T.map((t) => t.id)).size, T.length);
  const free = ref.universities.filter((u) => u.reqs && !u.reqs.length).length;
  assert.equal(free, 21); // 권장과목 없음 14곳 + 미확인 7곳
});

const count = (plan, t) => plan[t].length;

test("선택 과목 수를 넘기지 않고, 대학 권장과목부터 담는다", () => {
  const offer = offerOf("화명고"), t = target("서울대:공과대학 기계공학부");
  const recs = E.recommend(m, { offer, dept: dept("기계공학과"), targets: [t] });
  const rules = { "2-1": { n: [2], set: { 문학: "fix", 대수: "fix" } }, "2-2": { n: [2], set: {} }, 3: { n: [3], set: {} } };
  const plan = E.autoFill(m, recs, offer, empty(), rules);
  assert.ok(count(plan, "2-1") <= 2 && count(plan, "2-2") <= 2 && count(plan, "3") <= 3, JSON.stringify(plan));
  assert.ok(plan["2-1"].includes("물리학") && !plan["2-1"].includes("대수"));
  assert.ok(plan["2-2"].includes("미적분Ⅰ")); // 모두 듣는 대수를 앞 과목으로 인정
  assert.deepEqual(E.warnings(m, plan, offer, rules), []);
});

test("묶음마다 정한 수를 따로 지킨다", () => {
  const offer = offerOf("화명고");
  const recs = E.recommend(m, { offer, dept: dept("기계공학과") });
  const rules = { "2-1": { n: [1, 1], set: { 물리학: 1, 화학: 1, 생명과학: 1, 지구과학: 1 } } };
  const plan = E.autoFill(m, recs, offer, empty(), rules);
  assert.ok(plan["2-1"].filter((n) => ["물리학", "화학", "생명과학", "지구과학"].includes(n)).length === 1);
  assert.deepEqual(E.usage(plan, rules, "2-1"), [[1, 1], [1, 1]]);
  const w = E.warnings(m, { ...empty(), "2-1": ["물리학", "화학"] }, offer, rules);
  assert.ok(w.some((x) => x.text.includes("B묶음은 1과목인데 2과목")));
});

test("모든 일반고에서 어림값이나 넣은 수를 넘겨 담지 않고, 앞 과목 없이 담지 않는다", () => {
  const rules = { "2-1": { n: [2], set: {} }, "2-2": { n: [3], set: {} }, 3: { n: [2], set: {} } };
  for (const s of m.schools.filter((x) => x[2] === "일반고")) {
    const offer = E.schoolOffer(m, s);
    for (const d of ["의예과", "기계공학과", "동양어학과"]) for (const r of [{}, rules]) {
      const plan = E.autoFill(m, E.recommend(m, { offer, dept: dept(d) }), offer, empty(), r);
      for (const t of E.TERMS) assert.ok(E.usage(plan, r, t).every(([a, b]) => a <= b), s[0]);
      assert.ok(!E.warnings(m, plan, offer, r).some((w) => /계획에|먼저 놓여/.test(w.text)), s[0] + JSON.stringify(E.warnings(m, plan, offer, r)));
    }
  }
});

test("대수가 2학년에 없고 미적분Ⅰ이 2-1에 열리면 대수를 3학년에 넣지 않는다", () => {
  const offer = offerOf("거창대성고");
  const plan = E.autoFill(m, E.recommend(m, { offer, dept: dept("기계공학과") }), offer, empty());
  assert.ok(!E.planned(plan).has("대수"));
  assert.ok(plan["2-1"].includes("미적분Ⅰ") && plan["2-2"].includes("미적분Ⅱ"), JSON.stringify(plan));
  assert.ok(E.warnings(m, plan, offer).some((w) => w.text.includes("1학년에 배우는 학교")));
});

test("학과를 바꾸면 견주어 볼 대학도 새 학과에 맞춘다", () => {
  const r = E.moveTargets(T, ["부산대:기계공학부", "서울대:치의학대학원 치의학과"], dept("동양어학과"));
  assert.ok(!r.ids.includes("부산대:기계공학부") && !r.ids.includes("서울대:치의학대학원 치의학과"));
  const e = E.moveTargets(T, ["서울대:의과대학"], dept("기계공학과"));
  assert.deepEqual(e.ids, ["서울대:공과대학 기계공학부"]);
  assert.ok(!target("서울대:수의과대학").depts.includes("의예과"));
});

test("예전 주소는 표시가 붙고, 새 주소는 붙지 않는다", () => {
  assert.ok(E.decodeState("p2-1=" + encodeURIComponent("대수")).old);
  assert.ok(!E.decodeState(E.encodeState({ plan: { ...empty(), "2-1": ["대수"] }, targets: [] })).old);
});

test("예시 버튼처럼 계획이 없는 상태도 주소로 바꿀 수 있다", () => {
  const st = E.decodeState(E.encodeState({ school: "7150364", dept: "기계공학과", targets: [] }));
  assert.deepEqual(st.plan, empty());
  assert.ok(!st.old);
});
