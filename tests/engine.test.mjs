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
    for (const [d, t] of [["의예과", "서울대:의과대학"], ["경영학과", "서울대:경영대학"], ["물리학과", "경희대:물리"]]) {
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
  const st = { school: "7150364", dept: "의예과", targets: ["서울대:의과대학"], plan: { "2-1": ["대수", "영어Ⅰ"], "2-2": [], 3: ["미적분Ⅱ"] } };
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
