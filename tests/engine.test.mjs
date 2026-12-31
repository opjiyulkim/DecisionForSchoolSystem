import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../js/engine.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../assets/data/${n}`, import.meta.url)));
const ref = load("reference.json");
const m = E.createModel(ref, load("schools.json"));
const planFile = load("plans.json"), plans = planFile.schools;
const one = (...names) => ({ n: [1], set: Object.fromEntries(names.map((n) => [n, 0])) }); // 이 가운데 하나를 고르는 그룹
const fixed = (...names) => ({ n: [], set: Object.fromEntries(names.map((n) => [n, "fix"])) }); // 모두 듣는 과목
const T = E.allTargets(ref);
const target = (id) => T.find((t) => t.id === id);
const offerOf = (q) => E.schoolOffer(m, E.searchSchools(m, q)[0]);
const unknown = (q) => ({ ...offerOf(q), first: new Set() }); // 1학년에 무엇을 배우는지 모르는 학교로 보고 시험할 때
const dept = (n) => ref.departments.find((d) => d.name === n);
const empty = () => Object.fromEntries(E.TERMS.map((t) => [t, []]));
// 학기마다 열리는 과목을 한 그룹에 모두 넣은 규칙
const oneGroup = (offer, recs, n = [8, 8, 5]) => {
  const all = (list, k) => ({ n: [k], set: Object.fromEntries([...list].map((x) => [x, 0])) });
  return { "2-1": all(offer.s1, n[0]), "2-2": all(offer.s2, n[1]), "3-1": all(recs.filter((r) => !r.terms.length).map((r) => r.name), n[2]) };
};

test("학교 검색: 줄임말, 지역 함께 쓰기, 빈 입력", () => {
  assert.equal(E.searchSchools(m, "화명고")[0][0], "화명고등학교");
  assert.equal(E.searchSchools(m, "부산 화명")[0][0], "화명고등학교");
  assert.deepEqual(E.searchSchools(m, "  "), []);
  assert.deepEqual(E.searchSchools(m, "없는학교이름"), []);
});

test("학교 검색: 줄여 부르는 이름", () => {
  const first = (q) => E.searchSchools(m, q)[0]?.[0];
  for (const [q, name] of [["효성여고", "효성여자고등학교"], ["대원외고", "대원외국어고등학교"], ["서울과고", "서울과학고등학교"], ["경기예고", "경기예술고등학교"], ["인천체고", "인천체육고등학교"], ["서울여상", "서울여자상업고등학교"],
    ["이화외고", "이화여자외국어고등학교"], ["경주여정보고", "경주여자정보고등학교"], ["전남대사대부고", "전남대학교사범대학부설고등학교"], ["서울사대부고", "서울대학교사범대학부설고등학교"], ["건대부고", "건국대학교사범대학부속고등학교"],
    ["홍대부여고", "홍익대학교사범대학부속여자고등학교"], ["조대여고", "조선대학교여자고등학교"], ["용인외대부고", "용인한국외국어대학교부설고등학교"], ["순천고", "순천고등학교"], ["경주정보고", "경주정보고등학교"], ["동대", "동대전고등학교"]]) assert.equal(first(q), name, q); // 정식 이름이 먼저
  assert.ok(E.searchSchools(m, "부산 여고").length > 10 && E.searchSchools(m, "부산 여고").every((s) => s[1].startsWith("부산")));
  // 어느 학교나 줄인 이름과 지역으로 찾을 수 있다
  for (const s of m.schools) for (const n of E.nicknames(s[0])) assert.ok(E.searchSchools(m, `${n} ${s[1]}`, 50).some((x) => x[3] === s[3]), `${s[0]} ${n}`);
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
  const plan = E.autoFill(m, recs, offer, empty(), oneGroup(offer, recs));
  assert.ok(plan["2-1"].includes("대수") && plan["2-1"].includes("물리학"));
  assert.ok(plan["2-2"].includes("미적분Ⅰ") && plan["2-2"].includes("기하"));
  assert.ok(plan["3-1"].includes("미적분Ⅱ"));
  assert.deepEqual(E.evaluate(m, t, offer, plan).map((r) => r.state), ["done", "later", "later"]); // 미적분Ⅱ·전자기와 양자는 3학년
});

test("의대는 세포와 물질대사·생물의 유전을 모두 요구한다", () => {
  const offer = offerOf("화명고");
  const r = E.evaluate(m, target("서울대:의과대학"), offer, { ...empty(), "3-1": ["역학과 에너지", "물질과 에너지", "행성우주과학"] });
  assert.notEqual(r.find((x) => x.min === 3).state, "done");
});

test("자동 담기는 직접 담은 과목을 유지하고 두 번 눌러도 같다", () => {
  const offer = offerOf("가락고");
  const recs = E.recommend(m, { offer, dept: dept("컴퓨터공학과"), targets: [] });
  const mine = { ...empty(), "2-1": ["중국어"] };
  const a = E.autoFill(m, recs, offer, mine, oneGroup(offer, recs));
  assert.ok(a["2-1"].includes("중국어"));
  assert.deepEqual(E.autoFill(m, recs, offer, a, oneGroup(offer, recs)), a);
  assert.deepEqual(mine["2-1"], ["중국어"]);
});

test("모든 일반고 × 학과 몇 개: 중복 없이, 시간표에 있는 학기에만 담긴다", () => {
  for (const s of m.schools.filter((x) => x[2] === "일반고")) {
    const offer = E.schoolOffer(m, s);
    for (const [d, t] of [["의예과", "서울대:의과대학"], ["경영학과", "서울대:경영대학"], ["물리학과", "경희대:물리학과"]]) {
      const recs = E.recommend(m, { offer, dept: dept(d), targets: [target(t)] });
      const plan = E.autoFill(m, recs, offer, empty(), oneGroup(offer, recs));
      const all = E.TERMS.flatMap((x) => plan[x]);
      assert.equal(new Set(all).size, all.length);
      for (const x of ["2-1", "2-2"]) for (const n of plan[x]) assert.ok(offer.terms(n).includes(x), `${s[0]} ${n}`);
      assert.ok(!E.warnings(m, plan, offer).some((w) => w.text.includes("먼저 놓여")), s[0] + JSON.stringify(plan));
    }
  }
});

test("순서가 뒤집히면 알려 준다", () => {
  const offer = offerOf("화명고");
  const say = (plan) => E.warnings(m, { ...empty(), ...plan }, offer).map((x) => x.text);
  assert.ok(say({ "2-1": ["미적분Ⅰ"], "2-2": ["대수"] }).includes("「미적분Ⅰ」이 보통 먼저 배우는 「대수」보다 앞 학기에 있어요."));
  assert.ok(say({ "3-1": ["미적분Ⅱ"], "3-2": ["미적분Ⅰ"] }).includes("「미적분Ⅱ」가 먼저 배워야 하는 「미적분Ⅰ」보다 앞 학기에 있어요."));
  assert.ok(!say({ "2-1": ["정치", "윤리와 사상"], "2-2": ["사회와 문화", "현대사회와 윤리"] }).some((x) => /먼저/.test(x))); // 사회는 순서를 바꿔도 된다
});

test("주소에 저장한 계획을 그대로 되살린다", () => {
  const st = { school: "7150364", dept: "의예과", targets: ["서울대:의과대학"], plan: { ...empty(), "2-1": ["대수", "영어Ⅰ"], "3-1": ["미적분Ⅱ"] }, auto: ["대수"], rules: { "2-1": { n: [2, 1], set: { 문학: "fix", 물리학: 0, 화학: 0, 생명과학: 0, 일본어: 1, 중국어: 1 } } }, off: ["1-1", "1-2"], parked: {} };
  assert.deepEqual(E.decodeState(E.encodeState(st), m), st);
  assert.deepEqual(E.decodeState(E.encodeState({ ...st, year: "2027" }), m), { ...st, year: "2027" }); // 불러온 편제표의 입학 연도
});

test("과목 순서: 꼭 지켜야 하는 순서(위계)와 보통의 순서를 나눈다", () => {
  const pick = (names) => names.map((n) => m.needs(n).join());
  assert.deepEqual(pick(["역학과 에너지", "화학 반응의 세계", "미적분Ⅱ", "영어Ⅱ", "일본어 회화", "심화 중국어", "고급 물리학", "정보과학"]), ["물리학", "화학", "미적분Ⅰ", "영어Ⅰ", "일본어", "중국어", "물리학", "정보"]);
  // 국어와 사회의 선택 과목은 1학년 공통 과목만 배우면 어느 것부터 골라도 된다
  for (const s of ref.subjects) if (["국어", "사회", "기술·가정/정보"].includes(s.group) && !s.adv) assert.ok(m.needs(s.name).every((p) => E.COMMON.includes(p)), s.name);
  assert.deepEqual([m.before("정치"), m.before("미적분Ⅰ"), pick(["정치", "윤리와 사상", "미적분Ⅰ", "경제 수학", "한문 고전 읽기", "데이터 과학"])], [["사회와 문화"], ["대수"], ["", "", "", "", "", ""]]);
  // 전국 편제표와 견준다: 위계가 있는 순서는 거의 모든 학교가 지키고, 보통의 순서는 절반을 넉넉히 넘는다
  for (const [a, b, must] of m.edges) {
    if (E.COMMON.includes(a)) { assert.ok(must, `${a} ${b}`); continue; }
    const { n, first } = E.orderRate(m, plans, a, b);
    if (n >= 30) assert.ok(first / n > (must ? 0.9 : 0.6), `${a} → ${b} ${first}/${n}`);
  }
  const rate = ([a, b]) => { const { n, first } = E.orderRate(m, plans, a, b); return first / n; };
  assert.ok(rate(["물리학", "역학과 에너지"]) > 0.96 && rate(["사회와 문화", "정치"]) < 0.75);
});

test("부산 학교에서만 확률과 통계를 먼저 배워야 실용 통계를 고른다", () => {
  const [a, b] = ["확률과 통계", "실용 통계"], busan = offerOf("화명고"), other = offerOf("향남고");
  assert.ok(busan.region.startsWith("부산") && !other.region.startsWith("부산"));
  assert.deepEqual([m.needs(b, busan), m.needs(b, other), m.needs(b), m.before(b), m.office(a, b), m.office("대수", "미적분Ⅰ")], [[a], [], [], [a], "부산", ""]);
  const line = (offer) => E.lineMap(m, "수학", offer, new Set([a, b])).edges.find((e) => e[0] === a && e[1] === b)[2];
  assert.deepEqual([line(busan), line(other)], [true, false]);
  // 앞 학기에 고를 수 있었는데 고르지 않았을 때: 부산은 막고 경고하고, 다른 지역은 보통의 순서라고만 알린다
  const rules = { "2-1": { n: [], set: { 대수: "fix" } }, "2-2": { n: [], set: { 미적분Ⅰ: "fix" } }, "3-1": { n: [1], set: { [a]: 0, 기하: 0 } }, "3-2": { n: [1], set: { [b]: 0, "수학과제 탐구": 0 } } };
  const plan = { ...empty(), "3-1": ["기하"], "3-2": [b] }, said = (offer) => E.warnings(m, plan, offer, rules).find((w) => w.name === b);
  assert.deepEqual([E.barrier(m, busan, plan, rules, b, "3-2"), E.barrier(m, other, plan, rules, b, "3-2")], [a, ""]);
  assert.deepEqual([said(busan).term, said(busan).brief, said(other).term], ["3-2", "「확률과 통계」를 먼저 배워야 하는데 고르지 않았어요.", undefined]);
  assert.match(said(other).text, /전에 보통 「확률과 통계」를 먼저 배워요/);
  assert.equal(E.barrier(m, busan, { ...plan, "3-1": [a] }, rules, b, "3-2"), "");
});

test("노선도 자리가 겹치지 않는다", () => {
  const offer = offerOf("화명고");
  for (const g of E.GROUPS) {
    const map = E.lineMap(m, g, offer, new Set());
    const spots = map.nodes.map((n) => `${n.col},${n.row}`);
    assert.ok(map.nodes.every((n) => m.byName.has(n.name) || E.COMMON.includes(n.name)), g);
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
  const first = E.recommend(m, { offer, dept: dept("기계공학과") });
  const before = E.autoFill(m, first, offer, mine, oneGroup(offer, first));
  const auto = [...E.planned(before)].filter((n) => n !== "일본어");
  assert.ok(auto.includes("물리학"));
  const left = E.dropAuto(before, auto);
  assert.deepEqual(left, mine);
  const recs = E.recommend(m, { offer, dept: dept("국어국문학과") });
  const after = E.autoFill(m, recs, offer, left, oneGroup(offer, recs));
  const fresh = E.autoFill(m, recs, offer, mine, oneGroup(offer, recs));
  assert.deepEqual(after, fresh);
  assert.ok(!E.planned(after).has("물리학") && after["3-1"].includes("한문"));
});

test("예전에 저장한 주소(자동 담기 기록 없음)도 열리고, 거기 담긴 과목은 직접 담은 것으로 본다", () => {
  const st = E.decodeState("s=7150364&d=" + encodeURIComponent("의예과") + "&p2-1=" + encodeURIComponent("대수|화학"), m);
  assert.deepEqual([st.auto, st.plan["2-1"]], [[], ["대수", "화학"]]);
  assert.deepEqual(E.dropAuto(st.plan, st.auto), st.plan); // 학과를 바꿔도 사라지지 않는다
});

test("'이 중 몇 과목' 조건을 전부로 보지 않는다", () => {
  const offer = offerOf("화명고");
  const state = (id, list) => E.evaluate(m, target(id), offer, { ...empty(), "3-1": list }).map((r) => r.state === "done" || r.state === "later");
  assert.deepEqual(state("부산대:경영학과", ["확률과 통계"]), [true]);
  assert.deepEqual(state("부산대:기계공학부", ["기하", "물리학", "화학", "역학과 에너지"]), [true, true]);
  assert.deepEqual(state("부산대:기계공학부", ["기하", "물리학", "화학"]), [true, false]);
  assert.deepEqual(state("서울시립대:화학공학과", ["미적분Ⅱ", "물리학", "화학", "역학과 에너지", "물질과 에너지"]), [true, true, true]);
  assert.deepEqual(state("서울시립대:국제관계학과", ["경제", "정치", "세계사", "영어Ⅰ"]), [true, false]);
  assert.deepEqual(state("서울시립대:국제관계학과", ["경제", "정치", "여행지리", "영어Ⅰ", "영어Ⅱ", "미디어 영어"]), [false, false]); // 원문은 일반·진로 선택 중 3과목이라 융합 선택은 세지 않는다
  assert.deepEqual(state("고려대:물리학과", ["미적분Ⅱ", "역학과 에너지", "전자기와 양자"]), [true, true]);
  assert.deepEqual(state("중앙대:생명과학과", ["미적분Ⅱ", "생명과학", "화학", "생물의 유전", "세포와 물질대사"]), [true, true, true]);
});

test("권장과목이 없는 곳과 자료를 확인하지 못한 곳을 구분한다", () => {
  for (const id of ["서울시립대:철학과", "서울시립대:경영학부", "성균관대:전체 모집단위", "연세대:간호대학"]) {
    assert.deepEqual(target(id).reqs, [], id);
    assert.ok(!target(id).unknown, id);
  }
  assert.ok(target("KAIST:전체 모집단위").unknown && /미적분Ⅰ·Ⅱ/.test(target("KAIST:전체 모집단위").note));
  for (const t of T.filter((x) => ["서울시립대", "고려대"].includes(x.univ))) assert.ok(!t.recheck && !t.unknown && /안내|권장이수과목/.test(t.source), t.id); // 대학 원문과 모집단위마다 대조한 곳
});

test("대학·모집단위가 겹치지 않고, 조건이 있어야 할 곳이 비어 있지 않다", () => {
  assert.equal(new Set(T.map((t) => t.id)).size, T.length);
  const free = ref.universities.filter((u) => u.reqs && !u.reqs.length).length;
  assert.equal(free, 21); // 권장과목 없음 14곳 + 미확인 7곳
});

const count = (plan, t) => plan[t].length;

test("그룹마다 정한 수만큼만, 대학 권장과목부터 담는다", () => {
  const offer = offerOf("화명고"), t = target("서울대:공과대학 기계공학부");
  const recs = E.recommend(m, { offer, dept: dept("기계공학과"), targets: [t] });
  const rules = {
    "2-1": { n: [2, 1], set: { 문학: "fix", 대수: "fix", 물리학: 0, 화학: 0, 생명과학: 0, 지구과학: 0, 일본어: 1, 보건: 1 } },
    "2-2": { n: [1, 2], set: { 미적분Ⅰ: 0, 기하: 0, "경제 수학": 0, "역학과 에너지": 1, "물질과 에너지": 1, "세포와 물질대사": 1 } },
  };
  const plan = E.autoFill(m, recs, offer, empty(), rules);
  assert.deepEqual(plan["2-1"].sort(), ["물리학", "화학"].sort());
  assert.deepEqual(E.usage(plan, rules, "2-2"), [[1, 1], [2, 2]]); // 모두 듣는 대수를 앞 과목으로 인정
  assert.deepEqual(plan["3-1"], []); // 그룹을 넣지 않은 학기는 어림하지 않는다
  assert.deepEqual(E.warnings(m, plan, offer, rules), []);
  assert.deepEqual(E.autoFill(m, recs, offer, empty()), empty());
});

test("넘치거나 그룹에 없는 과목을 알려 주고, 그룹 이름에 교과를 붙인다", () => {
  const offer = offerOf("화명고");
  const rules = { "2-1": { n: [1, 1], set: { 문학: 0, 일본어: 0, 물리학: 1, 화학: 1 } } };
  const w = E.warnings(m, { ...empty(), "2-1": ["물리학", "화학", "보건"] }, offer, rules).map((x) => x.text);
  assert.ok(w.some((x) => x.includes("B그룹(과학)에서는 1과목을 고르는데 2과목")), w.join());
  assert.ok(w.some((x) => x.includes("「보건」은 어느 그룹에도")), w.join());
  assert.equal(E.groupName(m, rules["2-1"], 0), "A그룹");
});

test("숫자를 안 넣었거나 과목보다 많이 고르는 그룹은 저장할 수 없다", () => {
  const set = { 물리학: 0, 화학: 0 };
  assert.match(E.checkRule({ n: [null], set })[0], /몇 과목/);
  assert.match(E.checkRule({ n: [3], set })[0], /2개뿐/);
  assert.match(E.checkRule({ n: [2, 1], set })[1], /과목을 넣어/);
  assert.deepEqual(E.checkRule({ n: [2], set }), [""]);
});

test("모든 일반고에서 정한 수를 넘겨 담지 않고, 앞 과목 없이 담지 않는다", () => {
  for (const s of m.schools.filter((x) => x[2] === "일반고")) {
    const offer = E.schoolOffer(m, s);
    for (const d of ["의예과", "기계공학과", "동양어학과"]) for (const n of [[4, 4, 5], [2, 3, 2]]) {
      const recs = E.recommend(m, { offer, dept: dept(d) }), r = oneGroup(offer, recs, n);
      const plan = E.autoFill(m, recs, offer, empty(), r);
      for (const t of E.TERMS) assert.ok(E.usage(plan, r, t).every(([a, b]) => a <= b), s[0]);
      assert.ok(!E.warnings(m, plan, offer, r).some((w) => /계획에|먼저 놓여/.test(w.text)), s[0] + JSON.stringify(E.warnings(m, plan, offer, r)));
    }
  }
});

test("모두 듣는 과목만 있는 규칙과 예전 주소의 규칙도 되살린다", () => {
  const rules = { "2-1": { n: [], set: { 문학: "fix" } } };
  assert.deepEqual(E.decodeState(E.encodeState({ rules }), m).rules, rules);
  const old = E.decodeState("r2-1=" + encodeURIComponent("3,1|f문학|1일본어")).rules["2-1"];
  assert.deepEqual(old, { n: [3, 1], set: { 문학: "fix", 일본어: 1 }, old: true });
});

test("대수가 2학년에 없고 미적분Ⅰ이 2-1에 열리면 대수를 3학년에 넣지 않는다", () => {
  const offer = unknown("거창대성고");
  const recs = E.recommend(m, { offer, dept: dept("기계공학과") });
  const plan = E.autoFill(m, recs, offer, empty(), oneGroup(offer, recs, [4, 4, 5]));
  assert.ok(!E.planned(plan).has("대수"));
  assert.ok(plan["2-1"].includes("미적분Ⅰ") && plan["2-2"].includes("미적분Ⅱ"), JSON.stringify(plan));
  assert.ok(E.warnings(m, plan, offer).some((w) => w.text.includes("1학년에 배우는 학교")));
  // 올해 1학년 시간표에 대수가 있으므로 실제로는 묻지 않는다. 편제표에도 1학년 2학기에 있다
  const real = offerOf("거창대성고"), rules = E.planRules(m, plans[real.code]["2026"]).rules;
  assert.ok(real.first.has("대수") && E.learned(rules).includes("대수") && !E.warnings(m, plan, real).some((w) => /대수/.test(w.text)));
  assert.deepEqual(["2-1", "2-2", "3-1", "3-2"].map((t) => rules[t].n.map((n, g) => `${E.members(rules[t], g).length}중${n}`).join()), ["8중3,2중1", "3중1,2중1,8중3,2중1", "8중3,7중3", "2중1,4중2,2중1,6중2,2중1"]);
});

test("학과를 바꾸면 견주어 볼 대학도 새 학과에 맞춘다", () => {
  const r = E.moveTargets(T, ["부산대:기계공학부", "서울대:치의학대학원 치의학과"], dept("동양어학과"));
  assert.ok(!r.ids.includes("부산대:기계공학부") && !r.ids.includes("서울대:치의학대학원 치의학과"));
  const e = E.moveTargets(T, ["서울대:의과대학"], dept("기계공학과"));
  assert.deepEqual(e.ids, ["서울대:공과대학 기계공학부"]);
  assert.ok(!target("서울대:수의과대학").depts.includes("의예과"));
});

test("예시 버튼처럼 계획이 없는 상태도 주소로 바꿀 수 있다", () => {
  const st = E.decodeState(E.encodeState({ school: "7150364", dept: "기계공학과", targets: [] }));
  assert.deepEqual(st.plan, empty());
});

const shareRules = {
  1: { n: [], set: { 대수: "fix" } },
  "2-1": { n: [3, 1], set: { 문학: "fix", 물리학: 0, 화학: 0, 생명과학: 0, 지구과학: 0, 정치: 1, "윤리와 사상": 1 } },
  "3-1": { n: [2, 2], set: { 기하: 0, "고급 대수": 0, "고급 미적분": 0, "영미 문학 읽기": 0, "고급 물리학": 1, "고급 화학": 1, "도시의 미래 탐구": 1 } },
};
const tidy = (rules) => Object.entries(rules).map(([t, r]) => [t, r.n, Object.entries(r.set).sort()]);

test("그룹 공유 링크를 그대로 되살리고, 잘린 링크는 받지 않는다", () => {
  const code = E.encodeShare("7150364", shareRules), got = E.decodeShare(m, code);
  assert.equal(got.school[0], "화명고등학교");
  assert.deepEqual(tidy(got.rules), tidy(shareRules));
  assert.match(code, /^[a-z0-9.-]+$/); // 메신저에서 링크가 끊기지 않는 글자만
  assert.ok(code.length < 200, String(code.length));
  for (let i = 0; i < code.length; i++) assert.equal(E.decodeShare(m, code.slice(0, i)), null);
  for (const bad of ["", "abc", "g=1", code.replace("a", "b")]) assert.equal(E.decodeShare(m, bad), null);
});

test("공유 링크에 쓰는 과목 부호가 겹치지 않는다", () => {
  const codes = m.all.map((s) => E.subjectCode(s.name)); // 편성표에만 나오는 과목까지
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((c) => c.length === 4));
});

test("1학년에 배웠다고 표시한 과목은 앞 과목으로 인정한다", () => {
  const offer = unknown("거창대성고"), plan = { ...empty(), "2-1": ["미적분Ⅰ"] };
  assert.ok(E.warnings(m, plan, offer).some((w) => w.ask === "대수"));
  assert.deepEqual(E.warnings(m, plan, offer, { 1: shareRules[1] }), []);
  assert.deepEqual(E.decodeState(E.encodeState({ rules: shareRules }), m).rules[1], shareRules[1]);
});

test("고급 과목은 자동으로 담지 않고 후보로만 보여 준다", () => {
  const offer = offerOf("거창대성고"), recs = E.recommend(m, { offer, dept: dept("기계공학과") });
  const next = E.autoFill(m, recs, offer, empty(), shareRules);
  assert.ok(![...E.planned(next)].some((n) => m.byName.get(n).adv), JSON.stringify(next));
  const may = E.candidates(m, recs, offer, next, shareRules);
  assert.deepEqual(may["2-1"][0].list, ["생명과학", "지구과학"]); // 물리학·화학을 담고 남은 자리
  assert.deepEqual(may["3-1"][0].list, ["고급 대수", "고급 미적분"]);
  assert.deepEqual(may["3-1"][1].list, ["고급 물리학", "고급 화학"]);
  const chain = { ...shareRules, "2-2": { n: [1], set: { "세포와 물질대사": 0, 지구시스템과학: 0 } } };
  assert.deepEqual(E.candidates(m, recs, offer, E.autoFill(m, recs, offer, empty(), chain), chain)["2-2"][0], { list: [], wait: true });
});

test("대학 검색은 단어 첫머리가 맞는 모집단위를 먼저 보여 준다", () => {
  const first = (q) => E.findTargets(T, q, ref.departments)[0].t.name;
  assert.equal(first("서울대 의과대학"), "서울대 의과대학");
  assert.equal(first("서울대 화학부"), "서울대 자연과학대학 화학부");
  assert.equal(first("경희대 의예"), "경희대 의예과");
  assert.equal(first("부산대 기계"), "부산대 기계공학부");
});

test("3학년 과목으로 채운 조건은 확인이 필요하다고 구분한다", () => {
  const offer = offerOf("낙동고"), t = target("서울대:공과대학 전기·정보공학부");
  const rules = { "3-1": { n: [1], set: { 기하: "fix", 미적분Ⅱ: "fix", "전자기와 양자": 0, "화학 반응의 세계": 0 } } };
  const state = (r) => E.evaluate(m, t, offer, E.withFixed({ ...empty(), "2-1": ["물리학"] }, r)).map((x) => x.state);
  assert.deepEqual(state(rules).slice(0, 2), ["done", "later"]);
  assert.deepEqual(state({ "3-1": { n: [1], set: { "전자기와 양자": 0 } } }).slice(0, 2), ["done", "check"]); // 그룹에 없으면 담긴 것이 아니다
  const half = E.evaluate(m, t, offer, { ...empty(), "3-1": ["미적분Ⅱ"] })[1];
  assert.deepEqual([half.state, half.got, half.lack], ["check", ["미적분Ⅱ"], 1]);
});

test("추천 정도가 같은 과목이 자리보다 많으면 임의로 담지 않고 후보로 보여 준다", () => {
  const offer = unknown("낙동고"), recs = E.recommend(m, { offer, dept: dept("전기공학과") });
  const tech = ["기술·가정", "로봇과 공학세계", "창의 공학 설계", "지식 재산 일반", "정보", "인공지능 기초", "데이터 과학", "소프트웨어와 생활"];
  const set = Object.fromEntries(["전자기와 양자", "화학 반응의 세계", ...tech].map((n) => [n, 0]));
  const rules = { "2-1": { n: [2], set: { 물리학: 0, 화학: 0 } }, "3-1": { n: [3], set } };
  const plan = E.autoFill(m, recs, offer, empty(), rules);
  assert.deepEqual(plan["3-1"].sort(), ["전자기와 양자", "화학 반응의 세계"].sort());
  assert.deepEqual(E.candidates(m, recs, offer, plan, rules)["3-1"][0].list, tech);
  // 자리가 넉넉하면 모두 담는다
  assert.equal(E.autoFill(m, recs, offer, empty(), { ...rules, "3-1": { n: [10], set } })["3-1"].length, 10);
});

test("점수가 같으면 그 학과 모집단위들이 많이 권장하는 과목을 먼저 담는다", () => {
  const offer = unknown("낙동고"), order = E.recommend(m, { offer, dept: dept("기계공학과") }).map((r) => r.name);
  assert.ok(order.indexOf("미적분Ⅱ") < order.indexOf("기술·가정"));
  assert.ok(order.indexOf("기하") < order.indexOf("기술·가정"));
});

test("붙여넣은 편제표에서 과목 이름을 찾는다", () => {
  const text = "진로\t고급 물리학\t4\t3\n일반 물리학 4 3\n진로\t미적분 Ⅱ\n영어2, 화학반응의 세계\n기술・가정\n공통국어1\n없는과목이름, 심화 영어 독해와 작문";
  const { found, missed } = E.findSubjects(m, text);
  assert.deepEqual(found.sort(), ["고급 물리학", "물리학", "미적분Ⅱ", "영어Ⅱ", "화학 반응의 세계", "기술·가정", "심화 영어 독해와 작문"].sort());
  assert.ok(missed.includes("없는과목이름"));
  assert.deepEqual(E.findSubjects(m, "고급 물리학").found, ["고급 물리학"]);
  // 공문서에 쓰는 여러 가운뎃점
  for (const dot of ["·", "・", "ㆍ", "‧", "•", "∙", ".", " "]) assert.deepEqual(E.findSubjects(m, `기술${dot}가정`).found, ["기술·가정"], dot);
});

test("안내서에 없는 고급 과목도 이름으로 찾고, 비슷한 과목으로 잘못 읽지 않는다", () => {
  const find = (text) => E.findSubjects(m, text).found.sort();
  assert.deepEqual(find("국제 정치"), ["국제 정치"]); // "정치"가 아님
  assert.deepEqual(find("사회 진로 국제 경제 4 3, 심화 영어 독해1(3)"), ["국제 경제", "심화 영어 독해Ⅰ"]);
  assert.deepEqual(find("도시의 미래 탐구"), ["도시의 미래 탐구"]); // "미래 탐구"가 아님
  assert.deepEqual(find("예술 진로 드로잉 4 3"), ["드로잉"]); // 뒤의 숫자는 학점
  assert.deepEqual(E.findSubjects(m, "영어").missed, ["영어"]); // 번호가 없으면 어느 과목인지 알 수 없음
  for (const s of m.ref.subjects) assert.deepEqual(E.findSubjects(m, s.name, true).found, [s.name]);
});

test("1학년은 처음에 꺼져 있고, 1학년 그룹이나 과목이 있는 주소는 켜진 채로 열린다", () => {
  assert.deepEqual(E.decodeState("").off, ["1-1", "1-2"]);
  const st = { plan: { ...empty(), "1-2": ["정보"] }, targets: [], rules: { "1-2": { n: [1], set: { 정보: 0, "기술·가정": 0, 대수: "fix" } } }, off: ["1-1", "3-2"], parked: { "3-2": { rule: { n: [1], set: { 기하: 0 } }, plan: ["기하"], auto: ["기하"] } } };
  const back = E.decodeState(E.encodeState(st), m);
  assert.deepEqual([back.off, back.rules, back.parked, back.plan], [st.off, st.rules, st.parked, st.plan]);
  const share = E.decodeShare(m, E.encodeShare("9010081", st.rules));
  assert.deepEqual(tidy(share.rules), tidy(st.rules));
});

test("1학년 그룹에 넣은 과목을 추천하고 앞 과목으로 인정한다", () => {
  const offer = offerOf("거창대성고"), d = dept("기계공학과");
  const rules = { "1-2": { n: [1], set: { 대수: 0, 정보: 0 } }, "2-1": { n: [1], set: { 미적분Ⅰ: 0, 문학: "fix" } } };
  const plan = E.autoFill(m, E.recommend(m, { offer, dept: d, rules }), offer, empty(), rules);
  assert.deepEqual([plan["1-2"], plan["2-1"]], [["대수"], ["미적분Ⅰ"]]);
  assert.deepEqual(E.warnings(m, plan, offer, rules), []);
  assert.ok(E.warnings(m, { ...plan, "1-2": ["정보"] }, offer, rules).some((w) => w.text.includes("「대수」"))); // 그룹에 있는데 안 고름
});

test("챗봇에게 물어볼 글: 고른 과목, 남은 자리, 못 채운 권장과목을 적고 꺼 둔 학기는 뺀다", () => {
  const offer = unknown("화명고"), t = target("서울대:공과대학 기계공학부");
  const rules = { 1: shareRules[1], "2-1": shareRules["2-1"], "3-1": { n: [1], set: { 미적분Ⅱ: 0, 기하: 0 } } };
  const ask = (more) => E.askText(m, { offer, dept: dept("기계공학과"), targets: [t], plan: { ...empty(), "2-1": ["물리학", "화학"], "3-1": ["기하"] }, rules, terms: ["2-1", "3-1"], ...more });
  const text = ask();
  for (const line of ["학교: 화명고등학교 (부산광역시 북구, 일반고)", "희망 학과: 기계공학과", "견주어 볼 대학: 서울대 공과대학 기계공학부", "1학년에 배우는 과목: 대수", "- 모두 듣는 과목: 문학",
    "- 물리학, 화학, 생명과학, 지구과학 중 3과목: 물리학, 화학을 골랐고 1과목이 남았어요", "- 정치, 윤리와 사상 중 1과목: 아직 못 골랐어요",
    "[3학년 1학기] 실제로 열리는지는 학교에 확인해야 해요", "- 미적분Ⅱ, 기하 중 1과목: 기하를 골랐어요", "- 서울대 공과대학 기계공학부: 기하와 미적분Ⅱ 모두",
    "- 남은 2자리는 무엇으로 채우면 좋을지 이유와 함께 견주어 주세요."]) assert.ok(text.split("\n").includes(line), `${line}\n---\n${text}`);
  assert.ok(!text.includes("예시"));
  assert.ok(ask({ example: true }).includes("실제 편제와 달라요"));
  assert.ok(!ask({ terms: ["2-1"] }).includes("[3학년"));
  assert.ok(ask({ plan: { ...empty(), "2-1": ["정치", "윤리와 사상"] } }).includes("정치, 윤리와 사상을 골라서 1과목이 넘쳐요"));
});

test("챗봇에게 물어볼 글: 그룹이 없으면 고르는 수를 지어내지 않고, 모든 학교에서 만들 수 있다", () => {
  for (const s of m.schools) {
    const text = E.askText(m, { offer: E.schoolOffer(m, s), dept: null, plan: empty(), terms: ["2-1", "2-2", "3-1", "3-2"] });
    assert.ok(text.startsWith("고등학교 과목 선택") && text.includes(`학교: ${s[0]} (`) && text.length < 1500, s[0]);
    assert.ok(!/중 \d+과목|남은 \d+자리|undefined|null|NaN/.test(text), text);
    if (s[4].length || s[5].length) assert.ok(text.includes("몇 과목을 고르게 하는지는 아직 다 확인하지 못했어요"), s[0]);
  }
});

test("3학년이 한 칸이던 때의 주소와 공유 링크도 열린다", () => {
  const third = { n: [2], set: { "화법과 언어": "fix", 미적분Ⅱ: 0, 기하: 0, "전자기와 양자": 0 } };
  const second = { n: [3, 1], set: { 문학: "fix", 물리학: 0, 화학: 0, 생명과학: 0, 지구과학: 0, 정치: 1, "윤리와 사상": 1 } };
  // 그때 버전이 만든 글자 그대로
  const share = E.decodeShare(m, "7150364.0gglh.a1lq2-307429vjicv5we6e0-17ne689h4.ccule-27gfmbfa1mzmd.qph");
  assert.deepEqual([tidy(share.rules), share.third], [tidy({ 1: shareRules[1], "2-1": second, "3-1": third }), true]);
  const groups = "g2-1=3,1|f문학|0물리학|0화학|0생명과학|0지구과학|1정치|1윤리와+사상", old = "2|0기하|0미적분Ⅱ|0전자기와+양자|f화법과+언어";
  const on = E.decodeState(`s=7150364&d=기계공학과&p2-1=물리학&p3=기하&a=기하&v=2&g1=|f대수&${groups}&g3=${old}`, m);
  assert.deepEqual([on.rules, on.plan, on.auto, on.off, on.third], [{ 1: shareRules[1], "2-1": second, "3-1": third }, { ...empty(), "2-1": ["물리학"], "3-1": ["기하"] }, ["기하"], ["1-1", "1-2"], true]);
  const off = E.decodeState(`s=7150364&p2-1=물리학&v=2&${groups}&o=1-1|1-2|3&h3=${old}&q3=기하&b3=기하`, m);
  assert.deepEqual([off.off, off.parked, off.third], [["1-1", "1-2", "3-1", "3-2"], { "3-1": { rule: third, plan: ["기하"], auto: ["기하"] } }, undefined]);
  assert.ok(!E.decodeState(E.encodeState(on), m).third); // 다시 저장하면 알림이 되풀이되지 않는다
});

test("3학년 그룹까지 넣으면 채울 수 있는 조건을 구분한다", () => {
  const offer = offerOf("화명고"), t = target("서울대:공과대학 기계공학부");
  const state = (rules, plan = empty()) => E.evaluate(m, t, offer, E.withFixed(plan, rules), rules).map((r) => r.state);
  assert.deepEqual(state({}), ["open", "check", "open"]); // 미적분Ⅱ는 2학년 시간표에 없음
  assert.deepEqual(state({ "3-2": { n: [1], set: { 미적분Ⅱ: 0, 문학: 0 } } }), ["open", "next", "open"]);
  assert.deepEqual(state({ "3-2": { n: [1], set: { 미적분Ⅱ: 0, 문학: 0 } } }, { ...empty(), "2-2": ["기하"], "3-2": ["미적분Ⅱ"] })[1], "later");
  // 그룹을 넣은 학기는 시간표가 아니라 그룹을 본다
  const only = { "2-1": { n: [1], set: { 문학: 0, 일본어: 0 } }, "2-2": { n: [1], set: { 문학: 0, 일본어: 0 } } };
  assert.deepEqual(E.termsOf(offer, only, "물리학"), []);
  assert.ok(state(only).every((x) => x === "check"));
});

test("편성표를 선택 그룹으로 바꾸고, 어느 입학 연도의 표인지 알아본다", () => {
  const id = m.rank, common = [[id("문학")], [1, id("물리학"), id("화학")]];
  const years = {
    2026: { f: "a", t: { 1: [[id("정보")]], "2-1": common, "2-2": [[], [1, id("기하"), id("미적분Ⅰ")]] }, swap: [[id("음악"), id("미술")]] },
    2027: { f: "b", t: { "2-1": common, "2-2": [[], [2, id("기하"), id("확률과 통계"), id("미적분Ⅰ")]] }, many: 1, note: "기하와 경제 수학은 하나만" },
  };
  const a = E.planRules(m, years[2026]), b = E.planRules(m, years[2027]);
  assert.deepEqual(a.rules, { 1: { n: [], set: { 정보: "fix" } }, "2-1": { n: [1], set: { 문학: "fix", 물리학: 0, 화학: 0 } }, "2-2": { n: [1], set: { 기하: 0, 미적분Ⅰ: 0 } } });
  assert.deepEqual([a.lack, a.swap, a.many, b.many, b.file], [["3-1", "3-2"], [["음악", "미술"]], false, true, "b"]);
  assert.deepEqual([a.note, b.note], ["", "기하와 경제 수학은 하나만"]);
  // 표에 없는 학기의 내 그룹과 직접 표시한 1학년 과목은 남고, 다른 해로 바꾸면 그 해의 것만 바뀐다
  const mine = { n: [1], set: { 미적분Ⅱ: 0, 경제: 0 } }, start = { 1: { n: [], set: { 대수: "fix" } }, "2-1": mine, "3-1": mine };
  const one = E.usePlan(m, years, "2026", start), two = E.usePlan(m, years, "2027", one);
  assert.deepEqual(one, { 1: { n: [], set: { 대수: "fix", 정보: "fix" } }, "2-1": a.rules["2-1"], "2-2": a.rules["2-2"], "3-1": mine });
  assert.deepEqual(two, { 1: { n: [], set: { 대수: "fix" } }, "2-1": b.rules["2-1"], "2-2": b.rules["2-2"], "3-1": mine });
  const now = (rules) => { const p = E.planNow(m, years, rules); return p && [p.years, p.same, p.left]; };
  assert.deepEqual(now(one), [["2026"], ["2-1", "2-2"], []]);
  assert.deepEqual(now(two), [["2027"], ["2-1", "2-2"], []]);
  assert.deepEqual(now({ ...two, "2-2": mine }), [["2027"], ["2-1"], ["2-2"]]); // 남은 학기는 두 해가 같지만, 1학년 과목으로 어느 해인지 안다
  assert.equal(now(start), null);
  assert.equal(E.planNow(m, undefined, one), null);
  assert.ok(!E.sameRule({ n: [1], set: { 기하: 0 } }, { n: [1], set: { 기하: 0, 경제: 0 } }));
  // 한 해 표에만 있는 학기: 다른 해로 바꾸면 앞서 불러온 그룹을 남기지 않는다
  const short = { 2026: years[2026], 2027: { f: "b", t: { "2-1": common } } };
  assert.deepEqual(Object.keys(E.usePlan(m, short, "2027", one)), ["1", "2-1", "3-1"]);
});

const steps = { "2-1": { n: [2], set: { 대수: "fix", 물리학: 0, 화학: 0, 생명과학: 0, 지구과학: 0 } }, "2-2": { n: [1, 1], set: { 미적분Ⅰ: "fix", "세포와 물질대사": 0, "역학과 에너지": 0, 지구시스템과학: 0, 정치: 1, 경제: 1 } }, "3-1": { n: [2], set: { "생물의 유전": 0, "전자기와 양자": 0, 행성우주과학: 0, 미적분Ⅱ: 0, 물리학: 0 } } };

test("앞 학기에 고를 수 있던 앞 과목을 고르지 않으면 막고, 아직 모르는 것은 막지 않는다", () => {
  const offer = offerOf("화명고"), wall = (picks, name, t = "3-1", rules = steps) => E.barrier(m, offer, { ...empty(), ...picks }, rules, name, t);
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "생물의 유전"), "생명과학"); // 자리가 다 찼는데 고르지 않음
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "세포와 물질대사", "2-2"), "생명과학");
  assert.equal(wall({ "2-1": ["물리학"] }, "생물의 유전"), ""); // 아직 한 자리가 남음
  assert.equal(wall({ "2-1": ["물리학", "생명과학"] }, "생물의 유전"), "");
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "미적분Ⅱ"), ""); // 앞 과목을 모두 듣는 과목으로 배움
  assert.equal(wall({ "2-1": ["생명과학", "화학"] }, "전자기와 양자"), ""); // 물리학을 같은 학기에 고를 수 있음
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "경제"), ""); // 사회는 꼭 지켜야 하는 순서가 아님
  const pair = (a, b) => wall({ "2-1": ["기하"] }, b, "3-1", { "2-1": { n: [1], set: { [a]: 0, 기하: 0 } }, "3-1": { n: [1], set: { [b]: 0, 경제: 0 } } });
  assert.deepEqual([pair("영어Ⅰ", "영어Ⅱ"), pair("대수", "미적분Ⅰ"), pair("대수", "경제 수학"), pair("사회와 문화", "정치")], ["영어Ⅰ", "", "", ""]); // 노선도의 실선만 막는다
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "심화 중국어"), ""); // 중국어를 여는지 모름 (1학년에 배웠을 수도 있음)
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "생물의 유전", "3-1", { ...steps, 1: { n: [], set: { 생명과학: "fix" } } }), ""); // 1학년에 배움
  assert.equal(wall({}, "생물의 유전", "3-1", {}), ""); // 그룹을 아직 넣지 않음
  assert.equal(wall({ "2-1": ["물리학", "화학"] }, "생물의 유전", "3-1", { ...steps, "3-1": { n: [1], set: { 생명과학: "fix", "생물의 유전": 0, 미적분Ⅱ: 0 } } }), ""); // 같은 학기에 모두 듣는 과목
});

test("순서가 맞지 않게 고른 과목은 고른 자리에 띄울 말을 함께 돌려준다", () => {
  const offer = offerOf("화명고"), warn = (picks, rules = steps) => E.warnings(m, { ...empty(), ...picks }, offer, rules).filter((w) => w.brief);
  const [w, ...rest] = warn({ "2-1": ["물리학", "화학"], "2-2": ["세포와 물질대사"] });
  assert.deepEqual([w.name, w.term, w.ask, w.unsure, rest.length], ["세포와 물질대사", "2-2", "생명과학", false, 0]);
  assert.match(w.brief, /「생명과학」을 먼저 배워야 하는데 고르지 않았어요/);
  assert.deepEqual(warn({ "2-1": ["물리학", "생명과학"], "2-2": ["세포와 물질대사"] }), []);
  // 학교가 앞 과목을 열지 않으면 학생이 바꿀 수 없으므로 고른 자리에 띄우지 않는다
  assert.deepEqual(warn({ "2-2": ["세포와 물질대사"] }, { ...steps, "2-1": { n: [1], set: { 물리학: 0, 화학: 0 } } }), []);
  // 꺼 둔 학기에 골라 둔 것도 앞 과목으로 본다
  const later = (picks) => E.warnings(m, { ...empty(), "2-2": ["세포와 물질대사"] }, offer, { "2-2": steps["2-2"] }, { plan: { "2-1": picks }, rules: { "2-1": steps["2-1"] } }).filter((x) => x.brief).map((x) => x.name);
  assert.deepEqual([later(["물리학", "생명과학"]), later(["물리학", "화학"])], [[], ["세포와 물질대사"]]);
  // 앞 학기 그룹을 아직 넣지 않았으면 고르지 않은 것인지 알 수 없다
  const some = m.schools.map((s) => E.schoolOffer(m, s)).find((o) => o.terms("생명과학").includes("2-1") && !o.missing.length);
  assert.equal(E.warnings(m, { ...empty(), "2-2": ["세포와 물질대사"] }, some, {}).find((x) => x.brief)?.unsure, true);
});

test("3학년에 보여 줄 과목: 실제 편성표에서 많이 여는 순서이고, 빠지거나 겹치는 과목이 없다", () => {
  for (const t of ["2-1", "2-2", "3-1", "3-2"]) {
    const u = E.usualSubjects(m, t), all = [...u.must, ...u.usual, ...u.rare, ...u.hard];
    assert.equal(new Set(all).size, all.length, t);
    assert.deepEqual(all.sort(), ref.subjects.filter((s) => s.type !== "공통").map((s) => s.name).sort(), t);
    assert.ok(ref.sampled[t] > 400, t);
  }
  const { must, usual, rare, hard } = E.usualSubjects(m, "3-1");
  for (const n of ["확률과 통계", "영어 독해와 작문", "화법과 언어"]) assert.ok(must.includes(n), n);
  assert.ok(usual.indexOf("전자기와 양자") < usual.indexOf("역학과 에너지") && rare.includes("물리학") && hard.includes("고급 물리학"));
});

test("대학 조건: 같은 그룹의 정원 안에서 함께 들을 수 있는 과목만 센다", () => {
  const offer = offerOf("화명고"), check = (items, rules, picks = {}) => {
    const [r] = E.evaluate(m, { reqs: [{ label: items.join("·"), items, min: items.length }] }, offer, E.withFixed(picks, rules), rules);
    return [r.state, r.lack, r.tight];
  };
  assert.deepEqual(check(["물리학", "화학"], { "2-1": one("물리학", "화학"), "2-2": fixed("기하") }), ["check", 1, true]); // 둘 중 하나만 들을 수 있음
  assert.deepEqual(check(["물리학", "화학"], { "2-1": one("물리학", "화학"), "2-2": one("물리학", "기하") }), ["open", 0, false]); // 물리학을 2학기로 옮기면 둘 다
  // 정원을 넘겨 담으면 다 들을 수 없으므로 채운 것이 아니다. 어느 과목을 빼도 남는 만큼만 센다
  const pair = { "2-1": one("물리학", "화학", "음악") }, both1 = { "2-1": ["물리학", "화학"] };
  assert.deepEqual([check(["물리학", "화학"], pair, both1), check(["물리학"], pair, both1)[0], check(["물리학"], pair, { "2-1": ["물리학"] })[0]], [["check", 1, true], "open", "done"]);
  const [any] = E.evaluate(m, { reqs: [{ label: "하나", items: ["물리학", "화학"], min: 1 }] }, offer, E.withFixed(both1, pair), pair);
  assert.deepEqual([any.state, any.over], ["done", false]); // 둘 중 무엇을 빼도 한 과목은 남는다
  const [must] = E.evaluate(m, { reqs: [{ label: "물리학 포함", items: ["물리학", "화학"], min: 1, must: ["물리학"] }] }, offer, E.withFixed(both1, pair), pair);
  assert.deepEqual([must.state, must.over], ["open", true]);
  // 3학년 과목을 담았다고 "2학년에 가능"이 되지 않는다
  const rules = { "2-1": fixed("문학"), "2-2": one("기하", "정치"), "3-1": one("미적분Ⅱ", "음악") }, both = ["기하", "미적분Ⅱ"];
  assert.deepEqual([check(both, rules)[0], check(both, rules, { "3-1": ["미적분Ⅱ"] })[0], check(both, rules, { "2-2": ["기하"], "3-1": ["미적분Ⅱ"] })[0]], ["next", "next", "later"]);
});

test("꺼 둔 학기는 들을 수 있는 학기로 세지 않는다", () => {
  const school = E.searchSchools(m, "화명고")[0], on = E.schoolOffer(m, school), off = E.schoolOffer(m, school, ["2-2"]), name = [...on.s2].find((n) => !on.s1.has(n));
  assert.deepEqual([E.termsOf(on, {}, name), E.termsOf(off, {}, name), off.terms(name)], [["2-2"], [], ["2-2"]]); // 시간표에 있다는 사실은 그대로
});

test("추천대로 담기: 동점이어도 모두 들어가는 자리가 있으면 담고, 고급 과목은 관련 과목이어도 담지 않는다", () => {
  const offer = offerOf("화명고"), fill = (subjects, rules) => E.autoFill(m, E.recommend(m, { offer, dept: { name: "가상 학과", subjects }, rules }), offer, empty(), rules);
  const plan = fill(["물리학", "화학"], { "2-1": one("물리학", "화학"), "2-2": one("물리학", "생명과학") });
  assert.deepEqual([plan["2-1"], plan["2-2"]], [["화학"], ["물리학"]]);
  assert.deepEqual(fill(["물리학", "화학"], { "2-1": one("물리학", "화학") }), empty()); // 자리가 하나뿐이면 임의로 고르지 않는다
  assert.deepEqual(fill(["고급 물리학"], { "2-1": fixed("물리학"), "3-1": one("고급 물리학", "음악") })["3-1"], []);
});

test("한 학기를 고쳐도 불러올 때 고른 입학 연도의 편성표로 안내한다", () => {
  const id = m.rank, year = (note, first, other) => ({ f: note, note, t: { 1: [[id(first)]], "2-1": [[id("문학")], [1, id("물리학"), id("화학")]], "2-2": [[], [1, id("기하"), id(other)]] } });
  const years = { 2026: year("예전 안내", "정보", "미적분Ⅰ"), 2027: year("새 안내", "정보", "미적분Ⅱ") }, edited = { ...E.usePlan(m, years, "2027", {}), "2-2": one("기하", "확률과 통계") };
  const now = (picked) => { const p = E.planNow(m, years, edited, picked); return [p.years, p.note, p.left]; };
  assert.deepEqual(now("2027"), [["2027"], "새 안내", ["2-2"]]);
  const cleared = { ...edited }; delete cleared["2-2"]; // 두 해가 다른 학기의 그룹을 지워도 고른 해는 그대로다
  assert.deepEqual(E.planNow(m, years, cleared, "2027").years, ["2027"]);
  assert.deepEqual(E.planNow(m, { ...years, 2028: years[2027] }, E.usePlan(m, years, "2027", {}), "2027").years, ["2027", "2028"]); // 표가 아예 같은 해는 함께 적는다
  assert.deepEqual(now(""), [["2026", "2027"], "", ["2-2"]]); // 고른 해를 모르는 예전 주소: 해마다 다른 안내는 적지 않는다
  // 다른 해로 바꾸면 앞서 불러온 해의 1학년 과목을 남기지 않는다
  const two = { 2026: year("예전 안내", "정보", "미적분Ⅰ"), 2027: year("새 안내", "일본어", "미적분Ⅱ") }, mine = { ...E.usePlan(m, two, "2027", {}), "2-2": one("기하", "확률과 통계") };
  assert.deepEqual(E.learned(E.usePlan(m, two, "2026", mine, "2027")), ["정보"]);
  // 학기를 모두 고쳐서 어느 표인지 알아볼 수 없어도 같다. 직접 표시한 1학년 과목은 남긴다
  const all = { ...mine, 1: fixed("일본어", "한문"), "2-1": one("물리학", "생명과학") };
  assert.equal(E.planNow(m, two, all, "2027"), null);
  assert.deepEqual(E.learned(E.usePlan(m, two, "2026", all, "2027")), ["한문", "정보"]);
  // 2·3학년 그룹이 같아도 1학년 과목이나 학교가 적은 조건이 다르면 같은 표로 묶지 않는다
  const same = year("안내", "정보", "미적분Ⅰ"), pair = (other) => E.planNow(m, { 2026: same, 2027: other }, E.usePlan(m, { 2026: same }, "2026", {}), "2026").years;
  assert.deepEqual([pair(year("안내", "정보", "미적분Ⅰ")), pair(year("안내", "한문", "미적분Ⅰ")), pair(year("다른 안내", "정보", "미적분Ⅰ"))], [["2026", "2027"], ["2026"], ["2026"]]);
});

test("맞지 않는 그룹과 지금 자료에 없는 과목은 걸러 내고 알린다", () => {
  const a = E.decodeState("s=7150364&k=a-0&o=1-1|1-2|2-2&q2-2=없는과목|기하&p3-1=없는과목|문학&a=없는과목|문학&v=2", m);
  assert.deepEqual([a.rules, a.broken, a.parked["2-2"].plan, a.plan["3-1"], a.auto, a.lost], [{}, ["2-1"], ["기하"], ["문학"], ["문학"], 1]);
  const b = E.decodeState("s=7150364&g2-1=1|0없는과목|0물리학|0화학", m);
  assert.deepEqual([b.rules["2-1"], b.lost, b.broken], [one("물리학", "화학"), 1, undefined]);
  assert.equal(E.decodeState("s=7150364&k=a", m).broken, undefined); // 비어 있는 그룹은 넣지 않은 것과 같다
  // 뒤가 잘린 주소: 남은 것만 되살리고, 읽지 못한 과목이 있다고 알린다
  const whole = E.encodeState({ school: "7150364", rules: { "2-1": one("물리학", "화학", "생명과학") } }), ends = [1, 2, 3].map((n) => E.decodeState(whole.slice(0, -n), m).lost);
  assert.deepEqual([E.decodeState(whole, m).lost, ends, E.decodeState("s=7150364&v=2&p2-1=물리학|화", m).lost], [undefined, [1, 1, 1], 1]);
  // 공유 링크: 없는 과목이 몇 개인지 알려 주고, 남은 과목으로 고르는 수가 맞지 않으면 받지 않는다
  const share = (n) => E.decodeShare(m, E.encodeShare("7150364", { "3-1": { n: [n], set: { 물리학: 0, 화학: 0, 없는과목: 0 } } }));
  assert.deepEqual([share(2).rules["3-1"], share(2).lost, share(3)], [{ ...one("물리학", "화학"), n: [2] }, 1, null]);
  // 예전 항목과 새 항목이 함께 있으면 새 항목을 쓴다
  const mixed = E.decodeState("s=7150364&p3=기하&p3-1=미적분Ⅱ&p3-2=문학&v=2", m);
  assert.deepEqual([mixed.plan["3-1"], mixed.plan["3-2"], mixed.third], [["미적분Ⅱ"], ["문학"], undefined]);
});

test("다른 학기에 여는 과목을 안다: 2학년 시간표와 선택 그룹", () => {
  const offer = offerOf("화명고"), at = (name, t, rules = {}) => E.elsewhere(offer, rules, name, t);
  assert.deepEqual([at("물리학", "3-1"), at("전자기와 양자", "3-1"), at("물리학", offer.terms("물리학")[0])], [offer.terms("물리학"), [], []]);
  assert.deepEqual(at("전자기와 양자", "3-2", { "3-1": one("전자기와 양자", "생물의 유전") }), ["3-1"]);
  // 2학년 과목을 3학년에 또 여는 학교는 드물다. 새 지역을 넣어 이 비율이 커지면 3학년 창에서 접어 두는 까닭이 없어진다
  // 부산은 열 수 있는 과목을 모두 적은 표라서 뺀다
  let two = 0, again = 0;
  const busan = new Set(m.schools.filter((s) => s[1].startsWith("부산")).map((s) => s[3]));
  for (const [code, years] of Object.entries(plans)) {
    if (busan.has(code)) continue;
    const { t } = Object.values(years).at(-1), of = (...terms) => new Set(terms.flatMap((x) => (t[x] ? [...t[x][0], ...t[x].slice(1).flatMap((g) => g.slice(1))] : [])));
    if (!["2-1", "2-2", "3-1", "3-2"].every((x) => t[x])) continue;
    const third = of("3-1", "3-2");
    for (const i of of("2-1", "2-2")) { two++; again += third.has(i); }
  }
  assert.ok(two > 10000 && again / two < 0.05, `${again}/${two}`);
});

test("안내서에 있는 과목은 모두 소개가 있고, 챗봇에게 물을 글에 들어간다", () => {
  for (const s of ref.subjects) assert.equal(!!s.about, !s.adv && s.type !== "공통", s.name);
  assert.ok(ref.subjects.every((s) => !s.about || (/다\.?$/.test(s.about) && !/ {2}|^ | $/.test(s.about))));
  const offer = offerOf("화명고"), text = E.askSubject(m, { offer, dept: dept("기계공학과"), name: "화학" });
  for (const x of ["「화학」에서 무엇을 배우고", "기계공학과에 가려는 학생", "학교: 화명고등학교", "과목: 화학 (과학, 일반 선택)", "안내서의 소개: 화학은"]) assert.ok(text.includes(x), x);
  const extra = E.askSubject(m, { offer, dept: null, name: "인공지능 모델링" });
  assert.ok(extra.includes("안내서에 없고") && !extra.includes("안내서의 소개") && extra.includes("아직 못 정했어요") && !/undefined|null|false/.test(extra + text));
});

test("이름을 칠 때 우리 학교나 같은 유형 학교가 여는 과목만 추천한다", () => {
  const list = (q) => E.suggestable(m, offerOf(q), plans), extra = (q) => list(q).filter((n) => m.byName.get(n).extra);
  // 편제표에 적은 학교에서는 추천하고, 다른 일반고에서는 추천하지 않는다. 이름을 그대로 치면 어디서나 찾는다
  assert.ok(list("세교고").includes("인공지능 모델링") && !list("거창대성고").includes("인공지능 모델링"));
  assert.deepEqual(E.findSubjects(m, "인공지능 모델링").found, ["인공지능 모델링"]);
  assert.ok(extra("거창대성고").length < 15 && extra("거창대성고").includes("프로그래밍"));
  assert.ok(extra("경기외국어고").includes("국제 경제") && !extra("거창대성고").includes("국제 경제")); // 외고·국제고 계열 과목
  assert.ok(ref.subjects.every((s) => s.type === "공통" || list("거창대성고").includes(s.name)));
  // 어느 학교가 여는지
  assert.deepEqual([E.openedBy(m, "인공지능 모델링"), E.plannedBy(m, plans, "인공지능 모델링").n > 2, E.plannedBy(m, plans, "인공지능 모델링").grades], [[], true, ["3"]]);
  assert.equal(E.openedBy(m, "고급 물리학")[0][0], "과학고·영재학교");
  assert.deepEqual(["과학고", "외국어고", "마이스터고"].map((x) => E.schoolType({ name: `가상${x}등학교`, kind: "특목고" })), ["과학고·영재학교", "외고·국제고", "마이스터고 등"]);
});

test("예시로 쓰는 학교는 네 학기 편제표가 모두 있고, 추천대로 담으면 고른 대학의 권장과목이 채워진다", () => {
  const { school, dept: name, targets } = E.EXAMPLE, years = plans[school], rules = E.usePlan(m, years, Object.keys(years).at(-1), {});
  const s = m.schools.find((x) => x[3] === school), offer = E.schoolOffer(m, s), chosen = targets.map((id) => E.allTargets(ref).find((t) => t.id === id));
  assert.equal(s[0], "향남고등학교");
  assert.deepEqual(["2-1", "2-2", "3-1", "3-2"].filter((t) => !rules[t]), []);
  const plan = E.autoFill(m, E.recommend(m, { offer, dept: dept(name), targets: chosen, rules }), offer, empty(), rules);
  for (const t of chosen) for (const r of E.evaluate(m, t, offer, E.withFixed(plan, rules), rules)) assert.ok(["done", "later"].includes(r.state), `${t.name} ${r.label} ${r.state}`);
});

test("모든 학교 편성표: 저장·공유한 뒤에도 그대로이고, 추천이 정한 수를 넘지 않는다", () => {
  assert.equal(load("schools.json").stamp, ref.stamp);
  assert.equal(planFile.stamp, ref.stamp); // 과목 번호가 같은 목록에서 나왔는지
  const school = new Map(m.schools.map((s) => [s[3], s])), d = dept("기계공학과");
  let count = 0;
  for (const [code, years] of Object.entries(plans)) for (const year of Object.keys(years)) {
    const at = `${school.get(code)?.[0]} ${year}`, offer = E.schoolOffer(m, school.get(code)), rules = E.usePlan(m, years, year, {});
    const p = E.planRules(m, years[year]); // 비워 둔 학기에는 모두 까닭이 있고, 옮겨 둔 초안은 그룹 수가 넘치지 않는다
    assert.ok(p.whole || p.lack.every((t) => p.why[t]?.length > 10), at);
    assert.ok(Object.entries(p.drafts).every(([t, r]) => p.lack.includes(t) && r.n.length <= E.MAX_GROUPS && Object.keys(r.set).length), at);
    if (!Object.keys(rules).some((t) => t[0] !== "1")) { assert.ok(!Object.keys(rules).length && (p.whole || p.lack.length === 4), at); continue; }
    for (const [t, r] of Object.entries(rules)) assert.ok(r.n.length <= E.MAX_GROUPS && E.checkRule(r).every((x) => !x) && r.n.every((n, g) => n < E.members(r, g).length), `${at} ${t}`);
    const text = E.encodeState({ school: code, dept: d.name, targets: [], rules });
    assert.ok(text.length < 1500, `${at} ${text.length}`); // 부산은 그룹에 50과목이 넘는 학교가 있습니다
    assert.deepEqual(E.decodeState(text, m).rules, rules, at);
    assert.deepEqual(E.decodeShare(m, E.encodeShare(code, rules)).rules, rules, at);
    const now = E.planNow(m, years, rules);
    assert.ok(now.years.includes(year) && !now.left.length, at);
    // 번호가 빠진 이름("미적분")이 짝(미적분Ⅱ)과 함께 남아 있지 않다
    const names = new Set(Object.values(rules).flatMap((r) => Object.keys(r.set)));
    assert.ok(!["미적분", "영어"].some((n) => names.has(n) && names.has(`${n}Ⅰ`) !== names.has(`${n}Ⅱ`)), at);
    const recs = E.recommend(m, { offer, dept: d, rules }), plan = E.autoFill(m, recs, offer, empty(), rules), all = E.TERMS.flatMap((t) => [...plan[t], ...E.fixedIn(rules, t)]);
    for (const t of E.TERMS) assert.ok(E.usage(plan, rules, t).every(([a, b]) => a <= b), at);
    assert.ok(E.TERMS.every((t) => plan[t].every((n) => typeof E.groupOf(rules[t], n) === "number")), at);
    assert.ok(!E.TERMS.flatMap((t) => plan[t]).some((n) => all.filter((x) => x === n).length > 1), at); // 이미 듣는 과목을 또 담지 않는다
    E.candidates(m, recs, offer, plan, rules);
    // 앱이 담은 과목에 순서 경고가 붙지 않는다
    const mine = E.TERMS.flatMap((t) => plan[t]);
    assert.deepEqual(E.warnings(m, plan, offer, rules).filter((w) => w.brief && !w.unsure && mine.includes(w.name)), [], at);
    assert.ok(E.TERMS.every((t) => plan[t].every((n) => !E.barrier(m, offer, plan, rules, n, t))), at);
    count++;
  }
  assert.ok(count > 800, String(count));
});

test("모든 학교에 두 학기 시간표가 있고, 과목 뒤에 붙은 분반 표시를 떼고 읽는다", () => {
  // 광주·전남은 통합 전 학교 코드로 남은 1학기까지 이어야 한다
  assert.deepEqual(m.schools.map((s) => E.schoolOffer(m, s)).filter((o) => o.missing.length).map((o) => o.name), []);
  const at = (q, t, ...names) => { const o = offerOf(q); for (const n of names) assert.ok(o.terms(n).includes(t), `${o.name} ${t} ${n}`); return o; };
  at("고려고", "2-1", "문학", "대수", "물리학", "생명과학"); at("순천고", "2-1", "화학", "지구과학", "세계사"); at("녹동고", "2-1", "대수");
  // "물리학선", "대수선택1", "정치가", "물질과 에너지월12수3금2"
  at("강원고", "2-1", "물리학", "화학", "생명과학"); at("효성여자고", "2-1", "대수", "미적분Ⅰ", "영어Ⅰ"); at("신철원고", "2-2", "정치", "기하"); at("청원여자고", "2-2", "물질과 에너지");
  // 진짜로 다른 과목은 자르지 않는다
  assert.ok(offerOf("경북과학고등").etc.includes("화학 과제연구") && offerOf("울산외국어고").etc.includes("심화 영어Ⅱ"));
});

test("한 학기 시간표가 없는 학교에서는 그 학기를 모른다고 보고 넘겨짚지 않는다", () => {
  const s = [...E.searchSchools(m, "강진고")[0]]; s[4] = []; s[6] = []; // 지금은 그런 학교가 없어서 1학기를 비워 본다
  const full = offerOf("강진고"), offer = E.schoolOffer(m, s), unseen = (o) => E.warnings(m, { ...empty(), "2-1": ["물리학"] }, o, {}).some((w) => w.text.includes("시간표에서 보이지 않았어요"));
  assert.deepEqual([full.missing, offer.missing], [[], [1]]);
  // 「미적분Ⅰ」이 2학기에 열려도 「대수」를 1학년에 배웠다고 보지 않고, 1학기에 담은 과목이 시간표에 없다고 경고하지 않는다
  assert.ok(offer.has("미적분Ⅰ") && !offer.has("대수") && !E.likelyTaken(m, offer, "대수") && E.likelyTaken(m, { ...offer, missing: [] }, "대수"));
  assert.deepEqual([unseen(full), unseen(offer)], [true, false]);
  assert.ok(!/undefined|null/.test(E.askText(m, { offer, dept: null, plan: empty(), rules: {}, terms: ["2-1", "2-2", "3-1"] })));
});

test("인천 편제표를 원본과 같은 그룹으로 읽고, 전주 학교의 2027년 입학생 표가 있다", () => {
  const code = (q) => offerOf(q).code, at = (q, year) => E.planRules(m, plans[code(q)][year]), sizes = (r) => r.n.map((n, g) => `${E.members(r, g).length}중${n}`);
  // 인하사대부고 원본(엑셀): 2학년 1학기 택(1) 3과목, 택(4) 11과목 / 3학년 2학기 택(5) 9과목, 택(4) 10과목
  const inha = at("인하사대부고", "2026"), r = inha.rules;
  assert.deepEqual(["2-1", "2-2", "3-1", "3-2"].map((t) => sizes(r[t]).sort()), [["11중4", "3중1"], ["11중4"], ["11중4", "3중1"], ["10중4", "9중5"]]);
  assert.deepEqual(E.members(r["2-1"], "fix").sort(), ["대수", "생태와 환경", "스포츠 문화", "영어Ⅰ", "음악", "화법과 언어"]); // 생태와 환경↔인간과 철학은 한 학기에 하나씩
  assert.ok(E.members(r["2-2"], "fix").includes("인간과 철학") && inha.note.includes("한 과목은 무조건"));
  // "[순증]"은 희망자만 더 듣는 과목이라 넣지 않는다. 학점을 엉뚱한 학기에 적은 학기는 비워 둔다
  assert.ok(!Object.values(at("부개고", "2026").rules).some((x) => "간호의 기초" in x.set || Object.keys(x.set).some((n) => n.includes("순증"))));
  // 교육청에 낸 표에 빈 학기가 있던 학교는 학교알리미에 공시한 표가 온전하면 그것을 쓴다
  assert.ok(/^[0-9a-f]{8}-/.test(at("인천고", "2026").file) && !at("인천고", "2026").lack.length);
  // 목록의 첫 쪽(가장 새 파일)을 빠뜨리지 않는다
  for (const q of ["전주여고", "전주고", "전주한일고"]) assert.ok(plans[code(q)]["2027"], q);
  const count = (x) => Object.keys(plans).filter((c) => m.schools.find((s) => s[3] === c)[1].startsWith(x)).length;
  assert.deepEqual(["경기", "인천", "전북"].map((x) => count(x) >= { 경기: 380, 인천: 80, 전북: 85 }[x]), [true, true, true]);
});

test("한 묶음에 같은 과목이 두 번 적힌 원본은 알려 주고, 어느 과목의 오타인지 알 수 있을 때만 바로잡는다", () => {
  const at = (code, year) => E.planRules(m, plans[code][year]), c = (q) => offerOf(q).code;
  // 경기창조고 원본: 2학년 1학기 택3 "물리학, 화학, 생명과학, 화학". 2026학년도 2학년 시간표에는 지구과학이 있다
  for (const year of ["2026", "2027"]) {
    const { rules, care } = at(c("경기창조고"), year), set = rules["2-1"].set;
    assert.ok(typeof set["지구과학"] === "number" && set["지구과학"] === set["화학"], year);
    assert.match(care["2-1"], /「화학」이 두 번 적혀 있고 「지구과학」이 없어요/);
  }
  assert.ok(offerOf("경기창조고").open("지구과학").includes("2-1"));
  // 어느 과목의 오타인지 알 수 없으면 고치지 않고 알린다
  const told = [[c("덕계고"), "2026", "3-2", "생명과학 실험"], [c("백암고"), "2026", "3-2", "금융과 경제생활"], [c("성포고"), "2027", "3-1", "일본 문화"], [c("태성고"), "2026", "3-1", "국제 관계의 이해"], [c("호원고"), "2026", "2-1", "세계사"], ["9010464", "2026", "3-2", "기후변화와 환경생태"]];
  for (const [code, year, t, n] of told) assert.ok(at(code, year).care[t].includes(`원본의 한 묶음에 「${n}」`), `${code} ${n}`);
  // 경남의 "음악↔미술"처럼 두 학기에 번갈아 듣는 과목은 오타가 아니다
  const all = Object.values(plans).flatMap((y) => Object.values(y)).flatMap((p) => Object.values(p.w || {})).filter((x) => /원본(에는 이|의 한) 묶음에 「[^」]+」[이가] 두 번/.test(x));
  assert.equal(all.length, told.length + 2);
});

test("졸업 학점 점검: 학교가 정한 과목과 고른 과목의 학점을 교과별로 더해 필수 이수 학점과 견준다", () => {
  const offer = offerOf("향남고"), table = plans[offer.code]["2026"], rules = E.usePlan(m, plans[offer.code], "2026", {}), see = (picks = {}, o = offer, t = table, r = rules) => E.credits(m, { ...empty(), ...picks }, r, o, t);
  // 향남고 2026년 입학생 원본(PDF)의 지정 과목을 손으로 더한 값: 국어 8+4+4+4+4, 수학 8+4+4+4+4, 영어 8+4+4+4+4, 사회 6+6, 과학 6+2, 체육 2×6, 예술 3+3(음악, 미술), 기타 3+3(정보, 한문)
  const base = see(); assert.deepEqual(base.rows.map((r) => r.got), [24, 24, 24, 12, 8, 12, 6, 6]);
  assert.deepEqual([base.total, base.open, base.core, base.cap, base.gym, base.sure], [116, { seats: 20, low: 60, high: 60, dim: 0 }, 72, 82, 6, true]); // 다 채우면 176학점이라 국영수는 81 + 2의 절반
  assert.deepEqual(base.rows.map((r) => r.need), [8, 8, 8, 14, 10, 10, 10, 16]); assert.equal(base.rows.reduce((a, r) => a + r.need, 0), 84);
  assert.deepEqual(base.rows.map((r) => r.state), ["done", "done", "done", "open", "open", "done", "open", "open"]);
  // 고른 과목의 학점이 제 교과에 더해진다
  const some = see({ "2-1": ["물리학", "사회와 문화"], "2-2": ["기하"] }); assert.deepEqual(some.rows.slice(0, 5).map((r) => r.got), [24, 27, 24, 15, 11]); assert.deepEqual([some.total, some.core, some.open.seats], [125, 75, 17]);
  // 국영수 상한: 50학점이나 전체의 절반이 아니라 81학점(넘은 학점의 절반 더). 넘는 경우는 아래 상원고로 본다
  const heavy = see({ "2-2": ["기하"], "3-1": ["미적분Ⅱ"], "3-2": ["매체 의사소통"] }); assert.deepEqual([heavy.core, heavy.cap, heavy.core <= heavy.cap], [81, 82, true]);
  // 자리를 모두 채웠는데 예술이 모자라면 고른 과목을 바꿔야 한다
  const fill = (avoid) => Object.fromEntries(E.TERMS.filter((t) => rules[t]?.n.length).map((t) => [t, rules[t].n.flatMap((n, g) => E.members(rules[t], g).sort((a, b) => avoid(a) - avoid(b)).slice(0, n))])), art = see(fill((n) => m.area(n) === 6));
  assert.deepEqual([art.open.seats, art.total, art.rows[6].got < 10, art.rows[6].state], [0, 176, true, "swap"]);
  // 모르는 것은 어림하지 않는다: 학점이 없는 학기, 꺼 둔 학기, 그룹에 없는 과목, 1학년을 모를 때
  const { "3-2": _, ...c } = table.c, dim = see({}, offer, { ...table, c }); assert.ok(!dim.sure && dim.unknown.includes("문학과 영상") && dim.open.dim === 5 && dim.rows[3].state === "open" && dim.gymState === "check");
  const { "3-1": __, ...less } = rules; assert.deepEqual(see({}, offer, table, less).blank, ["3-1"]); assert.deepEqual(see({ "2-1": ["고급 물리학"] }).stray, ["고급 물리학"]);
  const { 0: ___, ...later } = table.c, none = see({}, offer, { ...table, c: later }); assert.deepEqual([none.one, none.sure, none.rows[0].got], [false, false, 16]); assert.equal(E.credits(m, empty(), rules, offer, { ...table, c: undefined }), null);
  // 자율고는 예술 5학점, 기술·가정 등 12학점
  assert.deepEqual(see({}, { ...offer, kind: "자율고" }).rows.slice(6).map((r) => [r.need, r.state]), [[5, "done"], [12, "open"]]);
  // 챗봇에 묻는 글
  const text = E.askText(m, { offer, dept: dept("기계공학과"), plan: { ...empty(), "2-1": ["물리학"] }, rules, credit: see({ "2-1": ["물리학"] }) });
  assert.ok(text.includes("국어 24(8), 수학 24(8), 영어 24(8), 사회 12(14), 과학 11(10)") && text.includes("국어·수학·영어 합계 72(82 이하), 체육 6학기(6학기)") && !/undefined|null|NaN/.test(text), text);
});

test("졸업 학점 점검: 확실하지 않은 과목은 세지 않고, 그 때문에 기준을 채운 것으로 보지 않는다", () => {
  const at = (q, year) => { const offer = offerOf(q), table = plans[offer.code][year], rules = E.usePlan(m, plans[offer.code], year, {}); return { offer, table, rules, see: (picks = {}, r = rules) => E.credits(m, { ...empty(), ...picks }, r, offer, table) }; };
  // 상원고 2027: 2학년 1학기에 일본어·중국어·스페인어 중 하나. 둘을 담아도 교과 합계가 늘지 않아야 국영수 상한(81)이 풀리지 않는다
  const sang = at("상원고", "2027"), core = (n) => m.area(n) < 3, all = empty(); let left = 82 - sang.see().core;
  for (const t of E.TERMS) sang.rules[t]?.n.forEach((n, g) => { const pool = E.members(sang.rules[t], g), pick = [...pool].sort((a, b) => (left > 0 ? core(b) - core(a) : core(a) - core(b))).slice(0, n); if (g !== sang.rules["2-1"].set["일본어"] || t !== "2-1") { all[t].push(...pick); left -= pick.filter(core).length * 3; } });
  const one = sang.see({ ...all, "2-1": [...all["2-1"], "일본어"] }), two = sang.see({ ...all, "2-1": [...all["2-1"], "일본어", "중국어"] });
  assert.ok(one.core > 81 && one.total === 174 && one.open.seats === 0, JSON.stringify([one.core, one.total])); assert.deepEqual([one.coreState, one.cap, one.over], ["over", 81, one.core - 81]);
  assert.deepEqual([two.coreState, two.cap, two.over, two.end], ["over", 81, one.over, [174, 174]]); assert.deepEqual(two.crowd, [{ t: "2-1", names: ["일본어", "중국어"], max: 1 }]);
  // 넘친 그룹에 국영수 과목이 있으면, 정리하기 전에는 넘지 않는다고 말하지 않는다. 필수 학점도 넘친 과목으로는 채우지 않는다
  const hn = at("향남고", "2026"), many = hn.see({ "2-2": ["기하"], "3-1": ["미적분Ⅱ", "주제 탐구 독서"], "3-2": ["매체 의사소통"] }); assert.deepEqual([many.core, many.cap, many.coreState, many.totalState], [78, 82, "done", "hold"]);
  assert.equal(hn.see({ "2-2": ["기하"], "3-1": ["미적분Ⅱ", "주제 탐구 독서"], "3-2": ["매체 의사소통", "미디어 영어"] }).coreState, "done"); // 75 + 3 + 3 = 81
  const rest = Object.fromEntries(["2-1", "2-2", "3-1", "3-2"].map((t) => [t, hn.rules[t].n.flatMap((n, i) => [...E.members(hn.rules[t], i)].sort((a, b) => (m.area(a) === 7) - (m.area(b) === 7)).slice(0, n))])), lang = hn.see({ ...rest, "2-1": [...rest["2-1"].filter((n) => n !== "일본어"), "중국어", "일본어"].filter((n, i, l) => l.indexOf(n) === i) });
  assert.deepEqual([lang.rows[7].got, lang.rows[7].state, lang.end[0]], [15, "hold", 176]); // 하나만 남기면 18학점이 되지만, 정리하기 전에는 채웠다고 하지 않는다
  // 개성고 2026: 1학년 1학기에 체육1을 다 같이 듣고 운동과 건강도 고르면 같은 학기다
  const gs = at("개성고", "2026"), { "3-2": _, ...off } = gs.rules; assert.deepEqual([gs.see().gym, gs.see({ "1-1": ["운동과 건강"] }).gym, gs.see({ "1-1": ["운동과 건강"] }, off).gym, gs.see({ "1-1": ["운동과 건강"] }, off).gymState], [6, 6, 5, "check"]);
  // 향남고 2026: 물리학을 담은 뒤 그룹에서 빼면 세지 않는다
  const cut = structuredClone(hn.rules), phy = { "2-1": ["물리학"] }; delete cut["2-1"].set["물리학"]; const was = hn.see(phy), now = hn.see(phy, cut);
  assert.deepEqual([was.rows[4].got, was.end[0], was.cap], [11, 176, 82]); assert.deepEqual([now.rows[4].got, now.end[0], now.cap, now.stray], [8, 176, 82, ["물리학"]]);
  // 가좌고 2026: 1학년에 고르던 음악을 모두 듣는 과목으로 옮기고 묶음을 지워도 학점이 남는다
  const gj = at("가좌고", "2026"), g = gj.rules["1-1"].set["음악"], moved = structuredClone(gj.rules); assert.equal(typeof g, "number"); moved["1-1"] = { n: gj.rules["1-1"].n.filter((x, i) => i !== g), set: Object.fromEntries(Object.entries(gj.rules["1-1"].set).filter(([, v]) => v !== g).map(([n, v]) => [n, v > g ? v - 1 : v]).concat([["음악", "fix"]])) };
  const before = gj.see({ "1-1": ["음악"] }), after = gj.see({}, moved); assert.deepEqual([after.rows[6].got, after.end], [before.rows[6].got, before.end]); assert.equal(before.rows[6].got - gj.see().rows[6].got, 3);
  // 1학년에 다 같이 배우는 과목을 지우면 빠지고, "1학년에 배웠어요"로 더한 과목은 학점을 모른다
  const less = structuredClone(hn.rules); delete less["1"].set["정보"]; assert.equal(hn.see({}, less).rows[7].got, 3); less["1"].set["대수"] = "fix"; assert.ok(hn.see({}, less).unknown.includes("대수"));
  // 창의적 체험활동은 교과 학점이 아니다 (안산강서고 1학년의 "창체 진로")
  const as = at("안산강서고", "2026").see(); assert.equal(as.other, 0);
  // 챗봇에 묻는 글에도 세지 않은 것을 적는다
  const text = E.creditText(sang.see({ "2-1": ["일본어", "중국어", "고급 물리학"] })).join("\n"); assert.ok(text.includes("정한 수보다 많이 담아 세지 않은 그룹: 2학년 1학기 일본어, 중국어 (이 가운데 1과목만 들을 수 있음)") && text.includes("그룹에 없어서 세지 않은 과목: 고급 물리학"), text);
});

test("그룹 공유 링크에 입학 연도를 담아, 그룹이 같고 학점이 다른 해도 구별한다", () => {
  for (const q of ["남양고", "오창고", "전남고", "지평고"]) {
    const code = offerOf(q).code, rules = E.usePlan(m, plans[code], "2027", {}), got = E.decodeShare(m, E.encodeShare(code, rules, "2027")); assert.equal(got.year, "2027"); assert.deepEqual(got.rules, rules);
    assert.deepEqual(E.planNow(m, plans[code], got.rules, got.year).year, "2027"); assert.equal(E.planNow(m, plans[code], got.rules).years.length, 2, "연도를 모르면 두 해를 모두 돌려준다");
    const old = E.decodeShare(m, E.encodeShare(code, rules)); assert.ok(old && !("year" in old)); assert.deepEqual(old.rules, rules); // 연도가 없는 예전 링크
  }
  assert.equal("year" in E.decodeShare(m, E.encodeShare("7530879", { "2-1": one("물리학", "화학") }, "아무 말")), false);
});

test("졸업 학점 점검: 전국 편제표의 학점이 과목과 맞물리고, 3년 합계가 174학점 안팎이다", () => {
  const school = new Map(m.schools.map((x) => [x[3], x])); let sure = 0, exact = 0; assert.equal(ref.areas.length, ref.extras.length);
  for (const [code, years] of Object.entries(plans)) for (const [year, p] of Object.entries(years)) {
    for (const [t, [base, ...odd]] of Object.entries(p.c || {})) if (t !== "0") { const all = new Set(p.t[t].flatMap((g, k) => (k ? g.slice(1) : g))); assert.ok([base, ...odd.map((x) => x[0])].every((c) => c >= 0 && c <= 12) && odd.every((x) => x.slice(1).every((i) => all.has(i))), `${code} ${year} ${t}`); }
    const rules = E.usePlan(m, years, year, {}); if (!["2-1", "2-2", "3-1", "3-2"].some((t) => rules[t])) continue;
    const o = E.schoolOffer(m, school.get(code)), r = E.credits(m, empty(), rules, o, p); if (!r?.sure) continue;
    sure++; exact += r.total + r.open.low === 174; assert.ok(r.total + r.open.low >= 145 && r.total + r.open.high <= 195, `${school.get(code)[0]} ${year} ${r.total + r.open.low}`);
    for (const x of r.rows) assert.ok(x.got <= x.limit + 0.01 && (x.state !== "swap"), `${school.get(code)[0]} ${year} ${x.name}`); // 아무것도 고르지 않았으면 고른 과목 탓이 아니다
  }
  assert.ok(sure > 1800 && exact / sure > 0.8, `${sure} ${exact}`);
});

test("비워 둔 학기에는 원본을 보고 확인한 까닭이 있고, 표에 적힌 대로의 초안을 함께 둔다", () => {
  const at = (q, year) => E.planRules(m, plans[offerOf(q).code][year]), sum = "표에 적힌 대로 더하면";
  // 배곧고 원본(PDF): 스포츠 문화(1), 택4 21과목(3학점), 택1(2), 택1(2) → 17학점. 고르는 수가 적게 적혔다
  const low = at("배곧고", "2026"); assert.deepEqual(low.lack, ["3-2"]); assert.ok(low.why["3-2"].startsWith(`${sum} 지정 1 + 택4(12) + 택1(2) + 택1(2) = 17학점뿐`)); assert.deepEqual(low.drafts["3-2"].n, [4, 1, 1]);
  // 태전고: 세 과목 가운데 "택4". 그 묶음의 수만 비워 둔다
  const over = at("태전고", "2027"); assert.match(over.why["3-2"], /3과목뿐인데 택4라고/); assert.deepEqual(over.drafts["3-2"].n, [null, 3, 1, 1, 1]); assert.ok(E.checkRule(over.drafts["3-2"])[0] && !E.checkRule(over.drafts["3-2"])[1]);
  // 호평고: "데이터 과학, 일본어 회화, 중국어 회화"에 고르는 수가 없다 / 경동고: "택 3~4" 하나뿐이라 몇 과목인지 정할 수 없다
  assert.match(at("호평고", "2027").why["2-2"], /「데이터 과학, 일본어 회화, 중국어 회화」에서 몇 과목을/); assert.match(at("경동고", "2026").why["3-2"], /「9~12 \(택 3~4\)」처럼 하나로/);
  // 중원고: "택 3~4"와 "택 0~1"은 합하면 언제나 4과목이라 한 묶음으로 넣고, 나누는 방법을 알려 준다
  const pair = at("중원고", "2026"); assert.deepEqual(pair.rules["2-1"].n, [4, 1]); assert.match(pair.care["2-1"], /3~4과목.*0~1과목을 골라 모두 4과목/);
  // 가온고: 26학점씩이라 3년 합계가 174학점에 못 미친다. 적힌 대로 채우고 알려 준다
  const care = at("가온고", "2026"); assert.ok(!care.lack.length && /170학점이라.*174학점보다 4학점 모자라요/.test(care.care["3-1"]));
  // 서석고: 학교알리미 문서에 규정만 있다 / 포천일고: 원본에 QR 코드만 있다 / 제주고: 학과마다 표가 달라 한 표로 넣지 않는다
  assert.ok(at("서석고", "2026").whole.includes("편제표가 들어 있지 않아요") && at("포천일고", "2027").whole.includes("QR 코드") && /학과\(.*\)마다 편제표가 따로/.test(at("제주고", "2026").whole));
  // 함덕고: 음악과와 일반과 표가 따로 있으면 일반과 표를 쓴다
  assert.ok(!Object.keys(at("함덕고", "2026").rules["2-1"].set).some((n) => /전공 실기/.test(n)));
  // 마포고: 3학점과 4학점 과목이 섞인 묶음은 학점 범위를 함께 알려 준다
  assert.match(at("마포고", "2026").care["2-1"], /14~16학점/);
  // 양동고(2027): 스캔한 그림을 눈으로 보고 옮겼다
  assert.deepEqual([at("양동고", "2027").rules["3-2"].n, at("양동고", "2027").lack], [[1, 1, 1, 1, 1, 1], []]);
  // 불러온 뒤에도 까닭이 따라오고, 비워 둔 학기는 그룹으로 넣지 않는다
  const years = plans[offerOf("배곧고").code], rules = E.usePlan(m, years, "2026", {}), now = E.planNow(m, years, rules, "2026");
  assert.ok(!rules["3-2"] && now.why["3-2"] === low.why["3-2"] && now.drafts["3-2"]);
});

test("편제표가 있는 학교는 모두 원본으로 가는 길이 있다", () => {
  const AREAS = ["서울특별시", "부산광역시", "대구광역시", "인천광역시", "대전광역시", "울산광역시", "세종특별자치시", "경기도", "강원특별자치도", "충청북도", "충청남도", "전북특별자치도", "전남광주통합특별시", "경상북도", "경상남도", "제주특별자치도"];
  assert.deepEqual(m.schools.filter((s) => !AREAS.includes(s[1].split(" ")[0])).map((s) => s[0]), []); // "충북 음성군"처럼 줄여 적은 소재지가 없다
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8"), at = [...app.matchAll(/\{ at: "([^"]+)"/g)].map((x) => x[1]), school = new Map(m.schools.map((s) => [s[3], s]));
  assert.ok(at.length >= 9);
  for (const [code, years] of Object.entries(plans)) for (const p of Object.values(years)) if (!/^[0-9a-f]{8}-/.test(p.f)) assert.ok(at.some((x) => school.get(code)[1].startsWith(x)), school.get(code)[0]);
});

test("다른 과의 표를 쓰지 않고, 올해 시간표와 정말 다른 편제표만 알린다", () => {
  const at = (q, year) => E.planRules(m, plans[offerOf(q).code][year]), far = /절반 넘게 달라요/;
  // 청평고: 학교알리미 문서에는 전기·전자과와 건축 디자인과 표도 있다
  assert.ok("대수" in at("청평고", "2026").rules["2-1"].set && !Object.keys(at("청평고", "2026").rules["3-1"].set).some((n) => /내선 공사|전자 회로/.test(n)));
  // 충북고: 원본의 "역학과 에너지*"처럼 표시가 붙은 이름 때문에 다르다고 하지 않는다. 검단고 2학년 2학기는 정말 다르다
  assert.ok(!far.test(Object.values(at("충북고", "2026").care).join()) && far.test(at("검단고", "2026").care["2-2"]));
  // 서야고: 2026년 입학생부터 모두 IB 과정 / 분당중앙고: 2027년에 과학고로 바뀐다
  assert.match(at("서야고", "2026").care[""], /^IB\(국제 바칼로레아\) 과정 편성표/); assert.match(at("분당중앙고", "2027").care["2-1"], /과학고.*로 바뀌는/);
  const count = Object.values(plans).flatMap((y) => Object.values(y)).filter((p) => Object.values(p.w || {}).some((x) => far.test(x))).length; assert.ok(count > 5 && count < 30, String(count));
});

test("한 학기에 묶음이 아홉 개이거나 한 과목이 두 묶음에 적힌 편제표도 담는다", () => {
  const at = (q, year) => E.planRules(m, plans[offerOf(q).code][year]);
  const nine = at("용인한국외국어대학교부설고", "2026"); assert.deepEqual(nine.lack, []); assert.deepEqual(nine.rules["3-1"].n, Array(9).fill(1)); assert.match(E.groupName(m, nine.rules["3-1"], 8), /^I그룹/);
  // 인천남고: 여섯 과목 택1과, 그 여섯에 보건을 더한 일곱 과목 택1 → 어떻게 골라도 일곱 과목 택2와 같다
  const same = at("인천남고", "2026"); assert.deepEqual([same.rules["3-2"].n, E.members(same.rules["3-2"], 0).length], [[2, 3], 7]); assert.match(same.care["3-2"], /두 묶음\(택1, 택1\).*한 묶음\(택2\)/);
  // 무안고: 큰 묶음(택6)에도 들어 있는 두 과목이 작은 묶음(택1)의 전부라, 작은 묶음에 남기고 알려 준다
  const twice = at("무안고", "2026"); assert.deepEqual([twice.rules["3-2"].n, E.members(twice.rules["3-2"], 1).sort()], [[6, 1], ["미술 감상과 비평", "음악 감상과 비평"]]); assert.match(twice.care["3-2"], /뒤 묶음에만/);
  // 처인고: 똑같은 줄이 두 번 적혀 있어 한 번만 센다 / 고림고: 지정 과목과 고르는 과목이 똑같이 적혀 있어 비워 둔다
  assert.deepEqual(at("처인고", "2026").rules["2-1"].n, [1, 1, 3]); assert.match(at("고림고", "2027").why["3-2"], /똑같은 4과목/);
});

test("서울·대구·광주·부산·경남 편제표를 원본과 같은 그룹으로 읽는다", () => {
  const at = (q, year) => E.planRules(m, plans[offerOf(q).code][year]), sizes = (r) => (r?.n || []).map((n, g) => `${E.members(r, g).length}중${n}`).sort(), all = (p) => Object.values(p.rules).flatMap((r) => Object.keys(r.set));
  // 신림고 원본(PDF): 2학년 1학기 15(택5), 3학년 1학기 18(택6)이 두 쪽에 걸쳐 있음. 공유캠퍼스에서 듣는 미래 사회학 등은 뺀다
  const sillim = at("신림고", "2026"), s = sillim.rules;
  assert.deepEqual(["2-1", "2-2", "3-1", "3-2"].map((t) => sizes(s[t])), [["12중5"], ["12중5"], ["15중6"], ["14중6"]]);
  assert.ok(E.members(s["3-1"], 0).includes("언어생활 탐구") && E.members(s["3-1"], 0).includes("일본 문화") && !("미래 사회학" in s["2-1"].set));
  assert.ok(E.learned(s).includes("정보") && E.learned(s).includes("논술")); // 1학년에 정보와 논술을 번갈아 배운다
  assert.match(sillim.note, /국,영,수 교과목에서 최대 5과목/);
  // 대구: 둘째 쪽 첫 줄의 과목(대구남산고), 조금 다른 색으로 칠한 과목(경명여고), 회색으로 칠한 그룹(계성고)
  assert.deepEqual(sizes(at("대구남산고", "2027").rules["3-2"]), ["2중1", "6중3"]);
  assert.ok(["심화 영어", "심화 영어 독해와 작문"].every((n) => typeof E.groupOf(at("경명여고", "2027").rules["3-2"], n) === "number"));
  assert.ok(E.members(at("계성고", "2027").rules["2-1"], 0).length > 15);
  // 부산: 고르는 수가 없는 표. 학점 합계와 과목 수로 구한 답이 참고사항의 "4학점 4과목, 3학점 2과목"과 같다
  const gaya = at("가야고", "2026").rules["2-1"];
  assert.deepEqual([E.groupOf(gaya, "문학"), E.groupOf(gaya, "물리학")].map((g) => gaya.n[g]), [4, 2]);
  // 희망하는 학생만 더 듣는 1학점 과목은 넣지 않는다 (금정고 참고사항 9)
  assert.ok(!all(at("금정고", "2026")).some((n) => /글로벌 이슈와 토론|R&E/.test(n)));
  // 경남: "택" 대신 선택군마다 3을 적어 고르는 수를 나타낸다. 줄이 끊겨 떨어진 「창의 공학 설계」도 선택군C에 넣는다 (마산가포고)
  assert.deepEqual(sizes(at("물금고", "2026").rules["3-2"]), ["16중8", "2중1", "2중1"]);
  const gapo = at("마산가포고", "2026").rules["2-1"];
  assert.deepEqual(E.members(gapo, E.groupOf(gapo, "창의 공학 설계")).sort(), ["일본어", "중국어", "창의 공학 설계", "한문 고전 읽기"].sort());
  // 광주는 2027년 입학생 것까지 있다
  assert.ok(["2026", "2027"].every((y) => at("조선대부고", y).rules["3-1"]));
  // 편제표가 들어 있는 학교 수
  const count = (x) => Object.keys(plans).filter((c) => m.schools.find((s) => s[3] === c)[1].startsWith(x)).length;
  for (const [x, n] of Object.entries({ 서울: 200, 부산: 90, 대구: 65, 전남광주: 48, 경상남도: 100 })) assert.ok(count(x) >= n, `${x} ${count(x)}`);
});

test("앞 과목과 뒤 과목을 같은 학기에 담지 않게, 앞 과목을 더 앞 학기로 옮긴다", () => {
  // 충렬고: 미적분Ⅰ은 2학년 1·2학기, 미적분Ⅱ는 2학기에만 연다
  const offer = offerOf("충렬고"), rules = E.usePlan(m, plans[offer.code], "2026", {}), plan = E.autoFill(m, E.recommend(m, { offer, dept: dept("기계공학과"), rules }), offer, empty(), rules);
  const where = (n) => E.TERMS.find((t) => plan[t].includes(n) || E.fixedIn(rules, t).includes(n));
  assert.ok(!where("미적분Ⅱ") || E.TERMS.indexOf(where("미적분Ⅰ")) < E.TERMS.indexOf(where("미적분Ⅱ")), `${where("미적분Ⅰ")} ${where("미적분Ⅱ")}`);
});

test("뒤 과목이 앞 과목보다 앞 학기에만 열리면, 앞 과목을 더 앞 학기로 옮겨 함께 담는다", () => {
  // 전주고: 미적분Ⅰ은 2학년 1학기와 3학년 2학기에, 미적분Ⅱ는 2학년 2학기에만 연다. 미적분Ⅰ을 3학년에 두면 미적분Ⅱ를 들을 수 없다
  const offer = offerOf("전주고"), t = target("서울대:의과대학"), at = (plan, n) => E.TERMS.find((x) => plan[x].includes(n));
  for (const year of ["2026", "2027"]) {
    const rules = E.usePlan(m, plans[offer.code], year, {}), recs = (d, targets = []) => E.recommend(m, { offer, dept: dept(d), targets, rules });
    for (const d of ["의예과", "기계공학과", "컴퓨터공학과"]) { const plan = E.autoFill(m, recs(d), offer, empty(), rules); assert.deepEqual([at(plan, "대수"), at(plan, "미적분Ⅰ"), at(plan, "미적분Ⅱ")], ["2-1", "2-1", "2-2"], `${year} ${d}`); }
    const plan = E.autoFill(m, recs("의예과", [t]), offer, empty(), rules);
    assert.ok(E.evaluate(m, t, offer, E.withFixed(plan, rules, offer), rules).every((r) => ["done", "later"].includes(r.state)));
    assert.ok(E.TERMS.every((x) => E.usage(plan, rules, x).every(([a, b]) => a <= b)));
    // 대수와 같은 학기가 된 까닭을 알려 준다. 고른 자리에 붙는 경고는 아니다
    assert.deepEqual(E.warnings(m, plan, offer, rules).map((w) => [w.name, w.brief, w.text]), [["미적분Ⅰ", undefined, "「미적분Ⅰ」과 보통 먼저 배우는 「대수」가 같은 학기예요. 「미적분Ⅱ」를 들으려면 이렇게 들어야 해요. 함께 들을 수 있는지 학교에 확인해 주세요."]]);
    // 직접 고른 미적분Ⅰ의 학기는 바꾸지 않는다
    const mine = E.autoFill(m, recs("의예과"), offer, { ...empty(), "3-2": ["미적분Ⅰ"] }, rules);
    assert.deepEqual([at(mine, "미적분Ⅰ"), at(mine, "미적분Ⅱ")], ["3-2", undefined]);
  }
  // 앞 학기에 자리가 하나뿐이면 옮기지 않고, 앞 과목은 원래 자리에 둔다
  const any = unknown("안산고"), rules = (n) => ({ "2-1": { n: [n], set: { 대수: 0, 미적분Ⅰ: 0, 세계사: 0 } }, "2-2": one("미적분Ⅱ", "음악"), "3-1": one("논술", "보건"), "3-2": one("미적분Ⅰ", "논술") });
  const fill = (n) => E.autoFill(m, E.recommend(m, { offer: any, dept: { name: "가상 학과", subjects: ["미적분Ⅱ"] }, rules: rules(n) }), any, empty(), rules(n));
  assert.deepEqual(fill(2), { ...empty(), "2-1": ["대수", "미적분Ⅰ"], "2-2": ["미적분Ⅱ"] });
  assert.deepEqual([at(fill(1), "대수"), at(fill(1), "미적분Ⅰ"), at(fill(1), "미적분Ⅱ")], ["2-1", "3-2", undefined]);
  // 뒤 학기로 나눠 들을 수 있거나, 학교가 두 과목을 같은 학기에 모두 듣게 하면 까닭을 붙이지 않는다
  const say = (r, plan) => E.warnings(m, { ...empty(), ...plan }, any, r).filter((w) => w.name === "미적분Ⅰ").map((w) => w.text), short = ["「미적분Ⅰ」과 보통 먼저 배우는 「대수」가 같은 학기예요."], picks = { "2-1": ["대수", "미적분Ⅰ"], "2-2": ["미적분Ⅱ"] };
  assert.ok(say(rules(2), picks)[0].includes("이렇게 들어야 해요"));
  assert.deepEqual(say({ ...rules(2), "2-2": { n: [1], set: { 미적분Ⅰ: 0, 미적분Ⅱ: 0 } }, "3-1": one("미적분Ⅱ", "보건") }, picks), short);
  assert.deepEqual(say({ ...rules(2), "2-1": fixed("대수", "미적분Ⅰ") }, { "2-2": ["미적분Ⅱ"] }), short);
});

test("서울대에서 지원 유형에 따라 권장과목이 다른 곳은 조건마다 유형을 적는다", () => {
  const split = T.filter((t) => t.univ === "서울대" && t.reqs.some((r) => r.level));
  assert.deepEqual(split.map((t) => t.name).sort(), ["서울대 간호대학", "서울대 생활과학대학 식품영양학과", "서울대 생활과학대학 의류학과"]);
  for (const t of split) {
    assert.ok(t.note.includes("지원 유형에 따라"), t.name);
    for (const r of t.reqs) assert.equal(r.level, r.label.startsWith("제2외국어") ? "유형 1" : "유형 2", `${t.name} ${r.label}`);
  }
  // 챗봇에 묻는 글에도 어느 유형의 조건인지 적는다. 유형이 하나인 곳에는 적지 않는다
  const offer = offerOf("대구여고"), text = (id) => E.askText(m, { offer, dept: dept("간호학과"), targets: [target(id)], plan: empty(), rules: {} });
  assert.ok(text("서울대:간호대학").includes("- 서울대 간호대학: 제2외국어/한문 1과목 이상 (유형 1로 지원할 때)") && text("서울대:간호대학").includes("- 서울대 간호대학: 과학 진로 선택 3과목 이상 (유형 2로 지원할 때)"));
  assert.ok(!text("서울대:의과대학").includes("유형"));
  // 어느 모집단위를 골라도 글을 만들 수 있다 (안내서 부록에서 온 대학은 조건에 등급이 없다)
  for (const t of T) assert.ok(!/undefined|null|NaN/.test(text(t.id)), t.name);
});

test("화면 문구와 자료에 해가 바뀌면 틀리는 말(올해, 내년)이 없다", () => {
  for (const n of ["plans.json", "reference.json", "schools.json"]) assert.ok(!/올해|내년|작년|지난해/.test(JSON.stringify(load(n))), n);
  for (const f of ["../js/app.js", "../js/engine.js", "../index.html"]) {
    const shown = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).map((x) => x.replace(/(^|\s)\/\/ .*$/, ""));
    assert.deepEqual(shown.filter((x) => /올해|내년|작년|지난해/.test(x)), [], f);
  }
});

test("표기를 고친 과목은 예전 이름으로 만든 링크에서도 찾는다", () => {
  const old = Object.entries(ref.renamed);
  assert.ok(old.length > 10 && old.every(([a, b]) => !m.byName.has(a) && m.byName.has(b) && m.codes.get(E.subjectCode(a)) === b));
  const [a, b] = old[0], code = offerOf("화명고").code, text = E.encodeState({ school: code, targets: [], plan: { ...empty(), "3-1": [b] } });
  assert.deepEqual(E.decodeState(text.replace(encodeURIComponent(b).replaceAll("%20", "+"), encodeURIComponent(a).replaceAll("%20", "+")), m).plan["3-1"], [b]);
  // 과목 이름을 그대로 적던 옛 주소의 그룹(g, r)과 꺼 둔 학기(h), 예전 이름으로 만든 공유 링크도 같다
  const was = "기후변화와 환경 생태", now = "기후변화와 환경생태", group = `1|0${encodeURIComponent(was)}|0${encodeURIComponent("융합과학 탐구")}`;
  assert.equal(ref.renamed[was], now);
  for (const k of ["g3-1", "r3-1", "g3"]) assert.deepEqual(E.decodeState(`s=${code}&${k}=${group}`, m).rules["3-1"].set, { [now]: 0, "융합과학 탐구": 0 }, k);
  assert.deepEqual(E.decodeState(`s=${code}&h2-1=${group}`, m).parked["2-1"].rule.set, { [now]: 0, "융합과학 탐구": 0 });
  const shared = E.decodeShare(m, E.encodeShare(code, { "3-1": { n: [1], set: { [was]: 0, "융합과학 탐구": 0 } } }));
  assert.deepEqual([shared.rules["3-1"].set[now], shared.lost], [0, undefined]);
});

test("올해 1학년의 모든 반이 배우는 과목은 2·3학년에 다시 추천하지 않는다", () => {
  const cs = dept("컴퓨터공학과"), rec = (offer, rules = {}) => E.recommend(m, { offer, dept: cs, rules }).map((r) => r.name);
  const list = m.schools.map((s) => E.schoolOffer(m, s)).filter((o) => o.first.has("정보"));
  assert.ok(list.length > 200, `1학년에 정보를 배우는 학교 ${list.length}`);
  assert.deepEqual(list.filter((o) => rec(o).includes("정보")).map((o) => o.name), []);
  // 배운 과목으로 보므로 대학 조건을 채우고, 챗봇에게 묻는 글에도 들어간다
  const offer = list.find((o) => o.terms("정보").includes("2-1")) || list[0], want = { reqs: [{ label: "정보", items: ["정보"], min: 1 }] };
  assert.equal(E.evaluate(m, want, offer, E.withFixed(empty(), {}, offer), {})[0].state, "done");
  assert.match(E.askText(m, { offer, dept: cs, plan: empty() }), /1학년에 배우는 과목: [^\n]*정보/);
  // 학생이 학기 그룹에 넣은 과목은 그 학기에 배우는 것으로 본다. 저장하는 내용에는 들어가지 않는다
  const rules = { "2-1": { n: [1], set: { 정보: 0, 물리학: 0 } } };
  assert.ok(rec(offer, rules).includes("정보") && !E.learned(rules, offer).includes("정보") && !E.learned(rules).length);
  // 모든 학교: 공통 과목은 섞이지 않는다
  for (const s of m.schools) for (const i of s[8] || []) assert.ok(ref.subjects[i] && ref.subjects[i].type !== "공통", s[0]);
});

test("고를 과목이 많은 조건도 우리 학교가 여는 과목으로 필요한 수만큼 추천한다", () => {
  // 가곡고는 서울시립대의 사회 일반·진로 선택 13과목 가운데 네 과목을 연다
  const offer = offerOf("가곡고"), t = target("서울시립대:행정학과"), r = E.requirementsOf(m, t).find((x) => x.items.length > 12);
  const strong = E.recommend(m, { offer, dept: dept("행정학과"), targets: [t] }).filter((x) => r.items.includes(x.name) && x.score >= 6).map((x) => x.name);
  assert.ok(strong.length === r.min && strong.every(offer.has), strong.join());
});

test("대학을 고른 순서가 달라도 추천이 같다", () => {
  const offer = offerOf("향남고"), list = (d, targets) => E.recommend(m, { offer, dept: d, targets }).map((r) => `${r.name} ${r.score}`);
  for (const d of ref.departments) {
    const near = T.filter((t) => t.depts?.includes(d.name)).slice(0, 8);
    for (const a of near) for (const b of near) if (a.id < b.id) assert.deepEqual(list(d, [a, b]), list(d, [b, a]), `${d.name} ${a.name} ${b.name}`);
  }
});

test("추천대로 담기: 직접 고른 과목의 학기를 바꾸지 않는다", () => {
  const offer = unknown("안산고"), recs = (rules) => E.recommend(m, { offer, dept: { name: "가상 학과", subjects: ["역학과 에너지"] }, rules });
  const rules = { "2-1": one("물리학", "화학"), "2-2": { n: [1, 1], set: { 물리학: 0, 지구과학: 0, "역학과 에너지": 1, 생명과학: 1 } } }, mine = { ...empty(), "2-2": ["물리학"] };
  // 직접 고르지 않았으면 물리학을 앞 학기에 담지만, 2학기에 직접 고른 물리학은 그대로 둔다. 같은 학기에 담으면 경고가 생기므로 역학과 에너지는 담지 않는다
  assert.deepEqual(E.autoFill(m, recs(rules), offer, empty(), rules), { ...empty(), "2-1": ["물리학"], "2-2": ["역학과 에너지"] });
  assert.deepEqual(E.autoFill(m, recs(rules), offer, mine, rules), mine);
  const later = { ...rules, "3-1": one("역학과 에너지", "음악") };
  assert.deepEqual(E.autoFill(m, recs(later), offer, mine, later), { ...mine, "3-1": ["역학과 에너지"] });
});

test("그룹을 넣은 학기에 담았어도 어느 그룹에도 없는 과목은 대학 조건을 채운 것으로 세지 않는다", () => {
  // 시간표에는 있지만 우리 학년 편제표에는 없는 과목. 담을 수는 있지만 열리는지는 학교에 물어봐야 한다
  const offer = unknown("화명고"), rules = { "2-1": { n: [2], set: { 물리학: 0, 화학: 0, 생명과학: 0 } }, "2-2": one("역학과 에너지", "음악"), "3-1": one("전자기와 양자", "음악"), "3-2": one("논술", "보건") };
  const see = (items, picks, more = {}, min = items.length) => { const [r] = E.evaluate(m, { reqs: [{ label: "", items, min }] }, offer, E.withFixed({ ...empty(), ...picks }, { ...rules, ...more }, offer), { ...rules, ...more }); return [r.state, r.got, r.stray]; };
  assert.deepEqual(see(["지구과학"], {}), ["check", [], []]);
  assert.deepEqual(see(["지구과학"], { "2-1": ["지구과학"] }), ["check", [], ["지구과학"]]);
  assert.deepEqual(see(["지구과학", "물리학"], { "2-1": ["지구과학", "물리학"] }, {}, 1), ["done", ["물리학"], ["지구과학"]]); // 그룹에 있는 과목으로 채웠으면 채운 것이다
  assert.deepEqual(see(["미적분Ⅱ"], { "3-1": ["미적분Ⅱ"] }), ["check", [], ["미적분Ⅱ"]]);
  // 그룹에 넣거나, 그룹이 없는 학기에 담거나, 1학년에 배웠으면 센다
  assert.deepEqual(see(["지구과학"], { "2-1": ["지구과학"] }, { "2-1": { n: [2], set: { 물리학: 0, 화학: 0, 지구과학: 0 } } }), ["done", ["지구과학"], []]);
  assert.deepEqual(see(["지구과학"], { "2-1": ["지구과학"] }, { "2-1": undefined }), ["done", ["지구과학"], []]);
  assert.deepEqual(see(["지구과학"], { "2-1": ["지구과학"] }, { 1: fixed("지구과학") }), ["done", ["지구과학"], []]);
  // 챗봇에 묻는 글에도 못 채운 것으로 남는다
  const text = E.askText(m, { offer, dept: dept("지질학과"), targets: [target("서울대:사범대학 지구과학교육과")], plan: { ...empty(), "2-1": ["지구과학"] }, rules });
  assert.ok(text.includes("- 그룹에 없는데 담은 과목: 지구과학") && text.includes("- 서울대 사범대학 지구과학교육과: 지구과학 (일반 선택, 우선 이수)"), text);
});

test("추천대로 담기: 꼭 먼저 배워야 하는 과목과 같은 학기에는, 순서대로 들을 길이 없는 학교에서만 담고 까닭을 알린다", () => {
  const offer = unknown("안산고"), run = (rules, subjects = ["세포와 물질대사"], own = {}) => { const recs = E.recommend(m, { offer, dept: { name: "가상 학과", subjects }, rules }), plan = E.autoFill(m, recs, offer, { ...empty(), ...own }, rules); return [plan, E.candidates(m, recs, offer, plan, rules), E.warnings(m, plan, offer, rules).map((w) => [w.brief, w.text])]; };
  const rest = { "3-1": one("논술", "보건"), "3-2": one("음악", "보건") }, both = { n: [1, 1], set: { 생명과학: 0, 세계사: 0, "세포와 물질대사": 1, 정치: 1 } };
  // 두 과목을 2학년 2학기에만 여는 학교: 함께 담고 까닭을 적는다. 고른 자리에 붙는 경고는 아니다
  const [plan, , said] = run({ "2-1": one("물리학", "음악"), "2-2": both, ...rest });
  assert.deepEqual(plan["2-2"], ["생명과학", "세포와 물질대사"]);
  assert.deepEqual(said, [[undefined, "「세포와 물질대사」와 먼저 배워야 하는 「생명과학」이 같은 학기예요. 우리 학교에는 「생명과학」을 먼저 배우고 「세포와 물질대사」를 들을 수 있는 학기가 없어요. 함께 들을 수 있는지 학교에 확인해 주세요."]]);
  // 3학년에도 세포와 물질대사를 열지만 그 자리를 이미 골랐으면: 같은 학기에 담지도 후보로 권하지도 않는다
  const later = { "2-1": one("물리학", "음악"), "2-2": both, "3-1": one("세포와 물질대사", "보건"), "3-2": one("음악", "논술") }, [full, spare, none] = run(later, ["세포와 물질대사"], { "3-1": ["보건"] });
  assert.deepEqual([full["2-2"], full["3-1"], spare["2-2"][1], none], [["생명과학"], ["보건"], { list: [], wait: false }, []]);
  assert.deepEqual(run(later)[0], { ...empty(), "2-2": ["생명과학"], "3-1": ["세포와 물질대사"] }); // 자리가 있으면 순서대로
  // 뒤 학기 그룹을 아직 모르면 까닭을 지어내지 않는다
  assert.deepEqual(run({ "2-2": both })[2].map((x) => x[1]), ["「세포와 물질대사」와 먼저 배워야 하는 「생명과학」이 같은 학기예요."]);
  // 전국 편제표: 추천으로 담은 과목이 꼭 먼저 배워야 하는 과목과 같은 학기면, 순서대로 들을 길이 없는 학교다. 뒤집힌 순서는 없다
  const school = new Map(m.schools.map((x) => [x[3], x])), at = (p, n) => ["1", ...E.TERMS].findIndex((t) => p[t].includes(n)); let same = 0;
  for (const [code, years] of Object.entries(plans)) for (const year of Object.keys(years)) for (const d of ["의예과", "화학과"]) {
    const o = E.schoolOffer(m, school.get(code)), rules = E.usePlan(m, years, year, {}), p = E.autoFill(m, E.recommend(m, { offer: o, dept: dept(d), rules }), o, empty(), rules), whole = E.withFixed(p, rules, o), open = (n) => E.termsOf(o, rules, n).map((t) => E.TERMS.indexOf(t));
    for (const t of E.TERMS) for (const n of p[t]) for (const q of m.needs(n, o)) { const gap = at(whole, n) - at(whole, q); if (at(whole, q) < 0 || gap > 0) continue; same++; assert.ok(gap === 0 && !open(q).some((a) => open(n).some((b) => b > a)), `${school.get(code)[0]} ${year} ${d} ${q} → ${n}`); }
  }
  assert.ok(same > 30, String(same));
});

test("추천대로 담기: 꺼 둔 학기에 고른 것을 보고 앞 과목을 배웠는지 안다", () => {
  const offer = unknown("안산고"), rules = { "3-1": one("역학과 에너지", "생명과학") }, recs = E.recommend(m, { offer, dept: { name: "가상 학과", subjects: ["역학과 에너지"] }, rules });
  const fill = (picked) => { const past = { plan: { "2-1": picked }, rules: { "2-1": one("물리학", "화학") } }, plan = E.autoFill(m, recs, offer, empty(), rules, past); return [plan["3-1"], E.candidates(m, recs, offer, plan, rules, past)["3-1"][0].list]; };
  assert.deepEqual(fill(["화학"]), [[], ["생명과학"]]); // 물리학을 고르지 않아 들을 수 없는 과목은 담지도 권하지도 않는다
  assert.deepEqual(fill(["물리학"]), [["역학과 에너지"], []]);
});

test("추천대로 담기: 앞 과목이 한 자리를 다투는 동점 과목은 임의로 고르지 않는다", () => {
  const offer = unknown("안산고"), fill = (subjects, rules) => { const recs = E.recommend(m, { offer, dept: { name: "가상 학과", subjects }, rules }); return E.autoFill(m, recs, offer, empty(), rules); };
  const third = { n: [1, 1, 1], set: { "역학과 에너지": 0, 생명과학: 0, "물질과 에너지": 1, 지구과학: 1, 기하: 2, 음악: 2 } }, subjects = ["역학과 에너지", "물질과 에너지", "기하"];
  assert.deepEqual(fill(subjects, { "2-1": one("물리학", "화학"), "3-1": third }), { ...empty(), "3-1": ["기하"] }); // 다투지 않는 과목은 담는다
  assert.deepEqual(fill(subjects, { "2-1": { ...one("물리학", "화학", "음악"), n: [2] }, "3-1": third }), { ...empty(), "2-1": ["물리학", "화학"], "3-1": subjects }); // 자리가 둘이면 모두 담는다
  // 실제 편제표에서 동점인 과목의 순서를 뒤집어도 담기는 과목이 같다 (학기는 다를 수 있음)
  const even = (a, b) => a.score === b.score && a.votes === b.votes && a.weight === b.weight, turn = (recs) => { const out = []; for (let i = 0, k; i < recs.length; i = k) { for (k = i + 1; k < recs.length && even(recs[i], recs[k]);) k++; out.push(...recs.slice(i, k).reverse()); } return out; };
  const school = new Map(m.schools.map((x) => [x[3], x])), set = (p) => [...E.planned(p)].sort().join(); let count = 0; const odd = [];
  Object.entries(plans).filter((_, i) => i % 23 === 0).forEach(([code, years]) => {
    const offer = E.schoolOffer(m, school.get(code)), rules = E.usePlan(m, years, Object.keys(years).at(-1), {});
    for (const d of ref.departments.filter((_, i) => i % 9 === 0)) { const recs = E.recommend(m, { offer, dept: d, rules }), put = (list) => set(E.autoFill(m, list, offer, empty(), rules)); count++; if (put(recs) !== put(turn(recs))) odd.push(`${school.get(code)[0]} ${d.name}`); }
  });
  assert.ok(count > 800 && odd.length * 200 < count, `${odd.length}/${count} ${odd}`);
});

test("학과 이름을 치면 그 학과가 속한 단과대학도 나온다", () => {
  const find = (q) => E.findTargets(T, q, ref.departments).map((x) => x.t.name + (x.why ? ` (${x.why})` : "")), snu = (q) => find(q).filter((n) => n.startsWith("서울대 "));
  for (const q of ["국어국문학과", "서울대 국어국문학과", "국문과", "서울대국어국문학과"]) assert.equal(snu(q)[0], "서울대 인문대학 (국어국문학과 포함)", q);
  assert.deepEqual([snu("국사학과"), snu("수학과"), snu("서울대 컴퓨터공학과"), snu("심리학과")], [["서울대 인문대학 (역사학부 포함)"], ["서울대 자연과학대학 (그 밖의 모집단위) (수리과학부 포함)"], ["서울대 공과대학 (그 밖의 모집단위) (컴퓨터공학부 포함)"], ["서울대 사회과학대학 (심리학과 포함)"]]);
  // 이름이 학부나 대학이어도 학과 이름으로 찾는다
  assert.deepEqual(snu("서울대기계공학과"), ["서울대 공과대학 기계공학부"]);
  assert.deepEqual([snu("기계공학과"), snu("서울대 간호학과"), find("화학과")[0], find("의과대학")[0], find("학부대")], [["서울대 공과대학 기계공학부"], ["서울대 간호대학 (간호학과 관련)"], "서울대 자연과학대학 화학부", "서울대 의과대학", ["서울대 학부대학"]]);
  // 시행계획에 있는 모집단위는 모두 이름으로 찾을 수 있다 (자료: data/snu_majors.csv)
  const rows = readFileSync(new URL("../data/snu_majors.csv", import.meta.url), "utf8").trim().split("\n").slice(1).map((l) => l.split(","));
  assert.equal(rows.length, 92);
  for (const [college, major] of rows) for (const q of [major, `서울대 ${major}`]) assert.ok(snu(q).some((n) => n.startsWith(`서울대 ${college}`)), `${college} ${major}: ${snu(q)}`);
  // 계열이나 대학 전체로 낸 곳은 대학 이름을 함께 쳤고 맞는 모집단위가 없을 때만 나온다
  assert.deepEqual([find("연세대 국어국문학과"), find("KAIST 기계공학과"), find("건국대 경영학과"), find("서울대 법학과")], [["연세대 인문·사회계열 전체 (계열이나 단과대학으로 묶어 낸 곳)"], ["KAIST 전체 모집단위 (모집단위를 나누지 않고 낸 곳)"], ["건국대 경영대학 (경영학과 관련)"], []]);
  assert.ok(!find("국어국문학과").some((n) => /전체|KAIST/.test(n)));
  assert.equal(find("").length, T.length);
});

test("희망 학과가 속한 단과대학을 그 학과의 모집단위로 본다", () => {
  const at = (id, d) => E.serves(target(id), d), move = (from, d) => E.moveTargets(T, [from], dept(d)).ids;
  assert.ok(at("서울대:인문대학", "국어국문학과") && at("서울대:인문대학", "사학과") && !at("서울대:인문대학", "심리학과"));
  assert.equal(E.partOf(target("서울대:인문대학"), "국어국문학과"), "국어국문학과 포함");
  // 앱은 인류학과를 인문 계열로 보지만 서울대에서는 사회과학대학이다
  assert.ok(E.fits(target("서울대:사회과학대학"), dept("인류학과")));
  assert.deepEqual([move("서울대:경영대학", "인류학과"), move("서울대:경영대학", "아동학과"), move("서울대:경영대학", "국어국문학과")], [["서울대:사회과학대학"], ["서울대:생활과학대학 소비자아동학부"], ["서울대:인문대학"]]);
});
