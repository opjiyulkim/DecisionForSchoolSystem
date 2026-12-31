import * as E from "./engine.js";
import * as C from "./career.js";
import { outlook } from "./outlook.js";

const BOT = "https://app.baze.co/public/chatbots/silly-stonebraker-0up1bqvu";
const KEY = "subject-guide";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (group) => `var(--g${E.GROUPS.indexOf(group)})`;

let model, targets, st = E.decodeState(""), offer = null, dept = null, chosen = [], tab = null;
let lastSchool = ""; // 학교 칸을 비웠다가 같은 학교를 다시 고르면 담은 과목을 그대로 두기 위해 기억
let mine = ""; // 주소로 다른 계획을 열었을 때 남겨 둔, 이 기기에 저장된 계획
let lastDept = ""; // 학과 칸을 비웠다가 새로 골라도 바꾼 것으로 알아보기 위해 기억
let notice = null; // 학과를 바꾸면서 정리한 내용
let ready = false; // 자료를 다 불러와 화면을 한 번 그렸는지
let incoming = null; // 공유 링크로 받은 그룹
let draft = null; // 선택 규칙 창에서 고치는 중인 값
let plans = {}; // 교육청에 올라온 학교 편제표. 화면을 먼저 그린 뒤에 불러옵니다
let loaded = Promise.resolve(); // 편제표 자료를 다 불러왔거나 불러오지 못한 때
let demo = ""; // "예시로 둘러보기"로 연 학교. 학교를 직접 고르면 지웁니다
let now = null; // 지금 그룹이 그 편제표와 같으면 어느 입학 연도의 것인지 (E.planNow)
let careers = null; // 학과별 과목 묶음과 과목의 무게. 자료를 불러올 때 한 번만 만듭니다
let way = ""; // "다른 진로도 알아보기"에서 고른 탭: dept(희망 학과 기준), mine(내 선택 과목 기준). 비어 있으면 희망 학과가 있을 때 dept
const also = { fixed: false, auto: false }; // 내 선택 과목 기준에 함께 셀 것: 학교가 정한 과목, 추천으로 담은 과목
const emptyPlan = () => Object.fromEntries(E.TERMS.map((t) => [t, []]));
const active = () => E.TERMS.filter((t) => !st.off.includes(t));
const opened = new Set();

function restore(text) {
  st = E.decodeState(text, model);
  const inPlan = E.planned(st.plan), broken = st.broken || [];
  st.auto = st.auto.filter((n) => inPlan.has(n));
  const school = model.schools.find((s) => s[3] === st.school);
  if (!school) st.school = lastSchool = "";
  if (!model.ref.departments.some((d) => d.name === st.dept)) st.dept = "";
  st.targets = st.targets.filter((id) => targets.some((t) => t.id === id)).slice(0, 3);
  if (school) for (const [t, r] of Object.entries(st.rules)) if (r.old) {
    const o = E.schoolOffer(model, school);
    for (const n of [...(t === "2-1" ? o.s1 : t === "2-2" ? o.s2 : []), ...st.plan[t]]) r.set[n] ??= 0;
    delete r.old;
    const sound = E.soundRule(model, r);
    if (sound) st.rules[t] = sound; else { delete st.rules[t]; broken.push(t); }
  }
  notice = st.third || st.lost || broken.length ? { third: st.third, lost: st.lost, broken } : null;
  for (const k of ["third", "lost", "broken"]) delete st[k];
  lastDept = st.dept;
  // 자료를 불러오는 동안 먼저 입력한 글자는 지우지 않습니다 (한글 조합이 끊기지 않게 값도 다시 쓰지 않음)
  const put = (id, value) => { if (ready || !$(id).value) $(id).value = value; };
  put("#q-school", school ? school[0] : "");
  put("#q-dept", st.dept);
  sync(false);
}

// 학교를 다시 골라도 그룹을 또 만들지 않도록 학교별로 저장합니다.
const RULES = `${KEY}-rules`;
function savedRules() {
  try { return JSON.parse(localStorage.getItem(RULES)) || {}; } catch { return {}; }
}
function keepRules() {
  try { localStorage.setItem(RULES, JSON.stringify({ ...savedRules(), [st.school]: E.encodeState({ rules: st.rules, off: st.off, parked: st.parked, year: st.year }) })); } catch { /* 저장소를 못 쓰는 환경 */ }
}

// 친구가 준 계획 주소를 열고 과목을 누르면 저장된 내 계획을 덮어쓰므로, 먼저 따로 남겨 둡니다
const MINE = `${KEY}-mine`;
const tidy = (text) => E.encodeState(E.decodeState(text, model));
function openAddress(text) {
  try {
    const own = localStorage.getItem(KEY) || "", { school, plan, rules } = E.decodeState(own, model);
    if (!mine && school && (E.planned(plan).size || Object.keys(rules).length) && tidy(own) !== tidy(text)) localStorage.setItem(MINE, mine = own);
  } catch { /* 저장소를 못 쓰는 환경 */ }
  restore(text);
}
function forgetMine() {
  mine = "";
  try { localStorage.removeItem(MINE); } catch { /* 저장소를 못 쓰는 환경 */ }
}
function mineNote() {
  const own = mine && E.decodeState(mine, model), school = own && model.schools.find((s) => s[3] === own.school);
  return !school || tidy(mine) === tidy(E.encodeState(st)) ? "" : `<p class="note" role="status">주소에 담긴 다른 계획을 보고 있어요. 이 기기에 저장해 둔 ${esc(school[0])} 계획은 남겨 뒀어요. <button type="button" class="link" data-mine="back">저장해 둔 계획으로 돌아가기</button> <button type="button" class="link" data-mine="drop">지금 계획만 쓰기</button></p>`;
}

function sync(save = true) {
  const school = model.schools.find((s) => s[3] === st.school);
  if (school) lastSchool = st.school;
  offer = school ? E.schoolOffer(model, school, st.off) : null;
  dept = model.ref.departments.find((d) => d.name === st.dept) || null;
  chosen = st.targets.map((id) => targets.find((t) => t.id === id));
  if (save) {
    // 학교 칸을 비워 둔 동안에도 담은 과목은 보던 학교의 계획으로 저장합니다. 학교 없이 저장하면, 새로고침한 뒤 같은 학교를 골라도 남의 것으로 보고 지우게 됩니다
    const kept = !school && (E.planned(st.plan).size || Object.values(st.parked).some((k) => k.plan?.length)), text = E.encodeState(kept ? { ...st, school: lastSchool } : st);
    history.replaceState(null, "", text ? "#" + text : location.pathname);
    try { localStorage.setItem(KEY, text); } catch { /* 저장소를 못 쓰는 환경 */ }
  }
  showOrder([]); // 다음 편집을 하면 지난 알림을 치웁니다. 자료가 늦게 와서 다시 그릴 때(arrive)는 되돌리기가 남아 있어야 합니다
  render();
}

// 학과를 바꾸면 이전 학과 추천으로 담은 과목은 빼고, 견주어 볼 대학도 새 학과에 맞춥니다. 직접 담은 과목은 남깁니다.
/** 희망 학과를 name으로 바꾸면 견주어 볼 대학이 어떻게 되는지. 셈만 하고 바꾸지 않습니다 */
const moveUniv = (name) => (name && lastDept && name !== lastDept ? E.moveTargets(targets, st.targets, model.ref.departments.find((d) => d.name === name)) : null);

function setDept(name) {
  if (st.dept !== name) {
    st.plan = E.dropAuto(st.plan, st.auto);
    st.auto = [];
    dropParked(); // 꺼 둔 학기에 남은 추천도 이전 학과의 것입니다
    const moved = moveUniv(name);
    if (moved) {
      st.targets = moved.ids;
      notice = { ...moved, mine: [...E.planned(st.plan)] };
    }
    if (name) lastDept = name;
  }
  st.dept = name;
  tab = null;
  sync();
}

// ---------- 검색 입력 ----------
function combo(id, { search, pick, clear, chosen }) {
  const box = $(id), input = $("input", box), listId = `${input.id}-list`;
  const ul = document.createElement("ul");
  Object.assign(ul, { className: "list", id: listId, hidden: true });
  ul.setAttribute("role", "listbox");
  box.append(ul);
  for (const [k, v] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": listId })) input.setAttribute(k, v);
  let items = [], at = -1;
  const close = () => { ul.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); at = -1; };
  const mark = () => [...ul.querySelectorAll("[role=option]")].forEach((li, i) => {
    li.setAttribute("aria-selected", i === at);
    if (i === at) { li.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", li.id); }
  });
  const open = (q) => {
    const found = search(q);
    items = found.filter((x) => !x.head && !x.none);
    let i = 0;
    ul.innerHTML = found.map((x) => x.head ? `<li class="head" role="presentation">${esc(x.head)}</li>`
      : x.none ? `<li class="none" role="presentation">${esc(x.none)}</li>`
      : `<li role="option" id="${listId}-${i}" data-i="${i++}">${esc(x.text)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</li>`).join("");
    ul.hidden = !found.length;
    ul.scrollTop = 0;
    input.setAttribute("aria-expanded", String(!ul.hidden));
    at = q && items.length ? 0 : -1;
    mark();
  };
  const choose = (i) => { const x = items[i]; if (x) { close(); pick(x, input); } };
  input.addEventListener("input", () => { if (!input.value.trim()) clear?.(); open(input.value); });
  input.addEventListener("focus", () => { input.select(); open(""); });
  input.addEventListener("click", () => { if (ul.hidden) open(""); });
  input.addEventListener("blur", () => {
    close();
    if (input.value.trim() && chosen?.()) input.value = chosen(); // 치기만 하고 고르지 않았으면, 화면에 나온 것과 같은 이름으로 되돌립니다
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (ul.hidden) return open(input.value);
      const n = items.length || 1;
      at = e.key === "ArrowDown" ? (at + 1) % n : (at > 0 ? at : n) - 1; // 고른 것이 없을 때 위로 가면 맨 아래
      mark();
    } else if (e.key === "Enter") { e.preventDefault(); if (!ul.hidden) choose(at); } else if (e.key === "Escape") close();
  });
  ul.addEventListener("pointerdown", (e) => e.preventDefault());
  ul.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) choose(+li.dataset.i); });
}

const { matches } = E;

function combos() {
  $("#setup").addEventListener("submit", (e) => e.preventDefault());
  combo("#c-school", {
    search: (q) => {
      if (!q.trim()) return [{ none: "학교 이름을 입력하세요. 같은 이름이 있으면 지역도 함께 적어 주세요." }];
      const r = E.searchSchools(model, q, 30);
      return r.length ? r.map((s) => ({ text: s[0], sub: `${s[1]} · ${s[2]}`, s })) : [{ none: "찾는 학교가 없어요. 줄이지 않은 이름으로 다시 찾아보세요." }];
    },
    pick: (x, input) => {
      input.value = x.s[0];
      if (!st.school && x.s[3] === lastSchool) st.school = lastSchool;
      if (st.school !== x.s[3]) {
        const { rules, off, parked, third, year, lost, broken } = E.decodeState(savedRules()[x.s[3]] || "", model);
        Object.assign(st, { school: x.s[3], plan: emptyPlan(), auto: [], rules, off, parked, year });
        delete st.example;
        demo = "";
        notice = third || lost || broken ? { third, lost, broken } : null;
        opened.clear();
      }
      sync();
    },
    clear: () => { st.school = ""; sync(); },
    chosen: () => offer?.name,
  });
  combo("#c-dept", {
    search: (text) => {
      const out = [], q = E.spell(text, (x) => model.ref.departments.some((d) => matches(d.name, x)));
      for (const a of ["인문", "사회", "자연", "공학", "의약", "교육", "예체능"]) {
        const d = model.ref.departments.filter((x) => x.area === a && (matches(x.name, q) || (q.trim() && a === q.trim())));
        if (d.length) out.push({ head: `${a} 계열` }, ...d.map((x) => ({ text: x.name, d: x })));
      }
      return out.length ? out : [{ none: "꼭 맞는 학과가 없어요. 비슷한 학과로 찾아보세요. (예: AI학과 → 컴퓨터)" }];
    },
    pick: (x, input) => { input.value = x.d.name; setDept(x.d.name); },
    clear: () => setDept(""),
    chosen: () => st.dept,
  });
  combo("#c-target", {
    search: (q) => {
      if (st.targets.length >= 3) return [{ none: "3곳까지 견줄 수 있어요. 고른 대학을 하나 빼고 추가하세요." }];
      const rest = E.findTargets(targets, q, model.ref.departments).filter(({ t }) => !st.targets.includes(t.id));
      const near = rest.filter(({ t }) => st.dept && E.serves(t, st.dept)), other = rest.filter((x) => !near.includes(x));
      const li = ({ t, why }) => ({ text: t.name, sub: why || E.partOf(t, st.dept), t });
      const snu = other.filter(({ t }) => t.kind === "snu"), un = other.filter(({ t }) => t.kind !== "snu");
      const out = [];
      if (near.length) out.push({ head: `${st.dept} 권장과목을 낸 대학` }, ...near.map(li));
      if (snu.length) out.push({ head: "서울대 모집단위" }, ...snu.map(li));
      if (un.length) out.push({ head: "다른 대학의 대표 모집단위" }, ...un.map(li));
      return out.length ? out : [{ none: "이 대학·학과의 권장과목 자료가 없어요. 대학 입학처에서 확인해 주세요." }];
    },
    pick: (x, input) => { input.value = ""; st.targets.push(x.t.id); notice = null; sync(); },
  });
}

// ---------- 화면 ----------
function render() {
  $("#picked").innerHTML = chosen.map((t) => `<div class="uni"><i aria-hidden="true">✓</i><p><strong>${esc(t.univ)}</strong><span>${esc(t.name.slice(t.univ.length + 1))}</span></p><button type="button" data-untarget="${esc(t.id)}" aria-label="${esc(t.name)} 빼기">✕</button></div>`).join("");
  const root = $("#result");
  [["#c-school", offer], ["#c-dept", dept], ["#c-target", chosen.length]].forEach(([id, on]) => $(id).closest(".field").classList.toggle("done", !!on));
  if (!offer) {
    root.innerHTML = `${mineNote()}<div class="start"><div><h2>학교를 고르면 과목 노선이 이어져요</h2><p>전국 고등학교 ${model.schools.length.toLocaleString()}곳의 ${model.year}학년도 2학년 시간표에서 우리 학교에 열리는 과목을 찾아, 희망 학과까지 가는 순서를 보여 드려요.</p><button type="button" class="btn main" data-example>예시로 둘러보기</button></div><div class="demo" inert>${mapSvg("과학", { has: (n) => !model.byName.get(n)?.adv }, new Set(["물리학", "역학과 에너지", "화학"]), new Set(), undefined, ...(innerWidth > 860 ? [] : [122, 112]))}</div></div>${careerSection()}`;
    return;
  }
  const focus = document.activeElement?.dataset?.f;
  settle();
  const recs = E.recommend(model, { offer, dept, targets: chosen, rules: st.rules });
  root.innerHTML = mineNote() + board(recs) + creditSection() + compare() + mapSection(recs) + careerSection();
  if (focus) root.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

/** 지금 그룹이 어느 편제표의 것인지(now)와 1학년에 배우는 과목(offer.first)을 정합니다.
 *  불러온 편제표에 1학년이 있으면 그것을 쓰고, 불러오기 전이면 나이스 시간표나 올해 입학생의 편제표를 봅니다. */
function settle() {
  now = st.example ? null : E.planNow(model, plans[st.school], st.rules, st.year);
  const year = plans[st.school]?.[model.year]?.t["1"];
  if (now?.rules["1"]) offer.first = new Set(); else if (!offer.first.size && year) offer.first = new Set(year[0].map((i) => model.all[i].name));
}

const typeTag = (s) => (s.type === "공통" ? "공통" : `${s.type} 선택`);

// 목록에는 짧게, 자세한 이유는 설명 창에서 보여 줍니다.
function brief(reasons) {
  const univ = [...new Set(reasons.filter((r) => r.includes(" 권장: ")).map((r) => r.split(" ")[0]))];
  if (univ.length) return `${univ.join("·")} 권장`;
  return reasons.some((r) => r.endsWith("관련 과목")) ? "학과 관련" : reasons.some((r) => r.endsWith("앞 단계")) ? "먼저 배울 과목" : "";
}

let trouble = new Map(); // 앞 과목보다 먼저 고른 과목. "학기|과목" → 경고
/** 꺼 둔 학기에 골라 둔 것. 앞 과목을 배웠는지 볼 때는 이것도 씁니다. 학기를 껐다고 못 듣던 과목이 풀리지 않게 합니다 */
const shelved = () => {
  const away = st.off.filter((t) => st.parked[t]);
  return { plan: Object.fromEntries(away.map((t) => [t, st.parked[t].plan])), rules: Object.fromEntries(away.filter((t) => st.parked[t].rule).map((t) => [t, st.parked[t].rule])) };
};
const wall = (name, term) => { const past = shelved(); return E.barrier(model, offer, { ...st.plan, ...past.plan }, { ...st.rules, ...past.rules }, name, term); }; // 앞 학기에 고르지 않아 막힌 앞 과목
const WALL = "앞 과목을 안 골라서 들을 수 없는 과목";

// 줄을 누르면 담기고, 물음표를 누르면 설명이 나옵니다.
function row(name, term, reasons, rec, maybe) {
  const on = st.plan[term].includes(name), need = on ? "" : wall(name, term), bad = on && trouble.get(`${term}|${name}`), c = `style="--c:${color(model.byName.get(name).group)}"`;
  const help = `<button type="button" class="more" data-info="${esc(name)}" data-f="n|${term}|${esc(name)}" aria-label="${esc(name)} 설명">?</button>`;
  // 3학년은 앞 학기 선택에 따라 정해지므로 볼 수만 있게 하고, 2학년은 앞 학기를 바로 고칠 수 있어서 고르게 두고 알려 줍니다
  if (need && term[0] === "3") return `<li class="sub no" ${c}><span class="tick" aria-disabled="true"><i aria-hidden="true">✕</i><span class="name">${esc(name)}</span><span class="why">${esc(need)} 먼저</span></span>${help}</li>`;
  const why = need ? `${need} 먼저` : model.byName.get(name).adv ? "고급" : reasons?.length ? brief(reasons) : "";
  return `<li class="sub${on ? " on" : ""}" ${c}>
    <button type="button" class="tick" data-toggle="${esc(name)}" data-term="${term}" data-f="t|${term}|${esc(name)}" aria-pressed="${on}"><i aria-hidden="true">✓</i><span class="name">${esc(name)}${rec ? `<em>추천</em>` : maybe ? `<em class="maybe">후보</em>` : ""}</span>${why ? `<span class="why${need ? " need" : ""}">${esc(why)}</span>` : ""}</button>
    ${help}${bad ? `<p class="order${bad.soft ? " soft" : ""}">${esc(bad.brief)}${bad.ask ? ` <button type="button" class="link" data-learned="${esc(bad.ask)}">1학년에 배웠어요</button>` : ""}</p>` : ""}</li>`;
}

/** 방금 고르거나 뺀 과목 때문에 순서가 어긋나면, 스크롤하지 않아도 보이게 화면 아래에 띄웁니다. back: 되돌릴 때 쓸 직전 선택 */
let back = null;
function showOrder(list, before) {
  let box = $("#order");
  if (!box) { box = document.createElement("div"); box.id = "order"; box.setAttribute("role", "alert"); document.body.append(box); }
  back = list.length ? before : null;
  // 같은 과목을 건너뛰어 생긴 것끼리 묶어 한 문장으로 적습니다
  const skipped = [...new Set(list.filter((w) => w.ask).map((w) => w.ask))].map((p) => {
    const names = [...new Set(list.filter((w) => w.ask === p).map((w) => w.name))], few = names.slice(0, 3);
    return `${few.map((n) => `「${n}」`).join(", ")}${names.length > 3 ? ` 외 ${names.length - 3}과목은` : E.josa(few.at(-1), "은/는").slice(-1)} ${E.josa(p, "을/를")} 먼저 배워야 하는 과목이에요.`;
  });
  const lines = [...skipped, ...list.filter((w) => !w.ask).map((w) => w.text)];
  box.innerHTML = list.length ? `<div><b>과목 순서가 맞지 않아요</b>${lines.slice(0, 3).map((x) => `<p>${esc(x)}</p>`).join("")}</div>
    <div class="acts"><button type="button" class="btn small" data-back>되돌리기</button><button type="button" class="x" data-hush aria-label="알림 닫기">✕</button></div>` : "";
}

/** 고급 물리학, 화학 실험처럼 일부 학교만 여는 과목. "더보기"로 접어 둡니다 */
const advanced = (skip) => model.ref.subjects.filter((s) => s.adv && !skip(s.name)).map((s) => s.name);
const GRADE3 = "3학년 시간표는 아직 없어서, 실제로 열리는지는 학교 편제표로 확인해야 해요.";
const say = (terms) => terms.map((t) => E.TERM_LABEL[t]).join(", ");
/** ["2-1", "2-2"] → "2학년", ["2-1", "3-2"] → "2학년 1학기, 3학년 2학기" */
const termsText = (terms) => [...new Set(terms.map((t) => t[0]))].map((y) => { const own = terms.filter((t) => t[0] === y); return own.length > 1 ? `${y}학년` : E.TERM_LABEL[own[0]]; }).join(", ");
const grouped = (n) => E.TERMS.some((t) => E.groupOf(st.rules[t], n) !== null);
const links = (names) => names.map((n) => `<button type="button" class="link" data-info="${esc(n)}">${esc(n)}</button>`).join(", ");
const planName = () => (now ? `${now.years.join("·")}년 입학생 편제표` : "");

// ---------- 학교 편제표 ----------
/** 편제표가 들어 있는 지역: 소재지의 첫머리, 부르는 이름, 편제표가 올라오는 곳, 편제표를 받은 교육청, 원본의 종류와 주소.
 *  대구와 경남은 파일로 바로 가는 주소가 없어 학교를 고르는 화면(home)으로 잇습니다. wide: 열 수 있는 과목을 모두 적은 표 */
const SOURCES = [
  { at: "서울", name: "서울", home: ["서울고교학점제지원센터", "https://seoulhsc.sen.go.kr/fus/MI000000000000000062/hscredit/highSchool.do"], from: "서울특별시교육청", kind: "PDF", url: (f) => { const [id, seq, alias] = f.split("-"); return `https://seoulhsc.sen.go.kr/fus/file/down0010f.do?attach_file_id=${id}&file_seq=${seq}&alias_name=${alias}&menuFlag=highUniv`; } },
  { at: "부산", name: "부산", home: ["부산고교학점제 지원센터", "https://home.pen.go.kr/hscredit/ad/hs/currList.do?mi=17418"], from: "부산광역시교육청", kind: "웹 표", wide: true, url: (f, year) => { const [school, part] = f.split("_"); return `https://home.pen.go.kr/hscredit/ad/hs/currList.do?mi=17418&fdChasu=1&fdWorkYear=${year}&fdSchoolCode=${school}&fdPartCode=${part}`; } },
  { at: "대구", name: "대구", home: ["대구 고교학점제지원센터", "https://www.dge.go.kr/hakjeom/ec/view/selectSchlList.do?mi=10510"], from: "대구광역시교육청", kind: "학교를 고르면 PDF", },
  { at: "인천", name: "인천", home: ["인천 교육과정편성표 작성시스템", "https://ice-curriculum.kr/hs/school/curriculum/list"], from: "인천광역시교육청", kind: "엑셀", url: (f) => `https://ice-curriculum.kr/hs/school/curriculum/excel/${f}` },
  { at: "전남광주", name: "광주", home: ["광주 교육과정 편성표 게시판", "https://cic.jge.go.kr/xboard/board.php?tbnum=60"], from: "전남광주통합특별시교육청", kind: "게시글", url: (f) => { const [board, post] = f.split("-"); return `https://cic.jge.go.kr/xboard/board.php?mode=view&number=${post}&tbnum=${board}`; } },
  { at: "경기", name: "경기", home: ["경기고교학점제 지원센터", "https://more.goe.go.kr/hagjeomje/subList/30300002494"], from: "경기도교육청", kind: "PDF", url: (f) => `https://more.goe.go.kr/hagjeomje/module/upload/file/fileDown.do?atchFileId=${f}&fileSn=0` },
  { at: "전북", name: "전북", home: ["전북 고교학점제 지원시스템", "https://www.jbecredit.kr/school/curriculum/list"], from: "전북특별자치도교육청", kind: "엑셀", url: (f) => `https://www.jbecredit.kr/school/curriculum/excel/${f}` },
  { at: "충청북도", name: "충북", home: ["충북 교육과정 편성표 게시판", "https://www.cbe.go.kr/cutis/ad/func/edcCrse/edcCrseMngList.do?edcCrseOperSe=5&mi=10115"], from: "충청북도교육청", kind: "학교를 고르면 엑셀" },
  { at: "경상남도", name: "경남", home: ["경남 고교학점제", "https://www.gne.go.kr/h-creditsystem/education/schul/BD_selectSchulBbsMap.do"], from: "경상남도교육청", kind: "학교를 고르면 PDF", },
];
/** 나머지 시도와 교육청에 편제표가 없는 학교는 학교알리미에 공시된 문서에서 가져왔습니다. 파일 번호가 학교알리미의 학교 번호(8자리-4자리-…)입니다 */
const DISCLOSED = { home: ["학교알리미", "https://www.schoolinfo.go.kr/Main.do"], kind: "학교알리미", url: (f) => `https://www.schoolinfo.go.kr/ei/ss/Pneiss_b01_s0.do?SHL_IDF_CD=${f}` };
const sourceOf = (file, year) => { const s = /^[0-9a-f]{8}-/.test(file) ? DISCLOSED : SOURCES.find((x) => offer.region.startsWith(x.at)) || { ...DISCLOSED, url: null }; return { ...s, gave: s.from ? `${s.from}에 낸` : "학교알리미에 공시한", url: s.url ? s.url(encodeURIComponent(file), year) : s.home[1] }; };
/** 원본으로 가는 단추. 파일로 바로 가면 "받기", 화면이 열리면 "보기", 학교를 골라야 하면 "찾기" */
const original = (year, before = "") => { const s = sourceOf(plans[st.school][year].f, year); return `<a class="link" href="${esc(s.url)}" target="_blank" rel="noopener">${before}원본 ${/^(PDF|엑셀)$/.test(s.kind) ? "받기" : /표|글/.test(s.kind) ? "보기" : "찾기"}(${s.kind})</a>`; };
/** 비워 둔 학기의 까닭과, 채웠지만 조심해서 볼 학기 */
const reasons = (p, lack, filled) => {
  const line = (t, text) => `<li><b>${E.TERM_LABEL[t]}</b> ${esc(text)}</li>`, list = (title, items) => (items.length ? `<h4 class="whyhead">${title}</h4><ul class="whys">${items.join("")}</ul>` : "");
  return (p.whole ? `<p class="must">${esc(p.whole)}</p>` : list("비워 둔 학기와 까닭", lack.map((t) => line(t, p.why[t] || "원본에서 이 학기를 찾지 못했어요."))))
    + list("채웠지만 확인할 점", [...filled.filter((t) => p.care[t]).map((t) => line(t, p.care[t])), ...(p.care[""] && filled.length ? [`<li>${esc(p.care[""])}</li>`] : [])]);
};

/** 편제표를 불러오기 전과 후에 똑같이 알려 줄 것 */
const planNotes = (p) => [
  p.swap.length && `${p.swap.map((x) => x.join("↔")).join(", ")}${E.josa(p.swap.at(-1).at(-1), "은/는").slice(-1)} 반마다 학기가 바뀔 수 있어서 한 학기에 하나씩 넣었어요.`,
  p.note && `학교가 표에 덧붙인 조건: ${p.note}`,
  !sourceOf(p.file).from && "원본은 학교알리미 공시정보의 「학교교육과정 편성·운영 및 평가에 관한 사항」에 붙은 파일이에요.",
  sourceOf(p.file).wide && "열 수 있는 과목을 모두 적은 표예요. 신청한 학생이 적은 과목은 열리지 않을 수 있어요.",
  p.many && "학과나 과정마다 편제표가 다른 학교예요. 여기에는 보통과(일반 과정) 표만 있으니, 다른 학과라면 원본을 보고 직접 넣어 주세요.",
].filter(Boolean);

/** 편제표 자료는 화면을 그린 뒤에 도착합니다. 위쪽에 안내가 끼어들어도 읽던 곳이 밀리지 않게 합니다. */
function arrive(schools) {
  plans = schools;
  if (!offer || st.example) return; // 달라질 것이 없으면 다시 그리지 않습니다
  const marks = () => [...document.querySelectorAll("#result h2, .term h3")].map((x) => x.getBoundingClientRect().top), was = marks();
  const at = $(".terms").getBoundingClientRect().top < 0 ? was.findLastIndex((y) => y < innerHeight / 2) : -1; // 안내가 놓일 자리가 이미 화면 위로 지나갔을 때만
  render();
  if (at > 0) scrollBy({ top: marks()[at] - was[at], behavior: "instant" });
  // 먼저 열어 둔 과목 설명 창에도 새로 안 것을 보여 줍니다. 1학년에 배우는 과목으로 밝혀지면 담기 단추가 없어져야 합니다
  const d = $("#detail"), name = d.open && $("[data-about]", d)?.dataset.about, top = d.scrollTop;
  if (name) { info(name); d.scrollTop = top; $("button", d).focus({ preventScroll: true }); }
}

function planCard() {
  const years = st.example ? null : plans[st.school];
  if (!years) return st.example || !Object.keys(plans).length || active().every((t) => st.rules[t]) ? "" : `<div class="official on"><div><h3>우리 학교 편제표는 앱에 없어요</h3><p>${/^(일반고|자율고)$/.test(offer.kind) ? "교육청 사이트와 학교알리미에서 이 학교의 3년 편제표를 찾지 못했어요." : `3년 편제표는 일반고와 자율고 것만 있어요. ${offer.kind}는 학과마다 표가 달라서 넣지 않았어요.`} 학교 편제표를 보고 선택 그룹을 직접 만들어 주세요.</p></div>
    <div class="acts"><a class="link" href="${DISCLOSED.home[1]}" target="_blank" rel="noopener">학교알리미에서 찾기</a></div></div>`;
  const button = (y, label, kind) => `<button type="button" class="btn ${kind}" data-plan="${y}" data-f="plan|${y}">${label}</button>`;
  const lack = [...new Set(Object.values(plans).flatMap(Object.keys))].filter((y) => !years[y]).sort(); // 다른 학교에는 있는데 이 학교에는 없는 입학 연도
  const full = Object.keys(years).filter((y) => E.TERMS.some((t) => t[0] !== "1" && years[y].t[t])), none = Object.keys(years).filter((y) => !full.includes(y)); // none: 원본은 있지만 채우지 못한 해
  if (!now && !full.length) return `<div class="official on"><div><h3>우리 학교 편제표는 채우지 못했어요</h3>${none.map((y) => { const p = E.planRules(model, years[y]); return `<p>${none.length > 1 ? `${y}년 입학생: ` : ""}${esc(p.whole || "표에 적힌 숫자가 맞지 않거나 고르는 수가 분명하지 않아요. 학기마다의 까닭을 볼 수 있어요.")}</p>`; }).join("")}<p>${none.every((y) => years[y].x?.[""]) ? "학교 편제표를 받으면 선택 그룹을 직접 만들어 넣을 수 있어요." : "원본을 보고 선택 그룹을 직접 만들어 주세요."}</p></div>
    <div class="acts">${none.map((y) => original(y, none.length > 1 ? `${y}년 ` : "")).join(" ")}${none.filter((y) => !years[y].x?.[""]).map((y) => button(y, none.length > 1 ? `${y}년 까닭 보기` : "까닭 보기", "quiet")).join("")}</div></div>`;
  if (!now) return `<div class="official"><div><h3>우리 학교 편제표로 선택 그룹 채우기</h3><p>학교가 ${sourceOf(years[full[0]].f).gave} 3년 편제표가 있어요. 입학 연도를 고르면 내용을 먼저 보여 드려요.${lack.length ? ` ${lack.join("·")}년 입학생 것은 아직 넣지 못했어요.` : ""}</p></div>
    <div class="acts">${full.map((y) => button(y, `${y}년 입학`, "main")).join("")}${none.map((y) => button(y, `${y}년 입학 (못 채운 까닭)`, "quiet")).join("")}</div></div>`;
  const left = now.left.filter((t) => active().includes(t)), changed = left.filter((t) => st.rules[t]);
  const notes = ["학교 계획이라 실제로 열리는 과목은 바뀔 수 있어요.", changed.length && `직접 고친 학기: ${say(changed)}.`, ...planNotes(now)].filter(Boolean);
  const open = now.lack.filter((t) => active().includes(t) && !st.rules[t]);
  const more = Object.keys(years).flatMap((y) => (!now.years.includes(y) ? [button(y, `${y}년 입학생 것 ${full.includes(y) ? "보기" : "못 채운 까닭"}`, "quiet")] : left.length ? [button(y, `${now.years.length > 1 ? `${y}년 것 ` : ""}다시 불러오기`, "quiet")] : []));
  return `<div class="official on"><div><h3>${planName()}를 쓰고 있어요</h3><p>${esc(notes.join(" "))}</p>${reasons(now, open, now.same.filter((t) => active().includes(t)))}</div>
    <div class="acts">${now.years.map((y) => original(y, now.years.length > 1 ? `${y}년 ` : "")).join(" ")}${more.join("")}</div></div>`;
}

function openPlan(year) {
  const p = E.planRules(model, plans[st.school][year]), d = $("#detail"), { gave } = sourceOf(p.file);
  // 직접 만든 그룹이 바뀌면 미리 알려 줍니다. 다른 해의 편제표에서 온 그룹은 바뀌는 것이 당연합니다
  const own = E.TERMS.filter((t) => st.rules[t] && p.rules[t] && !E.sameRule(st.rules[t], p.rules[t]) && !now?.same.includes(t));
  const known = [...new Set(["2-1", "2-2"].flatMap((t) => Object.keys(p.rules[t]?.set || {})))].filter((n) => !model.byName.get(n).extra), seen = known.filter(offer.has).length;
  const some = E.TERMS.some((t) => t[0] !== "1" && p.rules[t]);
  const notes = [...planNotes(p), some && !offer.missing.length && known.length && `편제표의 2학년 과목 ${known.length}개 가운데 ${seen}개가 ${model.year}학년도 2학년 시간표에도 있어요.`].filter(Boolean);
  d.className = "";
  // 내용이 길 때 아래 버튼으로 초점이 가면 제목이 밀려 올라가므로, 제목에 초점을 둡니다
  d.innerHTML = `<h3 id="d-title" tabindex="-1" autofocus>${year}년 입학생 편제표</h3><p class="lead">${esc(offer.name)}가 ${gave} 계획이에요. 실제로 열리는 과목은 바뀔 수 있으니 원본과 견주어 보세요. ${original(year)}</p>
    <dl>${summary(p.rules)}</dl>${reasons(p, p.lack, E.TERMS.filter((t) => p.rules[t]))}${notes.map((x) => `<p class="must">${esc(x)}</p>`).join("")}${own.length ? `<p class="warnline">불러오면 직접 만든 ${say(own)} 그룹이 편제표대로 바뀌어요.</p>` : ""}
    <div class="acts">${some ? `<button type="button" class="btn main" data-load="${year}">불러오기</button>` : ""}<button type="button" class="btn quiet" data-close>닫기</button></div>`;
  d.showModal();
}

/** 비워 둔 학기에 원본에 적힌 대로 옮겨 둔 그룹. 편제표를 불러왔거나, 채운 학기가 하나도 없는 해가 하나뿐일 때 */
function draftOf(t) {
  const years = st.example ? {} : plans[st.school] || {}, only = Object.keys(years);
  const p = now || (only.length === 1 ? { ...E.planRules(model, years[only[0]]), years: only } : null);
  return p?.lack.includes(t) && p.drafts[t] ? { ...p.drafts[t], from: { year: p.years[0], text: p.why[t] } } : null;
}

function loadPlan(year) {
  const years = plans[st.school], had = st.auto.length;
  for (const [t, k] of Object.entries(st.parked)) k.rule = E.usePlan(model, years, year, { [t]: k.rule }, st.year)[t]; // 꺼 둔 학기에도 다른 해의 그룹을 남기지 않습니다
  st.rules = E.usePlan(model, years, year, st.rules, st.year);
  st.year = year;
  for (const t of st.off) if (st.rules[t]) wake(t);
  notice = { got: true };
  applyRules(had);
}

function board(recs) {
  const why = new Map(recs.map((r) => [r.name, r.reasons]));
  const good = recs.filter((r) => r.score >= 3);
  const mine = E.planned(E.withFixed(st.plan, st.rules, offer));
  const away = shelved(), next = E.autoFill(model, recs, offer, st.plan, st.rules, away);
  const maybe = E.candidates(model, recs, offer, next, st.rules, away);
  const byGroup = (a, b) => E.GROUPS.indexOf(model.byName.get(a).group) - E.GROUPS.indexOf(model.byName.get(b).group) || model.rank(a) - model.rank(b);
  const warn = E.warnings(model, st.plan, offer, st.rules, away);
  // 앞 학기 그룹을 아직 넣지 않았는데 앱이 담은 과목은, 경고가 아니라 무엇을 가정했는지 적습니다. ask: 계획에 없는 앞 과목
  const assumed = (w) => w.unsure && st.auto.includes(w.name);
  trouble = new Map(warn.filter((w) => w.brief && (w.ask || !assumed(w))).map((w) => [`${w.term}|${w.name}`, assumed(w) ? { ...w, soft: true, ask: "", brief: `앞 학기에 ${E.josa(w.ask, "을/를")} 고른다고 보고 담았어요.` } : w]));
  const third = active().filter((t) => t[0] === "3"), full3 = third.length && third.every((t) => st.rules[t]); // 3학년 그룹까지 다 넣었는지
  const more = (key, title, names, open) => names.length ? `<details data-more="${key}"${opened.has(key) || open ? " open" : ""}><summary>${title} ${names.length}개</summary><ul class="subs">${names.map((n) => row(n, key.slice(1), why.get(n))).join("")}</ul></details>` : "";
  const cols = active().map((t) => {
    const picked = st.plan[t], rule = st.rules[t], fixed = E.fixedIn(st.rules, t), name = E.TERM_LABEL[t];
    const listed = t === "2-1" ? [...offer.s1] : t === "2-2" ? [...offer.s2] : [], g3 = t[0] === "3";
    const past = E.takenBefore(st.plan, st.rules, t, offer); // 앞 학기에 고르거나 1학년에 배운 과목은 다시 고르지 않으므로 목록에서 뺍니다
    const given = !!now?.same.includes(t); // 학교 편제표에서 가져와 그대로 둔 학기
    const gap = !given && offer.missing.includes(t === "2-1" ? 1 : t === "2-2" ? 2 : 0) ? `<p class="blank">나이스에 이 학기 시간표가 없어요. 학교 편제표를 보고 과목을 추가해 주세요.</p>` : "";
    if (!rule) {
      const recd = good.filter((r) => (g3 ? !r.terms.length && !grouped(r.name) : r.terms.includes(t)) && !mine.has(r.name)).map((r) => r.name);
      const hard = g3 ? advanced((n) => mine.has(n) || grouped(n) || offer.has(n) || recd.includes(n)) : [], stuck = g3 ? [...recd, ...hard].filter((n) => wall(n, t)) : [], ok = (n) => !stuck.includes(n);
      const rest = listed.filter((n) => !picked.includes(n) && !recd.includes(n) && !past.has(n)).sort(byGroup), ready = !now && !st.example && Object.values(plans[st.school] || {}).some((p) => Object.keys(p.t).some((x) => x[0] !== "1"));
      const tip = t[0] === "1" ? "1학년에 고르는 과목이 있으면 편제표를 보고 넣어 주세요. 공통 과목은 넣지 않아도 돼요."
        : ready ? "위에서 입학 연도를 고르면 한꺼번에 채워져요. 직접 만들어도 돼요."
          : now?.lack.includes(t) ? `${esc(now.whole || now.why[t] || "원본에서 이 학기를 찾지 못했어요.")} ${draftOf(t) ? "표에 적힌 대로 옮겨 두었으니, 원본과 견주어 고친 뒤 저장해 주세요." : "원본을 보고 직접 넣어 주세요."}`
          : `편제표에 "택 2"처럼 적힌 묶음을 넣으면 그 안에서 추천해요.`;
      return `<div class="term"><header><h3>${name}</h3><span>${picked.length ? `${picked.length}과목 담음` : "아직 그룹이 없어요"}</span></header>${gap}
        <div class="ask"><p>${tip}</p><button type="button" class="btn${ready ? "" : " main"}" data-rule="${t}" data-f="rule|${t}">선택 그룹 만들기</button></div>
        <ul class="subs">${picked.map((n) => row(n, t, why.get(n))).join("")}</ul>${g3 ? `<p class="must">${GRADE3}</p>` : ""}${more(`r${t}`, g3 ? "학교에 확인할 관련 과목" : "진로와 관련된 과목", recd.filter(ok))}${more(`v${t}`, "고급 과목 더보기", hard.filter(ok))}${more(`A${t}`, WALL, stuck)}${more(`o${t}`, "이 학기에 열리는 다른 과목", rest)}</div>`;
    }
    const use = E.usage(st.plan, st.rules, t);
    const groups = rule.n.map((n, g) => {
      const all = E.members(rule, g).sort(byGroup), gone = all.filter((x) => past.has(x) && !picked.includes(x)), stuck = g3 ? all.filter((x) => !picked.includes(x) && !gone.includes(x) && wall(x, t)) : [];
      const open = all.filter((x) => !gone.includes(x) && !stuck.includes(x)), top = open.filter((x) => next[t].includes(x)), { list: spare, wait } = maybe[t][g];
      const shown = [...top, ...open.filter((x) => spare.includes(x) && !top.includes(x))], rest = open.filter((x) => !shown.includes(x)); // 큰 그룹은 추천과 후보만 펼쳐 둡니다
      const [used] = use[g], left = n - used;
      const state = left > 0 ? `${left}과목 더` : left < 0 ? `${-left}과목 넘침` : "완료";
      // 골라야 하는 수만큼 자리를 그려서 얼마나 찼는지 보여 줍니다
      const mineHere = all.filter((x) => picked.includes(x));
      const slots = Array.from({ length: Math.max(n, used) }, (_, i) => `<i${mineHere[i] ? ` class="in" style="--c:${color(model.byName.get(mineHere[i]).group)}"` : ""}></i>`).join("");
      const line = (x) => row(x, t, why.get(x), top.includes(x) && !picked.includes(x), spare.includes(x));
      const short = n - all.filter((x) => next[t].includes(x)).length;
      const tip = open.length < n ? `<p class="tip few">지금 고를 수 있는 과목이 ${open.length}개뿐이에요. 앞 학기에 고른 과목을 바꾸거나 학교에 물어보세요.</p>`
        : spare.length ? `<p class="tip">남은 ${short}자리는 ${new Set(spare.map((x) => model.byName.get(x).group)).size === 1 ? `${esc(model.byName.get(spare[0]).group)} ` : ""}후보에서 골라 보세요.</p>`
        : wait ? `<p class="tip">앞 학기의 빈자리를 먼저 고르면 후보가 나와요.</p>` : "";
      return `<section class="grp"><h4><span>${esc(E.groupName(model, rule, g))} <b>${all.length}과목 중 ${n}과목</b></span><span class="slots${left < 0 ? " bad" : left ? "" : " ok"}">${slots}${state}</span></h4>${tip}<ul class="subs">${[...shown, ...(open.length <= 8 ? rest : [])].map(line).join("")}</ul>${open.length > 8 ? more(`${E.LETTERS[g].toLowerCase()}${t}`, `이 그룹의${shown.length ? " 다른" : ""} 과목`, rest, !shown.length) : ""}${more(`${E.LETTERS[g]}${t}`, WALL, stuck)}${gone.length ? `<p class="tip gone">앞 학기에 고른 과목은 뺐어요: ${links(gone)}</p>` : ""}</section>`;
    }).join("");
    const lost = picked.filter((n) => E.groupOf(rule, n) === null), out = listed.filter((n) => E.groupOf(rule, n) === null && !(given && grouped(n))).sort(byGroup);
    const must = fixed.length ? `<section class="grp"><h4><span>모두 듣는 과목 <b>${fixed.length}과목, 계획에 들어가요</b></span></h4><div class="fixed">${fixed.map((n) => `<button type="button" style="--c:${color(model.byName.get(n).group)}" data-info="${esc(n)}">${esc(n)}</button>`).join("")}</div></section>` : "";
    // 3학년은 시간표가 없어서, 권장과목인데 어느 그룹에도 없는 것을 마지막 학기에 따로 알려 줍니다
    const absent = full3 && t === third.at(-1) ? good.filter((r) => !r.terms.length && !grouped(r.name) && !mine.has(r.name)).map((r) => r.name) : [], known = third.every((x) => now?.same.includes(x));
    // 편제표에는 있는데 지금 2학년 시간표에 없으면 열리지 않을 수도 있습니다
    const unseen = t[0] === "2" && !offer.missing.length ? Object.keys(rule.set).filter((n) => !offer.has(n) && !model.byName.get(n).extra).sort(byGroup) : [];
    // 직접 만든 3학년 그룹에 2학년 과목이 섞여 있으면, 편제표를 잘못 옮긴 것일 때가 많습니다
    const twice = g3 && !given ? Object.keys(rule.set).filter((n) => offer.has(n) && !past.has(n)).sort(byGroup) : [];
    const state3 = g3 ? `<p class="must">${given ? "학교 계획이에요. 실제로 열리는 과목은 바뀔 수 있어요." : GRADE3}</p>` : "";
    const total = rule.n.reduce((a, b) => a + b, 0), done = use.reduce((a, [b, n]) => a + Math.min(b, n), 0), full = total && use.every(([b, n]) => b === n);
    return `<div class="term${full ? " full" : ""}"><header><h3>${name}</h3><span>${total}과목 중 ${done}과목 담음</span><button type="button" class="link" data-rule="${t}" data-f="rule|${t}" aria-label="${name} 선택 그룹 고치기">그룹 고치기</button></header>${gap}${state3}${must}${groups}
      ${lost.length ? `<section class="grp"><h4><span>그룹에 없는데 담은 과목</span></h4><ul class="subs">${lost.map((n) => row(n, t, why.get(n))).join("")}</ul></section>` : ""}
      ${twice.length ? `<p class="must">2학년 시간표에 있는 과목이 들어 있어요: ${links(twice.slice(0, 5))}${twice.length > 5 ? ` 외 ${twice.length - 5}과목` : ""}. 3학년 편제표에도 있는지 확인하고, 없으면 "그룹 고치기"에서 빼 주세요.</p>` : ""}
      ${unseen.length ? `<p class="must">${model.year}학년도 2학년 시간표에 보이지 않은 과목: ${links(unseen.slice(0, 5))}${unseen.length > 5 ? ` 외 ${unseen.length - 5}과목` : ""}</p>` : ""}
      ${absent.length ? `<details data-more="z${t}"${opened.has("z" + t) ? " open" : ""}><summary>${known ? "편제표에" : "그룹에"} 없는 관련 과목 ${absent.length}개</summary><p class="must">${known ? "온라인학교나 공동교육과정으로 들을 수 있는지 학교에 물어보세요." : "학교에 열리면 \"그룹 고치기\"에서 넣어 주세요."} ${links(absent)}</p></details>` : ""}
      ${out.length ? `<details data-more="x${t}"${opened.has("x" + t) ? " open" : ""}><summary>${given ? "시간표에는 있지만 편제표에 없는 과목" : "그룹에 넣지 않은 과목"} ${out.length}개</summary><p class="must">추천에서 빠져요. ${links(out)}</p></details>` : ""}</div>`;
  }).join("");
  const on = active();
  const terms = `<div class="terms" role="group" aria-label="계획에 넣을 학기"><span>계획에 넣을 학기</span><div>${E.TERMS.map((t) => `<button type="button" data-onoff="${t}" data-f="on|${t}" aria-pressed="${on.includes(t)}"${on.length === 1 && on[0] === t ? " disabled" : ""}><i aria-hidden="true">✓</i>${E.TERM_LABEL[t]}</button>`).join("")}</div>${on.some((t) => t[0] === "1") ? "" : `<small>1학년에 선택 과목이 있는 학교라면 1학년을 켜세요.</small>`}</div>`;
  const hint = dept
    ? "과목을 누르면 담기고, 물음표를 누르면 설명과 추천 이유가 나와요."
    : "희망 학과를 고르면 관련 과목을 골라 추천해 드려요.";
  const said = [];
  if (notice?.third) said.push("예전에는 3학년이 한 칸이어서, 3학년 과목을 모두 3학년 1학기에 넣어 뒀어요. 2학기 과목은 옮겨 주세요.");
  if (notice?.lost) said.push(`과목 ${notice.lost}개는 읽지 못해서 뺐어요. 링크가 중간에 잘렸거나 지금 자료에 없는 과목이에요. 편제표를 보고 다시 넣어 주세요.`);
  if (notice?.broken?.length) said.push(`${say(["1", ...E.TERMS].filter((t) => notice.broken.includes(t)))} 그룹은 저장된 내용이 맞지 않아 불러오지 않았어요. 다시 만들어 주세요.`);
  if (notice?.got) said.push(`${esc(offer.name)}의 선택 그룹을 불러왔어요. ${dept ? "\"추천대로 담기\"를 눌러 보세요." : "희망 학과를 고르면 그룹 안에서 추천해요."}`);
  if (notice?.swapped?.length) said.push(`견주어 볼 대학을 새 학과에 맞췄어요: ${notice.swapped.map(([a, b]) => `${esc(a)} → ${esc(b)}`).join(", ")}.`);
  if (notice?.dropped?.length) said.push(`새 학과와 맞지 않는 ${notice.dropped.map(esc).join(", ")}${E.josa(notice.dropped.at(-1), "은/는").slice(-1)} 견주기에서 뺐어요.`);
  const own = notice?.mine ? notice.mine.filter((n) => E.planned(st.plan).has(n)) : [];
  if (own.length) said.push(`직접 담은 ${own.map(esc).join(", ")}${E.josa(own.at(-1), "은/는").slice(-1)} 그대로 뒀어요. <button type="button" class="link" data-dropown>이 과목도 빼기</button>`);
  const kept = said.length ? `<p class="note" role="status">${said.join("<br>")}</p>` : "";
  // 예전에 저장한 예시(x=1)의 그룹은 지어낸 값이고, 지금 예시는 실제 편제표입니다
  const sample = st.example ? `<p class="note">둘러보기용 예시예요. 그룹과 숫자는 지어낸 값이라 ${esc(offer.name)}의 실제 편제와 달라요. "그룹 고치기"로 바꿀 수 있어요.</p>`
    : demo === st.school ? `<p class="note">둘러보기용 예시예요. ${now ? `${esc(offer.name)}의 실제 편제표를 썼어요. ` : ""}우리 학교는 맨 위에서 고를 수 있어요.</p>` : "";
  const year1 = E.learned(st.rules, offer).sort(byGroup), told = new Set(E.learned(st.rules)), given = new Set(now ? E.learned(now.rules) : []);
  const taken = year1.length ? `<p class="must">1학년에 배우는 과목: ${year1.map((n) => (given.has(n) || !told.has(n) ? links([n]) : `${esc(n)} <button type="button" class="link" data-learned="${esc(n)}" aria-label="${esc(n)} 1학년에 배우는 과목에서 빼기">빼기</button>`)).join(", ")}${year1.some((n) => !told.has(n)) ? ` <small>(${model.year}학년도 1학년이 모두 배우는 과목이라 2·3학년 추천에서 뺐어요)</small>` : ""}</p>` : "";
  const voc = offer.kind === "특성화고" ? `<p class="note">특성화고는 전문교과 비중이 커서, 이 추천은 보통교과 중심으로만 봐 주세요.</p>` : "";
  const blind = offer.missing.filter((n) => !now?.same.includes(`2-${n}`));
  const gap = blind.length ? `<p class="note">이 학교는 나이스에 ${blind.join("·")}학기 시간표가 올라와 있지 않아요. 그 학기에 열리는 과목이 추천의 3학년 칸에 나타날 수 있으니 학교 편제표와 함께 봐 주세요.</p>` : "";
  const etc = offer.etc.length ? `<p class="etc">그 밖에 시간표에 보이는 과목: ${esc(offer.etc.slice(0, 24).join(", "))}${offer.etc.length > 24 ? " 등" : ""}</p>` : "";
  return `<section id="sec-plan"><p class="paper">${esc(offer.name)}${dept ? `, ${esc(dept.name)}` : ""}${now ? `, ${planName()} (바뀔 수 있음)` : ""}</p><div class="sec-head"><div><h2>${dept ? `${esc(dept.name)}로 가는 과목 계획` : "학기별 과목 계획"}</h2><p>${hint}</p></div>
    <div class="acts">${good.length && E.TERMS.some((t) => st.rules[t]) ? `<button type="button" class="btn main" data-fill data-f="fill">추천대로 담기</button>` : ""}<button type="button" class="btn" data-ask data-f="ask">이 계획을 챗봇에게 묻기</button>${!st.example && E.TERMS.some((t) => st.rules[t]) ? `<button type="button" class="btn" data-share data-f="share">그룹 공유</button>` : ""}${E.planned(st.plan).size ? `<button type="button" class="btn quiet" data-clear data-f="clear">비우기</button><button type="button" class="btn quiet" data-copy data-f="copy">내 계획 링크 복사</button><button type="button" class="btn quiet" data-print>인쇄</button>` : ""}</div></div>
    ${sample}${kept}${gap}${voc}${planCard()}${terms}${taken}<div class="board">${cols}</div>${etc}
    ${warn.length ? `<ul class="warns">${warn.map((w) => `<li>${esc(w.text)}${w.ask ? ` <button type="button" class="link" data-learned="${esc(w.ask)}">1학년에 배웠어요</button>` : ""}</li>`).join("")}</ul>` : ""}</section>`;
}

/** 지금 그룹이 어느 입학 연도의 편제표인지. 그룹이 같은 해가 여럿이고 고른 해를 모르면 모두 */
const planYears = () => (!now ? [] : now.years.includes(st.year) ? [st.year] : now.years);

/** 지금 쓰는 편제표의 학점으로 센 결과. 편제표를 불러오지 않았으면 null, 과목별 학점을 모르는 편제표면 { none }, 그룹은 같은데 학점이 다른 해가 있어 골라야 하면 { ask: 입학 연도들 } */
function credit() {
  if (!now) return null;
  const years = planYears(), all = years.map((y) => E.credits(model, st.plan, st.rules, offer, plans[st.school][y]));
  if (all.some((c) => JSON.stringify(c) !== JSON.stringify(all[0]))) return { ask: years };
  return all[0] ? { ...all[0], years } : { none: true };
}

/** 졸업에 필요한 학점을 교과별로 얼마나 채웠는지. 확실하지 않은 것은 빼고 세고, 무엇을 뺐는지와 그래서 판정할 수 없는 것을 적습니다 */
function creditSection() {
  const c = credit(), head = (text) => `<section id="sec-credit"><div class="sec-head"><div><h2>졸업 학점 점검</h2><p>${text}</p></div></div>`;
  if (!c) return "";
  if (c.none) return `${head("이 편제표는 과목별 학점을 확인하지 못해서 셀 수 없어요. 원본에 적힌 학점을 더해 보거나 학교에 물어보세요.")}</section>`;
  if (c.ask) return `${head(`${c.ask.map((y) => `${y}년`).join("과 ")} 입학생의 선택 그룹이 같아서 어느 편제표인지 알 수 없어요. 과목의 학점이 서로 다르니 입학 연도를 골라 주세요.`)}
    <div class="acts">${c.ask.map((y) => `<button type="button" class="btn" data-year="${y}" data-f="year|${y}">${y}년 입학생</button>`).join("")}</div></section>`;
  const { seats, low, high, dim } = c.open, span = (a, b) => (a === b ? `${a}` : `${a}~${b}`), chip = (state, text) => `<span class="st ${state}">${text}</span>`, ask = chip("check", "학교에 확인"), tidy = chip("check", "그룹 먼저 정리");
  const top = Math.max(...c.rows.map((r) => Math.max(r.got, r.need))), wide = (n) => `${Math.round((1000 * n) / top) / 10}%`, mark = (r) => ({ done: chip("done", `채움${r.got > r.need ? ` +${r.got - r.need}` : ""}`), open: chip("open", `${r.lack}학점 더`), swap: chip("bad", `${r.lack}학점 모자람`), hold: tidy })[r.state] || ask;
  const bars = c.rows.map((r, i) => `<li><b>${esc(r.name).replaceAll("/", "/<wbr>")}</b><span class="bar" style="--got:${wide(r.got)};--need:${wide(r.need)};--c:${color(["국어", "수학", "영어", "사회", "과학", "체육", "예술", "교양"][i])}" aria-hidden="true"><i></i></span>
    <span class="num"><strong>${r.got}</strong> / ${r.need}학점</span>${mark(r)}</li>`).join("");
  const those = (state) => c.rows.filter((r) => r.state === state), swap = those("swap"), school = those("school"), short = c.must - c.filled, more = c.need - c.total;
  const steps = [c.crowd.length && "넘친 그룹을 정리하", seats && `아직 고르지 않은 ${seats}자리${dim ? "" : `(${span(low, high)}학점)`}를 채우`].filter(Boolean);
  const sum = [
    ["필수 학점 합계", `${c.filled} / ${c.must}학점`, !short ? chip("done", "채움") : c.rows.every((r) => ["done", "open"].includes(r.state)) ? chip("open", `${short}학점 더`) : those("hold").length ? tidy : swap.length ? chip("bad", `${short}학점 모자람`) : ask, "교과마다 필수 학점까지만 더한 값이에요."],
    ["교과 합계", `${c.total} / ${c.need}학점 이상`, { done: chip("done", "채움"), open: chip("open", `${more}학점 더`), hold: tidy }[c.totalState] || ask,
      `${!steps.length ? "" : dim ? `${steps.join("고 ")}야 해요. 그 가운데 ${dim}자리는 편제표에 학점이 적혀 있지 않아요.` : `${steps.join("고 ")}면 ${span(...c.end)}학점이에요.`}${c.sure && c.end[1] < c.need ? " 편제표에 빠진 것이 있는지 학교에 확인하세요." : ""}`.trim()],
    ["국어·수학·영어 합계", `${c.core} / ${c.cap}학점 이하`, { done: chip("done", "넘지 않음"), over: chip("bad", `${c.over}학점 넘음`), hold: tidy }[c.coreState] || ask,
      { over: "이 세 교과를 더해 넘지 않아야 하는 학점이에요. 다른 교과로 바꾸거나 학교에 물어보세요.", hold: "정한 수보다 많이 담은 그룹이 있어서 아직 알 수 없어요. 그 그룹을 먼저 정리해 주세요.",
        check: c.core > c.cap ? "확인한 학점만으로도 넘을 수 있어요. 빼고 센 것이 있으니 학교에 확인하세요." : "확인한 학점만 더하면 넘지 않지만, 빼고 세거나 교과를 모르는 과목이 있어서 단정할 수 없어요.", done: seats ? `이 세 교과는 앞으로 ${Math.floor(c.cap - c.core)}학점까지 더 고를 수 있어요.` : "" }[c.coreState]],
    ["체육", `${c.gym} / 6학기`, { done: chip("done", "채움"), open: chip("open", "골라야 해요") }[c.gymState] || ask, c.gymState === "done" ? "" : `체육은 학기마다 들어야 해요. ${c.gymState === "open" ? "남은 자리에서 체육 과목을 고를 수 있어요." : "체육이 보이지 않거나 빼고 센 학기가 있으니 학교에 확인하세요."}`],
  ].map(([name, text, state, tip]) => `<li><div class="row"><b>${name} <span class="num">${text}</span></b>${state}</div>${tip ? `<p>${tip}</p>` : ""}</li>`).join("");
  const names = (list) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} 등 ${list.length}과목` : list.join(", ")), topic = (list) => esc(E.josa(names(list), "은/는"));
  const notes = [...c.crowd.map((x) => `${E.TERM_LABEL[x.t]}의 ${topic(x.names)} 이 가운데 ${x.max}과목만 들을 수 있어요. 뺄 과목을 정할 때까지 세지 않아요.`),
    c.stray.length && `${topic(c.stray)} 그 학기의 선택 그룹에 없어서 세지 않았어요. 열리는지 학교에 확인하세요.`,
    swap.length && `${esc(swap.map((r) => r.name).join(", "))}: 남은 자리로는 모자라요. 고른 과목을 바꿔야 채울 수 있어요.`,
    school.length && `${esc(school.map((r) => `${r.name} ${r.limit}학점`).join(", "))}: 우리 학교 편제표대로면 여기까지만 들을 수 있어요. 자율형 공립고처럼 기준이 다른 학교일 수 있으니 학교에 확인하세요.`,
    !c.one && "1학년 과목의 학점을 확인하지 못해서 빼고 셌어요.", c.blank.length && `${say(c.blank)}는 그룹이 없거나 꺼 두어서 빼고 셌어요.`, c.unknown.length && `${topic(c.unknown)} 이 편제표에서 학점을 확인하지 못해 빼고 셌어요.`,
    c.other && `어느 교과인지 확인하지 못한 ${c.other}학점은 교과 합계에만 더했어요.`, offer.kind === "자율고" && "자율고는 예술 5학점, 기술·가정/정보/제2외국어/한문/교양 12학점이 기준이에요."].filter(Boolean);
  return `${head(`학교가 정한 과목과 내가 고른 과목의 학점을 더했어요. ${c.years.join("·")}년 입학생 편제표 기준이고, 막대의 검은 선이 꼭 채워야 하는 학점이에요.`)}
    <ul class="credits">${bars}</ul><ul class="req">${sum}</ul>${notes.length ? `<ul class="left-out">${notes.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}
    <p class="tip">근거: 교육부 고시 제2022-33호의 고등학교 학점 배당 기준. 교과 합계가 174학점을 넘으면 국어·수학·영어는 81학점에 넘은 학점의 절반까지 더 들을 수 있어요. 학점은 학교가 바꿀 수 있으니 졸업 요건은 학교에 꼭 확인하세요.</p></section>`;
}

const LABEL = { done: "계획에 담김", later: "담김, 3학년 확인", open: "2학년에 가능", next: "3학년에 가능", check: "부족, 3학년 확인" };

function compare() {
  if (!chosen.length) return "";
  const at = (n) => E.termsOf(offer, st.rules, n), full3 = ["3-1", "3-2"].every((t) => st.rules[t]); // 3학년 그룹까지 다 넣었는지
  const cards = chosen.map((t) => {
    const rows = E.evaluate(model, t, offer, E.withFixed(st.plan, st.rules, offer), st.rules), must = new Set(E.TERMS.flatMap((x) => E.fixedIn(st.rules, x)));
    const list = rows.map((r) => {
      let msg;
      const many = r.items.length > 1;
      if (r.state === "done" || r.state === "later") {
        // 직접 고른 과목과 "모두 듣는 과목"으로 넣은 과목을 나눠 보여 줍니다
        const own = r.got.filter((n) => !must.has(n)), all = r.got.filter((n) => must.has(n));
        msg = [many && own.length && `담은 과목: ${own.join(", ")}.`, all.length && (many ? `모두 듣는 과목: ${all.join(", ")}.` : "모두 듣는 과목이에요."),
          r.state === "later" && (r.got.every((n) => at(n).every((x) => x[0] !== "3" || now?.same.includes(x))) ? "3학년 과목은 학교 계획이라 바뀔 수 있어요." : "3학년에 열리는지 학교 편제표로 확인하세요.")].filter(Boolean).join(" ");
      }
      else {
        const have = r.got.length ? `지금 담은 과목: ${r.got.join(", ")}. ` : "", can = r.open.filter((n) => !r.got.includes(n));
        const miss = (r.min >= r.items.length ? r.items : r.must).filter((n) => !r.got.includes(n) && !can.includes(n) && !r.stray.includes(n));
        const stray = r.stray.length ? `담은 ${r.stray.join(", ")}${E.josa(r.stray.at(-1), "은/는").slice(-1)} 그 학기의 선택 그룹에 없어서 채운 것으로 세지 않았어요. ${r.state === "check" ? "열리는지 학교에 확인하세요. " : ""}` : "";
        // 처음 들을 수 있는 학년으로 나눠 적습니다. 3학년은 직접 넣거나 편제표에서 가져온 그룹에 있는 과목입니다
        const when = !can.length ? "" : many ? ["1", "2", "3"].map((y) => [y, can.filter((n) => at(n)[0][0] === y)]).filter((x) => x[1].length).map(([y, list]) => `${y}학년에 ${y === "3" ? "열릴 계획인" : "열리는"} 과목: ${list.join(", ")}. `).join("")
          : `${at(can[0]).map((x) => E.TERM_LABEL[x]).join("·")}에 ${at(can[0])[0][0] === "3" ? "열릴 계획이에요" : "열려요"}. `;
        const ask = full3 ? "우리 학교 그룹에 없어요. 열리는지 학교에 확인하세요." : "2학년 시간표에 없어요. 3학년에 열리는지 학교에 확인하세요.";
        const rest = r.state !== "check" ? "" : r.tight ? `같은 그룹에서 골라야 해서 함께 들을 수 있는 과목은 ${r.together}개뿐이에요. ${r.lack}과목이 더 필요하니 학교에 물어보세요.` : miss.length ? [miss.filter((n) => offer.has(n)), miss.filter((n) => !offer.has(n))].map((list, i) => list.length && `${many ? `${list.join(", ")}${E.josa(list.at(-1), "은/는").slice(-1)} ` : ""}${i ? ask : "시간표에는 있지만 선택 그룹에 없어요. 학교에 확인하세요."}`).filter(Boolean).join(" ")
          : `${r.fixed ? `${r.lack}과목이 더 필요해요. ` : ""}${full3 ? "우리 학교 그룹에 더 없어서" : "2학년 시간표에 없어서 3학년에 열리는지"} 학교에 확인해야 해요.`;
        const over = r.over && !r.tight ? "그룹에서 정한 수보다 많이 담아서 다 들을 수는 없어요. 넘친 과목을 빼고 다시 확인하세요. " : "";
        msg = `${many ? have : ""}${over}${stray}${when}${rest && stray && !many && !miss.length ? "" : rest}`.trim();
      }
      return `<li><div class="row"><b>${r.level ? `<small class="lv">${esc(r.level)}</small> ` : ""}${esc(r.label)}</b><span class="st ${r.state}">${r.state === "check" && full3 ? "부족, 학교에 확인" : LABEL[r.state]}</span></div>${msg ? `<p>${esc(msg)}</p>` : ""}</li>`;
    }).join("");
    const foot = (t.majors.length ? `<p>적용되는 모집단위: ${esc(t.majors.map((m) => m[0]).join(", "))}</p>` : "") + (t.source
      ? `<p>${t.note ? `${esc(t.note)} ` : ""}${t.recheck && !t.unknown ? "입학처의 최신 안내를 다시 확인하세요. " : ""}근거: ${esc(t.source)}</p>`
      : `<p>${t.star ? "이 대학은 일반 선택을 먼저 듣고 진로·적성에 맞춰 이수하도록 권장해요. " : ""}안내서의 요약표라서 "이 중 몇 과목" 같은 조건은 빠져 있을 수 있어요. 입학처에서 확인하세요. 선택 과목 안내서 ${esc(t.page)}쪽</p>`);
    const none = t.unknown ? "2028학년도 입학전형 시행계획에 권장과목이 적혀 있지 않아요. 대학이 따로 안내할 수도 있으니 입학처에서 확인하세요." : "따로 정한 권장과목이 없어요. 진로와 적성에 맞게 고르면 돼요.";
    return `<article class="target"><h3>${esc(t.name)}</h3>${rows.length ? `<ul class="req">${list}</ul>` : `<p>${none}</p>`}${foot}</article>`;
  }).join("");
  return `<section id="sec-univ"><div class="sec-head"><div><h2>대학 권장과목과 견주기</h2><p>2028학년도 기준이에요. 권장과목은 지원 자격이 아니고, 들었다고 합격이 보장되지도 않아요.</p></div></div><div class="targets">${cards}</div></section>`;
}

function mapSvg(tab, offer, mine, hl, m = E.lineMap(model, tab, offer, hl), W = innerWidth > 860 ? 270 : 205, tail = 190) {
  const H = 58, px = (c) => 34 + c * W, py = (r) => 46 + r * H;
  const pos = new Map(m.nodes.map((n) => [n.name, n]));
  const c = color(tab);
  const lines = m.edges.map(([a, b, must]) => {
    const p = pos.get(a), q = pos.get(b), x1 = px(p.col), y1 = py(p.row), x2 = px(q.col), y2 = py(q.row);
    const known = (n) => E.COMMON.includes(n) || offer.has(n) || mine.has(n);
    const lit = known(a) && known(b);
    return { order: 2 * lit + !!must, svg: `<path class="${must ? "solid" : "dotted"}" d="M${x1} ${y1}C${x1 + 46} ${y1} ${x1 + 26} ${y2} ${x1 + 76} ${y2}H${x2}" fill="none" stroke-width="6" stroke-linecap="round"${must ? "" : ` stroke-dasharray="0.1 11"`} style="stroke:${lit ? c : "#d3d5d0"}"/>` };
  }).sort((a, b) => a.order - b.order).map((x) => x.svg); // 밝은 선과 실선이 위에 오게 합니다
  const dots = m.nodes.map((n) => {
    const common = E.COMMON.includes(n.name), on = offer.has(n.name) || common, my = mine.has(n.name), later = on && !common && offer.later?.(n.name);
    const state = common ? "1학년 공통" : my ? "내 계획에 담김" : later ? "3학년 그룹에 있음" : on ? "2학년 개설" : "2학년 미개설";
    const tail = my ? " ✓" : "", need = model.needs(n.name, offer), usual = model.before(n.name).filter((x) => !need.includes(x));
    const way = [need.length && `먼저 배워야 하는 과목: ${need.join(", ")}`, usual.length && `보통 먼저 배우는 과목: ${usual.join(", ")}`].filter(Boolean).map((x) => `, ${x}`).join("");
    return `<g class="stn${on || my ? "" : " off"}" ${common ? "" : `tabindex="0" role="button" data-info="${esc(n.name)}"`} aria-label="${esc(`${n.name}, ${state}${way}`)}"><circle cx="${px(n.col)}" cy="${py(n.row)}" r="9" stroke-width="4" style="stroke:${my ? "var(--ink)" : on ? c : "#a9ada6"};fill:${my ? "var(--ink)" : on && !later ? c : "#fff"}"/><text x="${px(n.col) - 9}" y="${py(n.row) - 16}">${esc(n.name)}${tail}</text></g>`;
  });
  const w = px(m.cols - 1) + tail, h = py(m.rows - 1) + 26;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${lines.join("")}${dots.join("")}</svg>`;
}

function mapSection(recs) {
  const hl = new Set([...recs.filter((r) => r.score >= 3).map((r) => r.name), ...E.planned(E.withFixed(st.plan, st.rules, offer))]);
  const groups = E.GROUPS.filter((g) => !["교양", "체육", "예술", E.OTHER].includes(g));
  if (!tab) tab = ["수학", "과학", "사회", "국어"].map((g) => [g, recs.filter((r) => r.subject.group === g).reduce((a, r) => a + r.score, 0)]).sort((a, b) => b[1] - a[1])[0][0];
  // 시간표에 없어도 선택 그룹에 넣은 과목은 노선에 잇습니다. later: 3학년에만 있는 과목
  const open = { region: offer.region, has: (n) => offer.has(n) || grouped(n), later: (n) => !offer.has(n) && !E.TERMS.some((t) => t[0] !== "3" && E.groupOf(st.rules[t], n) !== null) };
  const m = E.lineMap(model, tab, open, hl), mine = E.planned(E.withFixed(st.plan, st.rules, offer));
  const c = color(tab), hard = (list) => list.some(([a, b, must]) => must && !E.COMMON.includes(a) && model.byName.get(b)?.group === tab);
  const free = m.edges.length && !hard(m.edges) && !hard(model.edges.filter((e) => !model.byName.get(e[1])?.adv)); // 국어와 사회처럼 선택 과목끼리는 위계가 없는 교과
  const svg = m.nodes.length ? `<div class="map" tabindex="0" role="group" aria-label="${tab} 과목 노선도">${mapSvg(tab, open, mine, hl, m)}</div>` : `<div class="map"><p class="empty">이 교과는 열리는 과목이 확인되지 않아 노선도를 그릴 수 없어요.</p></div>`;
  return `<section id="sec-map" style="--c:${c}"><div class="sec-head"><div><h2>과목 노선도</h2><p>실선은 앞 과목을 먼저 배워야 하는 순서, 점선은 보통 먼저 배우지만 꼭 그러지 않아도 되는 순서예요. 학교마다 다를 수 있어요.</p></div></div>
    <div class="tabs">${groups.map((g) => `<button type="button" data-tab="${g}" data-f="tab|${g}" aria-pressed="${g === tab}" style="--c:${color(g)}">${g}</button>`).join("")}</div>${free ? `<p class="free">${tab}${E.josa(tab, "은/는").slice(-1)} 선택 과목끼리 꼭 지켜야 하는 순서가 없어요. ${m.edges.some(([a]) => E.COMMON.includes(a)) ? "1학년 공통 과목을 배우고 나면 " : ""}관심 있는 과목부터 골라도 돼요.</p>` : ""}${svg}
    <ul class="legend"><li class="solid"><i></i>먼저 배워야 하는 순서</li><li class="dotted"><i></i>보통 먼저 배우는 순서</li><li class="f"><i></i>2학년에 열리는 과목 (공통 과목 포함)</li>${["3-1", "3-2"].some((t) => st.rules[t]) ? `<li><i></i>3학년 그룹에 있는 과목</li>` : ""}<li class="p"><i></i>내 계획에 담은 과목</li><li class="n"><i></i>2학년 시간표에 없는 과목</li></ul>
    ${m.loose.length ? `<p class="loose">순서와 관계없이 들을 수 있는 과목: ${links(m.loose)}</p>` : ""}${m.late.length ? `<p class="loose">${tab} 선택 과목을 여럿 배운 뒤에 듣는 고급 과목: ${links(m.late)}</p>` : ""}</section>`;
}

// ---------- 다른 진로도 알아보기 ----------
// 셈은 career.js(학과끼리, 학교와 관계없음)와 outlook.js(우리 학교에서 고를 수 있는지)가 하고, 여기서는 보여 주기만 합니다.

const holding = () => (offer ? C.splitPlan(E.planned(st.plan), st.auto, E.planned(E.withFixed(st.plan, st.rules, offer)), [...E.COMMON, ...model.ref.subjects.filter((s) => s.type === "공통").map((s) => s.name)]) : C.splitPlan([], [], []));
const byMine = (h = holding()) => C.byPicks(careers, C.picksOf(h, also), { dept: st.dept });
/** 무엇을 견줬는지: "직접 고른", "직접 고른·학교가 정한" */
const kindsOf = (h) => [h.own.length && "직접 고른", also.fixed && h.fixed.length && "학교가 정한", also.auto && h.auto.length && "추천으로 담은"].filter(Boolean).join("·");
const pct = (x) => (x >= 1 ? "100%" : x > 0 ? `${Math.min(Math.max(x * 100, 0.1), 99.9).toFixed(1)}%` : "0%"); // 모두 겹칠 때만 100%, 하나도 겹치지 않을 때만 0%로 적습니다
const deptLinks = (names) => names.map((n) => `<button type="button" class="link" data-career="${esc(n)}">${esc(n)}</button>`).join(", ");
const wideOf = (x) => Math.round((2 + 12 * x) * 10) / 10; // 노선도의 선 굵기

/** 가운데 역에서 학과로 갈라지는 환승 노선도. 왼쪽에 앞 순위를, 오른쪽에 뒤 순위를 두어 아래 목록과 자리가 같습니다. 글자와 숫자는 목록과 같은 것(line)을 씁니다 */
function careerSvg(rows, hub, sub, score, line) {
  const W = 960, half = Math.ceil(rows.length / 2), GAP = 78, H = half * GAP + 14, mid = H / 2, box = Math.max(132, [...hub].length * 17 + 34), tall = Math.max(half * 20 + 18, 62);
  const stops = rows.map((r, i) => {
    const left = i < half, side = left ? -1 : 1, n = left ? half : rows.length - half, k = (left ? i : i - half) - (n - 1) / 2; // k: 가운데에서 몇 줄 떨어졌는지
    const x0 = W / 2 + (side * box) / 2, y0 = mid + k * 20, y = mid + k * GAP, x1 = x0 + side * (12 + ((n - 1) / 2 - Math.abs(k)) * 14), x2 = x1 + side * Math.abs(y - y0), x = W / 2 + side * 262;
    return { path: `<path d="M${x0} ${y0}H${x1}L${x2} ${y}H${x}" fill="none" stroke="var(--ink)" stroke-width="${wideOf(score(r))}" stroke-linejoin="round" stroke-linecap="round"/>`,
      stop: `<g class="stn" data-career="${esc(r.name)}"><rect x="${left ? 0 : x - 20}" y="${y - 26}" width="${left ? x + 20 : W - x + 20}" height="52" fill="transparent"/><circle cx="${x}" cy="${y}" r="14" stroke-width="4" fill="#fff" stroke="var(--ink)"/><text class="rk" x="${x}" y="${y + 5}" text-anchor="middle">${r.rank}</text>
        <text class="nm" x="${x + side * 24}" y="${y - 3}" text-anchor="${left ? "end" : "start"}">${esc(r.name)}</text><text class="sm" x="${x + side * 24}" y="${y + 16}" text-anchor="${left ? "end" : "start"}">${line(r)} · ${pct(score(r))}</text></g>` };
  });
  return `<svg viewBox="0 0 ${W} ${H}">${stops.map((x) => x.path).join("")}<g class="hub"><rect x="${(W - box) / 2}" y="${mid - tall / 2}" width="${box}" height="${tall}" rx="14" fill="var(--sign)" stroke="var(--ink)" stroke-width="4"/>
    <text class="nm" x="${W / 2}" y="${mid - 1}" text-anchor="middle">${esc(hub)}</text><text class="sm" x="${W / 2}" y="${mid + 18}" text-anchor="middle">${sub}</text></g>${stops.map((x) => x.stop).join("")}</svg>`;
}

function careerSection() {
  if (!careers || (!offer && !dept)) return "";
  const on = way || (dept ? "dept" : "mine"), h = holding(), byDept = on === "dept", r = byDept ? C.nearest(careers, st.dept) : byMine(h), us = esc(st.dept);
  const tabs = [["dept", "희망 학과 기준"], ["mine", "내 선택 과목 기준"]].map(([id, text]) => `<button type="button" data-way="${id}" data-f="way|${id}" aria-pressed="${on === id}" style="--c:var(--ink)">${text}</button>`).join("");
  const score = (x) => (byDept ? x.score : x.rate), line = (x) => (byDept ? `공통 ${x.count}과목` : `${r.total}과목 중 ${x.count}과목`);
  const add = byDept || !offer ? "" : `<div class="terms with"><span>함께 셀 과목</span><div>${[["fixed", "학교가 정한 과목"], ["auto", "추천으로 담은 과목"]].map(([k, text]) => `<button type="button" data-with="${k}" data-f="with|${k}" aria-pressed="${also[k] && !!h[k].length}"${h[k].length ? "" : " disabled"}><i aria-hidden="true">✓</i>${text} (${h[k].length})</button>`).join("")}</div></div>`;
  const notes = [], out = byDept ? [] : [...r.unknown, ...r.unrelated], joined = byDept ? [] : [...r.from].filter(([c, list]) => C.LANGUAGE.includes(c) && list.length > 1);
  if (!byDept) {
    if (out.length) notes.push(`학과 자료에 없는 미분류 ${out.length}과목은 빼고 셌어요: ${out.map(esc).join(", ")}`);
    for (const [c, list] of joined) notes.push(`${esc(list.join(", "))}${E.josa(list.at(-1), "은/는").slice(-1)} 언어가 달라도 「${c}」 하나로 셌어요.`);
    if (r.total && also.fixed && h.fixed.length) notes.push("학교가 정한 과목은 우리 학교 학생이 모두 들어요. 체육을 학기마다 들어야 해서, 넣고 세면 스포츠 쪽 학과가 앞에 오기 쉬워요.");
    if (r.total && r.total < 5) notes.push(`견준 과목이 ${r.total}개뿐이라 과목을 하나만 더 담아도 순서가 크게 달라질 수 있어요.`);
    const home = dept && r.all.find((x) => x.name === st.dept);
    if (home && !r.rows.includes(home)) notes.unshift(`지금 희망 학과인 ${us}${E.josa(st.dept, "은/는").slice(-1)} ${home.rank}위예요 (${line(home)}).`);
    else if (dept && r.total && !home) notes.unshift(`지금 희망 학과인 ${us}의 관련 과목은 견준 과목 가운데 없어요.`);
  }
  if (r.more.length) {
    const text = `${r.rows.at(-1).rank}위와 점수가 같은 학과가 ${r.more.length}곳 더 있어요`;
    notes.push(r.more.length < 11 ? `${text}: ${deptLinks(r.more)}` : `<details data-more="career-more"${opened.has("career-more") ? " open" : ""}><summary>${text}</summary>${deptLinks(r.more)}</details>`);
  }
  const lead = !r.rows.length ? "" : byDept ? `안내서의 학과 ${careers.n}개를 모두 견주어, ${us}${E.josa(st.dept, "과/와").slice(-1)} 관련 과목이 많이 겹치는 차례로 골랐어요. 학교와는 관계없는 결과예요.`
    : `${kindsOf(h)} ${r.total}과목이 관련 과목에 많이 들어 있는 차례예요. 안내서의 학과 ${careers.n}개를 모두 견줬어요.`;
  const none = byDept ? (dept ? "이 학과와 관련 과목이 겹치는 학과가 없어요." : "희망 학과를 고르면 볼 수 있어요. 아직 정하지 못했으면 \"내 선택 과목 기준\"으로 찾아보세요.")
    : !offer ? "학교를 고르고 과목을 담으면 볼 수 있어요."
      : out.length ? "고른 과목이 학과 자료에 없어서 견줄 수 없어요. 다른 과목도 담아 보세요."
        : `직접 고른 과목이 아직 없어요. 위에서 과목을 담으면 볼 수 있어요.${h.auto.length || h.fixed.length ? " 아래에서 다른 과목을 켜도 볼 수 있어요." : ""}`;
  const some = (names, count) => `${esc(names.slice(0, 3).join(", "))}${names.length > 3 ? ` 등${count ? ` ${names.length}과목` : ""}` : ""}`, called = (c) => (C.LANGUAGE.includes(c) ? r.from.get(c).join("·") : c); // 묶어 센 언어는 내가 고른 과목 이름으로
  const list = r.rows.map((x) => `<li><button type="button" data-career="${esc(x.name)}" data-f="career|${esc(x.name)}"><span class="rk"><span class="sr">순위 </span>${x.rank}</span>
    <span class="who"><b>${esc(x.name)}</b> <span class="tag">${esc(x.area)}</span>${x.name === st.dept ? " <em>희망 학과</em>" : ""}</span><span class="pct">${pct(score(x))}</span>
    <span class="meter" style="--got:${pct(score(x))}" aria-hidden="true"></span><span class="hit">${line(x)}${byDept ? (x.score >= 1 ? ", 관련 과목 구성이 똑같아요" : "") : `, 가중 일치율 ${pct(x.share)}${dept && x.name !== st.dept ? `, ${us}${E.josa(st.dept, "과/와").slice(-1)} 유사도 ${pct(x.near)}` : ""}`}</span>
    <span class="what">${byDept ? some(x.shared) : x.count < r.total ? `들어 있지 않은 과목: ${some(r.used.filter((c) => !x.shared.includes(c)).map(called), true)}` : "견준 과목이 모두 들어 있어요"}</span></button></li>`).join("");
  const widths = [0.25, 0.5, 1].map((x) => `<li><i class="w" style="height:${wideOf(x)}px"></i>${x * 100}%</li>`).join("");
  return `<section id="sec-career"><div class="sec-head"><div><h2>다른 진로도 알아보기</h2><p>관련 과목이 겹치는 학과를 찾아봐요. 과목만 견준 결과라서, 어떤 학과가 나에게 맞는지는 알려 주지 못해요.</p></div></div>
    <div class="tabs">${tabs}</div>${!r.rows.length ? `<p class="basis">${none}</p>${add}` : `${add}<p class="basis">${lead}</p>
    <div class="map lines" aria-hidden="true">${careerSvg(r.rows, byDept ? st.dept : "내 선택 과목", byDept ? "희망 학과" : `${r.total}과목`, score, line)}</div>
    <ul class="legend lines"><li>선 굵기: ${byDept ? "과목 유사도" : "선택 과목 일치율"}</li>${widths}<li>동그라미 안의 숫자: 순위</li></ul>
    <ol class="near" style="--rows:${Math.ceil(r.rows.length / 2)}">${list}</ol>`}${notes.length ? `<ul class="left-out">${notes.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}${careerHow(byDept, r)}</section>`;
}

/** 계산 방법. 지금 보이는 1위 학과의 실제 숫자를 예로 듭니다 */
function careerHow(byDept, r) {
  const f = (x) => (Math.round(x * 100) / 100).toFixed(2), top = r.rows[0], often = [...careers.df].sort((a, b) => b[1] - a[1])[0], seldom = top?.shared[0] || [...careers.df].sort((a, b) => a[1] - b[1])[0][0];
  const w = (c) => `${esc(c)}(${careers.df.get(c)}개 학과) ${f(careers.idf.get(c))}`, sum = (list) => list.reduce((a, c) => a + careers.idf.get(c), 0);
  const p = byDept && top && C.parts(careers, careers.byName.get(st.dept).items, careers.byName.get(top.name).items), name = top && esc(top.name);
  const show = !top ? "" : byDept ? `<li>지금 1위인 ${name}: 공통 ${top.count}과목의 무게 합 ${f(p.dot)} ÷ √(${esc(st.dept)} ${f(p.a)} × ${name} ${f(p.b)}) = ${pct(top.score)}</li>`
    : `<li>지금 1위인 ${name}: 선택 과목 일치율은 ${top.count} ÷ ${r.total} = ${pct(top.rate)}, 가중 일치율은 겹치는 과목의 무게 합 ${f(sum(top.shared))} ÷ 견준 과목의 무게 합 ${f(sum(r.used))} = ${pct(top.share)}</li>`;
  return `<details class="how" data-more="career-how"${opened.has("career-how") ? " open" : ""}><summary>어떻게 계산했나요?</summary><ul>
    <li>서울특별시교육청교육연구정보원의 선택 과목 안내서가 학과마다 적어 둔 관련 과목만 견줬어요. 성적이나 검사 결과는 쓰지 않아요.</li>
    <li>여러 학과에 나오는 과목은 작게, 몇몇 학과에만 나오는 과목은 크게 세요. 과목의 무게 = ln(전체 학과 수 ÷ 그 과목이 나오는 학과 수)이고, ln은 자연로그예요. 예: ${[...new Set([often[0], seldom])].map(w).join(", ")}</li>
    <li>희망 학과 기준: 두 학과에 함께 나오는 과목의 무게를 더하고, 두 학과의 과목 무게로 나눠요. 구성이 똑같으면 100%, 겹치는 과목이 없으면 0%예요.</li>
    <li>내 선택 과목 기준: 견준 과목 가운데 그 학과의 관련 과목이 몇 개인지 세요. 개수가 같으면 무게로 센 가중 일치율이 큰 학과를, 그것도 같으면 희망 학과와 비슷한 학과를 앞에 둬요. 관련 과목이 많은 학과일수록 많이 겹치기 쉬워요.</li>
    ${show}<li>점수가 모두 같으면 같은 순위로 두고 가나다순으로 적어요. 제2외국어는 어느 언어든, 몇 개를 고르든 하나로 세요. 1학년 공통 과목은 모두가 배워서 넣지 않아요.</li>
    <li>계산은 이 기기에서만 하고, 고른 과목을 밖으로 보내지 않아요.</li></ul></details>`;
}

/** 지금 쓰는 편제표 한 해치. 그룹은 같은데 학점이 다른 해가 있어 어느 해인지 모르면 null */
function tableNow() {
  const all = now ? planYears().map((y) => plans[st.school][y]) : [];
  return all.length && all.every((p) => JSON.stringify(p.c) === JSON.stringify(all[0].c)) ? all[0] : null;
}

/** 학과 설명 창. 보여 주기만 하고 계획, 희망 학과, 대학을 바꾸지 않습니다 */
function career(name) {
  const me = careers.byName.get(name), h = holding(), home = st.dept && st.dept !== name ? st.dept : "", held = [...h.own, ...h.auto, ...h.fixed], part = C.compareItems(careers, name, home, held);
  const link = (n) => (offer && model.byName.has(n) ? `<button type="button" class="link" data-info="${esc(n)}" data-from="${esc(name)}">${esc(n)}</button>` : esc(n)), join = (list) => list.join(", ");
  const shown = (c) => (C.LANGUAGE.includes(c) ? esc(c) : link(c)), has = new Set(part.have);
  const same = home && C.nearest(careers, home, { k: careers.n }).all.find((x) => x.name === name), pick = byMine(h), hit = pick.all.find((x) => x.name === name);
  const facts = [home && ["과목 유사도", `${esc(home)}${E.josa(home, "과/와").slice(-1)} ${same ? `${pct(same.score)} (공통 ${same.count}과목)` : "겹치는 과목이 없어요"}`],
    pick.total && ["선택 과목", `${kindsOf(h)} ${pick.total}과목 중 ${hit ? `${hit.count}과목이 관련 과목 (${pct(hit.rate)}, 가중 일치율 ${pct(hit.share)})` : "관련 과목이 없어요"}`]].filter(Boolean);
  const mine = [["own", "직접 고른 과목"], ["auto", "추천으로 담은 과목"], ["fixed", "학교가 정한 과목"]].map(([k, text]) => [text, h[k].filter((n) => has.has(careers.canon(n)))]).filter((x) => x[1].length);
  const parts = [
    !st.dept && ["희망 학과와 공통으로 관련된 과목", 0, "<p>희망 학과를 고르면 볼 수 있어요.</p>"],
    home && [`${esc(home)}${E.josa(home, "과/와").slice(-1)} 공통으로 관련된 과목`, part.shared.length, part.shared.length ? `<p>${join(part.shared.map((c) => (has.has(c) ? `<span class="has">${shown(c)} ✓</span>` : shown(c))))}</p>${part.shared.some((c) => has.has(c)) ? "<small>✓는 내 계획에 있는 과목이에요.</small>" : ""}` : "<p>없어요.</p>"],
    ["내가 이미 담은 관련 과목", part.have.length, mine.length ? mine.map(([text, list]) => `<p><span class="kindof">${text}</span> ${join(list.map((n) => (C.LANGUAGE.includes(careers.canon(n)) ? `${link(n)}(${careers.canon(n)})` : link(n))))}</p>`).join("") : `<p>${offer ? "아직 없어요." : "학교를 고르고 과목을 담으면 볼 수 있어요."}</p>`],
    [home ? "새롭게 연관되는 과목" : "아직 담지 않은 관련 과목", part.fresh.length, part.fresh.length ? `<p>${join(part.fresh.map(shown))}</p>${home ? `<small>${esc(home)}의 관련 과목에는 없고, 아직 담지 않은 과목이에요.</small>` : ""}` : `<p>없어요.${home ? ` 이 학과의 관련 과목은 모두 ${esc(home)}에도 있거나 이미 담은 과목이에요.` : ""}</p>`],
    ...(offer ? seatParts(part.rest, link) : [["우리 학교에서 고를 수 있는 학기", 0, "<p>학교를 고르면 볼 수 있어요.</p>"]]),
  ].filter(Boolean);
  const d = $("#detail");
  d.className = "career";
  d.innerHTML = `<h3 id="d-title" tabindex="-1">${esc(name)}</h3><p class="lead">${esc(me.area)} 계열, 관련 과목 ${me.items.length}개${name === st.dept ? ". 지금 희망 학과예요." : ""}</p>${facts.length ? `<dl>${facts.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>` : ""}
    <ol class="cr">${parts.map(([title, n, body]) => `<li><h4>${title}${n ? ` <small>${n}</small>` : ""}</h4>${body}</li>`).join("")}</ol>
    <p class="warnline">관련 과목은 안내서가 학과와 이어 놓은 과목이에요. 대학이 정한 권장과목이 아니니, 대학별 권장과목은 "견주어 볼 대학"에서 따로 확인하세요.</p>
    <div class="acts">${name === st.dept ? "" : `<button type="button" class="btn" data-move="${esc(name)}">희망 학과로 ${st.dept ? "바꾸기" : "정하기"}</button>`}<button type="button" class="btn quiet" data-close>닫기</button></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  $("#d-title").focus({ preventScroll: true });
}

/** 아직 담지 않은 관련 과목을 우리 학교에서 언제 고를 수 있는지와 주의할 점. 편제표(계획)와 시간표(실제 수업)를 나눠 적고, 열린다고 단정하지 않습니다 */
function seatParts(rest, link) {
  const table = tableNow(), look = rest.map((c) => ({ c, lang: C.LANGUAGE.includes(c), ...outlook(model, careers.members(c), { plan: st.plan, rules: st.rules, offer, table, past: shelved() }) }));
  const spots = new Map(), order = new Set(), over = [], blank = E.TERMS.filter((t) => t[0] !== "1" && !st.rules[t]), put = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
  for (const x of look) for (const p of x.places) {
    const key = `${p.t}|${p.g}`, at = spots.get(key) || spots.set(key, { ...p, list: [] }).get(key);
    at.list.push({ text: x.lang ? `${esc(x.c)}(${p.names.map(link).join(", ")})` : link(x.c), credit: p.credit });
    for (const o of p.order) order.add(o);
    if (p.over) over.push(x.c);
  }
  const places = [...spots.values()].sort((a, b) => E.TERMS.indexOf(a.t) - E.TERMS.indexOf(b.t) || a.g - b.g), where = (p) => `${E.TERM_LABEL[p.t]} ${E.groupName(model, st.rules[p.t], p.g)}`;
  const taught = new Map(), lost = look.filter((x) => !x.places.length && !x.taught.length).map((x) => x.c);
  for (const x of look) if (!x.places.length) for (const t of x.taught) put(taught, t, x.lang ? esc(x.c) : link(x.c));
  const rows = places.map((p) => {
    const one = p.list.every((x) => x.credit && x.credit === p.list[0].credit) ? `, 과목마다 ${p.list[0].credit}학점` : "";
    return `<li><b>${esc(where(p))}</b> <small>${p.max}과목을 고르는 그룹${p.left ? (p.left < p.max ? `, ${p.left}과목 더 고를 수 있음` : "") : ", 다 고름"}${one}</small><p>${p.list.map((x) => `${x.text}${!one && x.credit ? ` ${x.credit}학점` : ""}`).join(", ")}</p></li>`;
  });
  for (const [t, list] of taught) rows.push(`<li><b>${model.year}학년도 ${E.TERM_LABEL[t]} 시간표에만 있음</b> <small>${st.rules[t] ? "선택 그룹에는 없어서 고를 수 있는지 학교에 확인해야 해요" : "선택 그룹을 넣지 않아 몇 과목을 고르는지는 몰라요"}</small><p>${list.join(", ")}</p></li>`);
  const basis = st.example ? "둘러보기용으로 지어낸 그룹 기준이에요. 실제 편제와 달라요." : now ? `${planName()}(학교의 계획) 기준이에요. 실제로 열리는지는 학교에 확인하세요.` : Object.keys(st.rules).some((t) => t !== "1") ? "내가 넣은 선택 그룹 기준이에요. 실제로 열리는지는 학교에 확인하세요." : `편제표가 없어서 ${model.year}학년도 2학년 시간표로 찾았어요. 고를 수 있는지는 학교에 확인하세요.`;
  const notes = [...places.filter((p) => p.full.length).map((p) => `${esc(where(p))}은 ${p.max}과목을 다 골랐어요(${esc(p.full.join(", "))}). 여기서 새로 담으려면 그만큼 빼야 해요.`), ...[...order].map(esc),
    over.length && `${esc(over.join(", "))}: 담으면 국어·수학·영어 학점이 졸업 기준의 상한을 넘어요. 졸업 학점 점검에서 확인하세요.`,
    lost.length && `${now ? "편제표와 시간표" : "선택 그룹과 시간표"}에서 찾지 못한 과목: ${esc(lost.join(", "))}. ${blank.some((t) => t[0] === "3") ? "3학년에 열릴 수도 있으니 학교에 확인하세요." : "온라인학교 등으로 들을 수 있는지 학교에 물어보세요."}`,
    blank.length && `${say(blank)}는 선택 그룹이 없거나 꺼 두어서 ${blank.some((t) => t[0] === "3") ? "고를 수 있는지 알 수 없어요" : "시간표만 봤어요"}.`].filter(Boolean);
  return [[`우리 학교${now ? " 편제표" : ""}에서 고를 수 있는 학기`, 0, !rest.length ? "<p>관련 과목을 모두 담았어요.</p>" : `<p class="base">${basis}</p>${rows.length ? `<ul class="spots">${rows.join("")}</ul>` : "<p>아직 담지 않은 관련 과목을 찾지 못했어요.</p>"}`],
    ["순서, 선택 그룹, 학점에서 주의할 점", 0, notes.length ? `<ul class="cares">${notes.map((x) => `<li>${x}</li>`).join("")}</ul>` : "<p>지금 계획에서 찾은 것은 없어요. 신청하기 전에 편제표를 다시 확인하세요.</p>"]];
}

/** 희망 학과를 바꾸기 전에 무엇이 달라지는지 보여 주고 한 번 더 묻습니다 */
function askMove(name) {
  const h = holding(), moved = moveUniv(name), all = E.TERMS.flatMap((t) => st.parked[t]?.auto || []).length, d = $("#detail");
  const rows = [h.own.length && `직접 고른 ${h.own.length}과목은 그대로 있어요.`, h.auto.length && `${st.dept ? `${esc(st.dept)} ` : ""}추천으로 담은 ${h.auto.length}과목은 계획에서 빠져요: ${esc(h.auto.join(", "))}. 바꾼 뒤에 "추천대로 담기"를 누르면 새로 담을 수 있어요.`, all && "꺼 둔 학기에 추천으로 담은 과목도 빠져요.",
    moved?.swapped.length && `견주어 볼 대학이 바뀌어요: ${moved.swapped.map(([a, b]) => `${esc(a)} → ${esc(b)}`).join(", ")}`, moved?.dropped.length && `견주어 볼 대학에서 빠져요: ${esc(moved.dropped.join(", "))}`, st.targets.length && !moved?.swapped.length && !moved?.dropped.length && "견주어 볼 대학은 그대로예요."].filter(Boolean);
  if (!rows.length) rows.push("담은 과목과 고른 대학이 없어서 희망 학과만 바뀌어요.");
  d.innerHTML = `<h3 id="d-title" tabindex="-1">희망 학과를 ${st.dept ? "바꿀까요" : "정할까요"}?</h3><p class="lead"><b>${st.dept ? `${esc(st.dept)} → ` : ""}${esc(name)}</b></p><ul class="cares">${rows.map((x) => `<li>${x}</li>`).join("")}</ul>
    <div class="acts"><button type="button" class="btn main" data-movego="${esc(name)}">${st.dept ? "바꾸기" : "정하기"}</button><button type="button" class="btn" data-career="${esc(name)}">그대로 두기</button></div>`;
  d.scrollTop = 0;
  $("#d-title").focus({ preventScroll: true });
}

function info(name, from = "") {
  const s = model.byName.get(name), t = offer.terms(name);
  const noRank = ["체육", "예술", "교양"].includes(s.group) || (["사회", "과학"].includes(s.group) && s.type === "융합");
  const link = (list) => list.map((n) => (model.byName.has(n) ? `<button type="button" class="link" data-info="${esc(n)}"${from ? ` data-from="${esc(from)}"` : ""}>${esc(n)}</button>` : esc(n))).join(", ");
  const why = E.recommend(model, { offer, dept, targets: chosen, rules: st.rules }).find((r) => r.name === name)?.reasons;
  const place = E.TERMS.find((x) => st.plan[x].includes(name)), fixed = E.TERMS.filter((x) => E.fixedIn(st.rules, x).includes(name)), learned = E.learned(st.rules).includes(name), first = !learned && E.learned(st.rules, offer).includes(name);
  const inRule = E.TERMS.filter((x) => typeof E.groupOf(st.rules[x], name) === "number");
  const here = [
    learned && "1학년에 배우는 과목이에요.",
    first && `${model.year}학년도 1학년이 모두 배우는 과목이에요.`,
    fixed.length && `${say(fixed)}에 모두 듣는 과목이에요.`,
    inRule.length && `${say(inRule)} 선택 그룹에 있어요.`,
    t.length ? `${say(t)} 시간표에 있어요.` : [...fixed, ...inRule].some((x) => x[0] === "2") && !s.extra && !offer.missing.length && `${model.year}학년도 2학년 시간표에는 보이지 않았어요.`,
  ].filter(Boolean);
  const nowhere = E.likelyTaken(model, offer, name) ? "2학년 시간표에 없어요. 1학년에 배우는 학교일 수 있으니 확인해 주세요."
    : ["3-1", "3-2"].every((x) => st.rules[x]) ? "2학년 시간표와 3학년 그룹에서 찾지 못했어요. 열리는지 학교에 확인해 주세요." : "2학년 시간표에서 찾지 못했어요. 3학년에 열리는지 학교에 확인해 주세요.";
  // 안내서에 없거나 일부 학교만 여는 과목은 어떤 학교가 여는지 함께 적습니다
  const seen = s.extra || s.adv ? E.openedBy(model, name) : [], plan = s.extra || s.adv ? E.plannedBy(model, plans, name) : { n: 0 };
  const who = [seen.length && `전국 2학년 시간표에서 ${seen.reduce((a, [, n]) => a + n, 0)}곳: ${seen.map(([type, n]) => `${type} ${n}`).join(", ")}`,
    plan.n && `편제표가 있는 학교 ${plan.of.toLocaleString()}곳 중 ${plan.n}곳 (${plan.grades.map((y) => `${y}학년`).join("·")})`].filter(Boolean);
  // 앞뒤 과목. 꼭 지켜야 하는 순서와 보통의 순서를 나누고, 전국 편제표에서 실제로 먼저 여는 비율을 함께 적습니다
  const need = model.needs(name, offer), usual = model.before(name).filter((n) => !need.includes(n)), next = model.after(name).filter((n) => model.needs(n, offer).includes(name)), free = model.after(name).filter((n) => !next.includes(n));
  const rate = (p) => { const { n, first } = E.orderRate(model, plans, p, name); return n < 30 ? "" : `전국 편제표에서 이 과목을 여는 학교의 ${Math.round((100 * first) / n)}%가 먼저 열어요.`; };
  const office = model.office(need[0] || usual[0], name), join = (...x) => x.filter(Boolean).join(" "); // office: 이 순서를 위계로 정한 교육청이 한 곳뿐일 때
  const rows = [
    ["구분", s.extra ? "선택 과목 안내서에 없는 과목" : `${s.group} · ${typeTag(s)}`],
    ["우리 학교", here.join("<br>") || nowhere],
    (s.extra || s.adv) && ["여는 학교", who.map(esc).join("<br>") || "전국 2학년 시간표와 학교 편제표에서 찾지 못했어요."],
    !s.extra && ["성적", s.adv ? "고급 과목이라 학교에 확인해 주세요" : s.group === "교양" ? "이수 여부만 적어요 (석차등급 없음)" : noRank ? "성취도로 평가해요 (석차등급 없음)" : "성취도와 석차등급(5등급)을 함께 적어요"],
    need.length && ["먼저", `${link(need)}<small>${need.some((n) => E.COMMON.includes(n)) ? "1학년 공통 과목이에요." : join("먼저 배워야 하는 과목이에요.", office && `${office}교육청이 선이수 필수 과목으로 정했어요.`, rate(need[0]))}</small>`],
    usual.length && ["먼저", `${link(usual)}<small>${join("보통 먼저 배우지만, 배우지 않아도 고를 수 있어요.", rate(usual[0]), office && `${office}교육청은 먼저 배워야 하는 과목으로 정했으니, 우리 학교는 어떤지 확인해 보세요.`)}</small>`],
    next.length && ["다음", `${link(next)}<small>이 과목을 배워야 들을 수 있어요.</small>`],
    free.length && ["이어서", `${link(free)}<small>보통 이어서 배우지만, 먼저 골라도 돼요.</small>`],
    why && ["추천 이유", why.map(esc).join("<br>")],
    ["자세히", s.extra ? "전문 교과이거나 학교가 따로 만든 과목일 수 있어요. 무엇을 배우는지는 학교에 물어보세요." : s.adv ? "과학 계열 고급 과목이라 어려울 수 있어요. 신청하기 전에 선생님과 상의해 보세요. 선택 과목 안내서에는 나오지 않아요." : `선택 과목 안내서 ${esc(s.page)}쪽`],
  ].filter(Boolean);
  // 그룹에 넣은 학기가 있으면 그 학기, 없으면 시간표에 있는 학기, 둘 다 없으면 아직 그룹을 넣지 않은 3학년 학기
  const ready = active().filter((x) => inRule.includes(x)), listed = t.filter((x) => active().includes(x));
  const may = first ? [] : ready.length ? ready : listed.length ? listed : t.length ? [] : active().filter((x) => x[0] === "3" && !st.rules[x]);
  const spots = may.filter((x) => x[0] !== "3" || !wall(name, x)), missed = !place && may.map((x) => wall(name, x)).find(Boolean);
  if (missed) rows.push(["순서", `먼저 배워야 하는 ${esc(E.josa(missed, "을/를"))} 앞 학기에 고르지 않았어요.${spots.length ? "" : " 그래서 담을 수 없어요."}`]);
  const d = $("#detail");
  d.className = "";
  d.innerHTML = `<h3 id="d-title" data-about="${esc(name)}">${esc(name)}</h3>${s.about ? `<p class="about">${esc(s.about)}</p>` : ""}<dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>
    <div class="acts">${learned ? `<button type="button" class="btn" data-learned="${esc(name)}">1학년에 배우는 과목에서 빼기</button>` : fixed.length ? `<button type="button" class="btn" data-unfix="${esc(name)}">모두 듣는 과목에서 빼기</button>` : place ? `<button type="button" class="btn" data-toggle="${esc(name)}" data-term="${place}">계획에서 빼기</button>`
      : spots.map((x) => `<button type="button" class="btn main" data-toggle="${esc(name)}" data-term="${x}">${E.TERM_LABEL[x]}에 담기</button>`).join("")}<button type="button" class="btn" data-asksubject="${esc(name)}">챗봇에게 묻기</button>${from ? `<button type="button" class="btn" data-career="${esc(from)}">${esc(from)}로 돌아가기</button>` : ""}<button type="button" class="btn quiet" data-close>닫기</button></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; // 다른 과목의 설명으로 넘어가면 처음부터 보입니다
}

// ---------- 선택 그룹 만들기 ----------
// draft = { t, rule, base: 시간표에 있거나 직접 넣은 과목, lists: 시간표가 없는 학기에 보여 줄 과목, past: 앞 학기에 고른 과목, gone: 그 가운데 목록에서 뺀 과목, sel: 눌러서 고른 과목, tried: 저장을 눌러 봤는지 }
const MUST = "모두 듣는 학교가 많은 과목";
const subjectOrder = (a, b) => model.rank(a) - model.rank(b);

function openRule(t) {
  const copy = st.rules[t] ? null : draftOf(t), now = st.rules[t] || copy || { n: [null], set: {} };
  const recs = E.recommend(model, { offer, dept, targets: chosen, rules: st.rules });
  // 1학년과 3학년은 시간표가 없습니다. 넣을 만한 과목은 학교 과목과 섞이지 않게 따로 둡니다
  const base = t[0] !== "2" ? [] : [...(t === "2-1" ? offer.s1 : offer.s2)], blind = t[0] === "3" || (t[0] === "2" && offer.missing.includes(+t[2]));
  const past = t[0] === "1" ? new Set() : new Set([...E.takenBefore(st.plan, st.rules, t, offer), ...model.ref.subjects.map((s) => s.name).filter((n) => E.likelyTaken(model, offer, n))]);
  const unseen = recs.filter((r) => r.score >= 3 && !r.terms.length);
  const hint = new Set(t[0] === "1" ? [...model.ref.subjects.filter((x) => E.likelyTaken(model, offer, x.name)).map((x) => x.name), ...unseen.filter((r) => r.subject.type === "일반" && !["국어", "수학", "영어", "사회", "과학"].includes(r.subject.group)).map((r) => r.name)].filter((n) => !E.TERMS.some((x) => x !== t && E.groupOf(st.rules[x], n) !== null)) : []);
  // 이름을 칠 때 뜨는 목록. 과목을 누를 때마다 다시 만들지 않게 창 밖에 둡니다
  if (!$("#allsubjects")) document.body.append(Object.assign(document.createElement("datalist"), { id: "allsubjects" }));
  $("#allsubjects").innerHTML = "";
  draft = { t, rule: { n: [...now.n], set: { ...now.set } }, base: [...new Set([...base.filter((n) => !past.has(n)), ...st.plan[t]])], hint, lists: blind ? listsFor(t, past) : null, past, gone: base.filter((n) => past.has(n) && !now.set[n]), sel: new Set(), tried: !!copy, last: null, said: "", copy: copy?.from };
  drawRule();
  // 처음 한 번은 전국 시간표를 세느라 조금 걸리므로, 창을 먼저 띄우고 채웁니다
  setTimeout(() => { if (offer) $("#allsubjects").innerHTML = E.suggestable(model, offer, plans, t[0] === "1").map((n) => `<option value="${esc(n)}">`).join(""); });
}

/** 시간표가 없는 학기에 보여 줄 과목. 앞 학기에 고른 과목은 빼고, 다른 학기에 여는 과목(other)과
 *  앞 과목을 고르지 않아 들을 수 없는 과목(stuck)은 따로 접어 둡니다 */
function listsFor(t, past) {
  const { must, usual, rare, hard } = E.usualSubjects(model, t), rules = { ...st.rules, ...shelved().rules }, stuck = new Map();
  const other = new Map(model.all.filter((s) => s.type !== "공통").map((s) => [s.name, E.elsewhere(offer, rules, s.name, t)]).filter(([n, at]) => at.length && !past.has(n)));
  const fresh = (list) => list.filter((n) => !past.has(n) && !other.has(n));
  const free = (list) => fresh(list).filter((n) => { const need = wall(n, t); if (need) stuck.set(n, need); return !need; });
  // 우리 학교에서 열지 않는 외국어의 회화·심화 과목은 드문 과목으로 봅니다
  const known = (n) => past.has(n) || offer.has(n) || grouped(n), far = (n) => model.byName.get(n).group === "제2외국어/한문" && model.before(n).some((p) => model.byName.has(p) && !known(p));
  const first = free(must), often = free(usual), top = free(hard);
  return { must: first, usual: often.filter((n) => !far(n)), hard: top, rare: [...often.filter(far), ...fresh(rare).filter((n) => !wall(n, t))], other, stuck, gone: [...new Set([...must, ...usual, ...offer.all])].filter((n) => past.has(n) && model.byName.get(n).type !== "공통") };
}

function drawRule(focus) {
  const { t, rule, sel } = draft, d = $("#detail");
  const names = [...new Set([...draft.base, ...Object.keys(rule.set)])].sort(subjectOrder), free = names.filter((n) => E.groupOf(rule, n) === null);
  rule.n = rule.n.map((n, g) => (n > E.members(rule, g).length ? null : n)); // 과목이 줄어 고를 수 없게 된 수는 지웁니다
  const bad = draft.tried ? E.checkRule(rule) : [];
  const kindOf = (n) => model.byName.get(n).group;
  const lists = draft.lists, shown = (list) => list.filter((n) => !names.includes(n)), may = new Set(lists ? [...lists.must, ...lists.usual, ...lists.hard, ...lists.rare, ...lists.other.keys()].filter((n) => !names.includes(n)) : []); // 우리 학교 과목인지 아직 모르는 것은 점선으로
  const when = (n) => { const at = lists?.other.get(n); return at ? `<small>${termsText(at)}</small>` : ""; }; // 다른 학기에 여는 과목이면 그 학기를 함께 적습니다
  const chip = (n) => `<button type="button" class="chip${sel.has(n) ? " sel" : ""}${may.has(n) ? " may" : ""}" style="--c:${color(kindOf(n))}" data-chip="${esc(n)}" data-f="c|${esc(n)}" aria-pressed="${sel.has(n)}">${esc(n)}${when(n)}</button>`;
  const shut = ([n, need]) => `<span class="chip no" style="--c:${color(kindOf(n))}"><span>${esc(n)}</span><small>${esc(need)} 먼저</small></span>`; // 앞 과목을 고르지 않아 넣을 수 없음
  const guess = [...draft.hint].filter((n) => !names.includes(n)).sort(subjectOrder);
  const maybe = guess.length ? `<div class="kind guess"><div class="kindhead"><b>${t[0] === "1" ? "1학년에 배울 만한 과목" : dept ? `${esc(dept.name)} 관련 과목` : "관련 과목"}</b></div><p>우리 학교 과목이 아닐 수 있어요. 편제표에 있는 것만 그룹에 넣으세요.</p><div class="chips">${guess.map(chip).join("")}</div></div>` : "";
  const hard = lists ? shown(lists.hard) : t[0] === "1" ? [] : advanced((n) => names.includes(n) || draft.hint.has(n) || E.elsewhere(offer, st.rules, n, t).length);
  const extra = hard.length ? `<details class="kind guess" data-more="adv"${opened.has("adv") ? " open" : ""}><summary><b>고급 과목 더보기</b> ${hard.length}개</summary><p>일부 학교에서만 열려요. 우리 학교 편제표에 있는 것만 넣으세요.</p><div class="chips">${hard.map(chip).join("")}</div></details>` : "";
  const first = lists ? shown(lists.must) : [], parts = [...(first.length ? [[MUST, first]] : []), ...E.GROUPS.map((k) => [k, [...free, ...(lists ? shown(lists.usual) : [])].filter((n) => kindOf(n) === k)])].filter(([, list]) => list.length);
  const fold = (key, title, text, inside) => `<details class="kind guess" data-more="${key}"${opened.has(key) ? " open" : ""}><summary><b>${title}</b> ${inside.length}개</summary><p>${text}</p><div class="chips">${inside.join("")}</div></details>`;
  const again = lists ? shown([...lists.other.keys()]).sort(subjectOrder) : [];
  const others = !lists ? "" : `${again.length ? fold("other", "다른 학기에 여는 과목 더보기", "같은 과목을 두 학기에 여는 학교는 드물어요. 이 학기 편제표에도 있는 것만 넣으세요.", again.map((n) => { const need = t[0] === "3" && wall(n, t); return need ? shut([n, need]) : chip(n); })) : ""}${shown(lists.rare).length ? fold("rare", `${t[0]}학년에 드문 과목 더보기`, "여는 학교가 거의 없어요. 우리 학교 편제표에 있는 것만 넣으세요.", shown(lists.rare).map(chip)) : ""}${lists.stuck.size ? fold("wall", WALL, "앞 학기에서 앞 과목을 고르면 넣을 수 있어요.", [...lists.stuck].filter(([n]) => !names.includes(n)).map(shut)) : ""}`;
  const gone = (lists ? lists.gone : draft.gone).filter((n) => !names.includes(n)), taken = !gone.length ? "" : gone.length < 5 ? `<p class="lede">앞에서 배우는 과목은 뺐어요: ${gone.map(esc).join(", ")}</p>` : `<details class="kind guess" data-more="gone"${opened.has("gone") ? " open" : ""}><summary><b>앞에서 배우는 과목이라 뺀 것</b> ${gone.length}개</summary><p>${gone.map(esc).join(", ")}</p></details>`;
  const jump = lists && parts.length > 4 ? `<nav class="jump" aria-label="교과로 이동">${parts.map(([k]) => `<button type="button" data-jump="${k}">${{ [MUST]: "모두 듣는", "기술·가정/정보": "기술·정보", "제2외국어/한문": "외국어·한문" }[k] || k}</button>`).join("")}<button type="button" data-jump="add">직접 입력</button></nav>` : "";
  const tray = parts.map(([k, list]) => {
    return `<div class="kind" data-part="${k}" style="--c:${k === MUST ? "var(--ink)" : color(k)}"><div class="kindhead"><b>${k}</b>${list.length > 1 ? `<button type="button" class="link" data-kind="${k}" data-f="k|${k}">${list.every((n) => sel.has(n)) ? "모두 해제" : `${list.length}개 모두 고르기`}</button>` : ""}</div><div class="chips">${list.map(chip).join("")}</div></div>`;
  }).join("");
  const groups = rule.n.map((n, g) => {
    const list = names.filter((x) => rule.set[x] === g), L = E.LETTERS[g], kinds = [...new Set(list.map(kindOf))];
    const title = kinds.length === 1 ? kinds[0] : list.length ? "여러 교과" : "새 그룹";
    const nums = list.length ? `<div class="howmany" role="group" aria-label="${L}그룹에서 고르는 과목 수"><span>${list.length}과목 중 몇 과목을 고르나요?</span><div>${list.slice(0, 12).map((_, i) => `<button type="button" data-num="${g}|${i + 1}" data-f="n${g}${i ? `-${i + 1}` : ""}" aria-pressed="${n === i + 1}" aria-label="${i + 1}과목">${i + 1}</button>`).join("")}</div></div>` : "";
    return `<section class="zone${bad[g] ? " wrong" : ""}${n ? " ready" : ""}" data-drop="${g}"><header><i class="sign" aria-hidden="true">${L}</i><h4>${title}${n ? `<small>${list.length}과목 중 ${n}과목 선택</small>` : ""}</h4><button type="button" class="link" data-delgroup="${g}" aria-label="${L}그룹 삭제">삭제</button></header>
      ${list.length ? `<div class="chips">${list.map(chip).join("")}</div>` : `<p class="drophere">과목을 여기에 놓으세요</p>`}${nums}${bad[g] ? `<p class="err" role="alert">${bad[g]}</p>` : ""}</section>`;
  }).join("");
  const must = names.filter((x) => rule.set[x] === "fix");
  const bare = t[0] !== "2" || !!lists; // 시간표가 없는 학기
  const adder = `<div class="adder" data-part="add"><label for="addtext">${lists ? "이름으로 찾거나 편제표 붙여넣기" : bare ? `편제표에 있는 ${t[0]}학년 과목 넣기` : "목록에 없는 과목 넣기"}</label><div><input id="addtext" type="text" list="allsubjects" autocomplete="off" placeholder="과목 이름 입력 또는 편제표 붙여넣기" data-f="add"><button type="button" class="btn small" data-addtext>추가</button></div>${draft.said ? `<p role="status">${esc(draft.said)}</p>` : ""}</div>`;
  // 과목을 고를 때 카드 자리가 밀리지 않도록, 옮기기 버튼은 아래 한 줄에만 둡니다
  const to = (key, label) => `<button type="button" class="put" data-put="${key}" data-f="p${key}">${label}</button>`;
  const bar = sel.size ? `<b>${sel.size}과목을 어디로 옮길까요?</b>${rule.n.map((_, g) => to(g, `${E.LETTERS[g]}그룹`)).join("")}${rule.n.length < E.MAX_GROUPS ? to("new", "새 그룹") : ""}${to("fix", "모두 듣는 과목")}${[...sel].some((n) => E.groupOf(rule, n) !== null) ? to("free", "그룹에서 빼기") : ""}`
    : draft.last ? `<span class="did" role="status">${esc(draft.last.text)}</span><button type="button" class="put" data-undo data-f="undo">되돌리기</button>`
    : `<span>${matchMedia("(pointer: coarse)").matches ? "과목을 길게 눌러 끌거나, 눌러서 고른 뒤 옮기세요." : "과목을 끌어 놓거나, 눌러서 고른 뒤 한꺼번에 옮기세요."}</span>`;
  const panes = [".tray", ".zones", ".movebar"], tops = panes.map((x) => $(x, d)?.scrollTop || 0), left = $(".movebar", d)?.scrollLeft || 0;
  d.className = "wide";
  d.innerHTML = `<div class="dhead"><h3 id="d-title">${E.TERM_LABEL[t]} 선택 그룹</h3><button type="button" class="x" data-close aria-label="저장하지 않고 닫기">✕</button></div>
    <div class="edit"><section class="tray${lists ? " long" : ""}" data-drop="free"><header><h4>과목 ${free.length ? `<small>${free.length}개 남음</small>` : lists ? `<small>우리 학교 편제표에 있는 것만 넣으세요</small>` : ""}</h4>${free.length > 1 ? `<button type="button" class="btn small" data-split data-f="split">교과별로 묶기</button>` : ""}</header>
      ${bare && !lists ? adder : ""}${jump}${tray || (bare ? "" : `<p class="drophere">${names.length ? "모두 나눴어요" : "아래에서 과목을 추가해 주세요"}</p>`)}${maybe}${extra}${others}${taken}${bare && !lists ? "" : adder}${lists ? `<p class="lede">과목은 편제표가 있는 ${model.ref.sampled[t].toLocaleString()}개 학교가 ${E.TERM_LABEL[t]}에 많이 여는 순서예요.</p>` : ""}</section>
    <div class="zones">${draft.copy ? `<p class="lede">${esc(draft.copy.text)} 원본에 적힌 대로 옮겨 두었으니, 원본과 견주어 고친 뒤 저장해 주세요. ${original(draft.copy.year)}</p>` : ""}${groups}${rule.n.length < E.MAX_GROUPS ? `<button type="button" class="zone new" data-addgroup data-drop="new" data-f="g+">+ 새 그룹 만들기</button>` : ""}
      <section class="zone must-zone" data-drop="fix"><header><h4>모두 듣는 과목<small>고르지 않고 다 같이 들어요</small></h4></header>${must.length ? `<div class="chips">${must.map(chip).join("")}</div>` : `<p class="drophere">문학처럼 지정된 과목을 놓으세요</p>`}</section></div></div>
    <div class="dfoot"><div class="movebar${sel.size ? " on" : ""}">${bar}</div><div class="acts">${st.rules[t] ? `<button type="button" class="btn quiet" data-norule>이 학기 그룹 지우기</button>` : ""}<button type="button" class="btn main" data-saverule data-f="save">저장</button></div></div>`;
  if (!d.open) d.showModal();
  panes.forEach((x, i) => { $(x, d).scrollTop = tops[i]; });
  if (sel.size) $(".movebar", d).scrollLeft = left;
  if (focus) (d.querySelector(`[data-f="${CSS.escape(focus)}"]`) || $("[data-saverule]", d)).focus({ preventScroll: true });
}

/** 방금 무엇이 바뀌었는지 보여 주고 되돌릴 수 있게, 바꾸기 전 상태를 적어 둡니다. */
function remember(text) {
  draft.last = { text, rule: { n: [...draft.rule.n], set: { ...draft.rule.set } } };
}

/** 이름을 치거나 편제표를 붙여넣어 과목 추가 */
function addSubjects(pasted = false) {
  const { found, missed } = E.findSubjects(model, $("#addtext").value, draft.t[0] === "1"), { rule, lists, past } = draft;
  const read = found.filter((n) => !draft.base.includes(n) && E.groupOf(rule, n) === null);
  // 3년 편제표를 통째로 붙여넣으면 다른 학기 과목까지 읽히므로 빼고 알려 줍니다. 직접 친 이름은 뜻이 분명하므로 그대로 넣습니다
  const apart = lists && pasted ? read.filter((n) => past.has(n) || lists.other.has(n)) : [], fresh = read.filter((n) => !apart.includes(n));
  draft.base.push(...fresh);
  if (fresh.length === 1) draft.sel.add(fresh[0]); // 하나만 넣었으면 바로 옮길 수 있게 골라 둡니다
  const lost = missed.length && missed.length <= 5 ? ` 못 찾은 이름: ${missed.join(", ")}` : "";
  draft.said = fresh.length ? `${fresh.length}과목을 넣었어요.${lost}` : apart.length ? "새로 넣은 과목이 없어요." : found.length ? "이미 있는 과목이에요." : "찾은 과목이 없어요. 과목 이름을 다시 확인해 주세요.";
  if (apart.length) draft.said += ` 다른 학기 과목 ${apart.length}개는 넣지 않았어요: ${apart.slice(0, 3).join(", ")}${apart.length > 3 ? " 등" : ""}. 이 학기에도 열리면 "다른 학기에 여는 과목"에서 넣으세요.`;
  const twice = fresh.filter((n) => lists?.other.has(n));
  if (twice.length) draft.said += ` ${E.josa(twice.join(", "), "은/는")} ${twice.length > 1 ? "다른 학기" : termsText(lists.other.get(twice[0]))}에 여는 과목이에요. 이 학기 편제표에도 있는지 확인하세요.`;
  const closed = draft.t[0] === "3" ? fresh.filter((n) => wall(n, draft.t)) : [];
  if (closed.length) draft.said += ` ${E.josa(closed.join(", "), "은/는")} 앞 과목을 고르지 않아서, 그룹에는 넣을 수 있지만 내 계획에는 담을 수 없어요.`;
  drawRule("add");
}

function moveTo(names, to, quiet) {
  const { rule } = draft;
  if (!quiet) {
    const list = names.length > 2 ? `${names[0]} 외 ${names.length - 1}과목` : names.join(", ");
    remember(`${list}: ${to === "free" ? "그룹에서 뺐어요" : to === "fix" ? "모두 듣는 과목에 넣었어요" : to === "new" ? "새 그룹에 넣었어요" : `${E.LETTERS[to]}그룹에 넣었어요`}`);
  }
  if (to === "new") {
    if (rule.n.length >= E.MAX_GROUPS) return;
    to = rule.n.push(null) - 1;
  }
  for (const n of names) {
    if (to === "free") { delete rule.set[n]; if (!draft.base.includes(n) && !draft.hint.has(n) && !model.byName.get(n).adv && !(draft.lists && Object.values(draft.lists).some((x) => (x.has ? x.has(n) : x.includes(n))))) draft.base.push(n); }
    else rule.set[n] = to === "fix" ? "fix" : +to;
  }
  draft.sel.clear();
}

function dropGroup(g) {
  const { rule } = draft;
  moveTo(E.members(rule, g), "free", true);
  rule.n.splice(g, 1);
  for (const [k, v] of Object.entries(rule.set)) if (v !== "fix" && v > g) rule.set[k] = v - 1;
}

// 교과가 같은 과목끼리 새 그룹으로 묶습니다. 몇 과목을 고르는지는 비워 둡니다.
function splitByKind() {
  const { rule, base } = draft;
  for (const kind of E.GROUPS) {
    const list = base.filter((n) => E.groupOf(rule, n) === null && model.byName.get(n).group === kind);
    if (list.length < 2) continue;
    const empty = rule.n.findIndex((_, g) => !E.members(rule, g).length);
    if (empty < 0 && rule.n.length >= E.MAX_GROUPS) break;
    moveTo(list, empty < 0 ? "new" : empty, true);
  }
}

function saveRule() {
  const { t, rule } = draft;
  // 손대지 않은 빈 그룹은 버립니다
  for (let g = rule.n.length - 1; g >= 0; g--) if (rule.n[g] === null && !E.members(rule, g).length) dropGroup(g);
  draft.tried = true;
  const wrong = E.checkRule(rule).findIndex(Boolean);
  if (wrong >= 0) return drawRule(`n${wrong}`);
  if (!Object.keys(rule.set).length) { rule.n = [null]; return drawRule("n0"); }
  st.rules[t] = rule;
  applyRules();
}

/** had: 켜 둔 학기에 추천으로 담은 과목이 있었는지. 있었으면 바뀐 그룹에 맞춰 다시 담고, 없었으면 새로 담지 않습니다 */
function applyRules(had = st.auto.length) {
  delete st.example;
  st.plan = E.dropAuto(st.plan, E.TERMS.flatMap((x) => E.fixedIn(st.rules, x)));
  if (had) { settle(); fill(); }
  else { // 다시 켜진 학기에 남아 있던 추천은 새 그룹에 있는 것만 둡니다
    st.plan = E.dropAuto(st.plan, st.auto.filter((n) => E.TERMS.some((t) => st.rules[t] && st.plan[t].includes(n) && E.groupOf(st.rules[t], n) === null)));
    st.auto = st.auto.filter((n) => E.planned(st.plan).has(n));
  }
  $("#detail").close();
  keepRules();
  sync();
}

// ---------- 챗봇에게 묻기 ----------
/** name: 과목 하나를 물어볼 때. 없으면 지금 계획을 묻습니다 */
function openAsk(name = "") {
  const text = name ? E.askSubject(model, { offer, dept, name }) : E.askText(model, { offer, dept, targets: chosen, plan: st.plan, rules: st.rules, terms: active(), example: st.example, from: planName(), note: now?.note, credit: credit()?.rows ? credit() : null }), d = $("#detail");
  d.className = "talk";
  d.innerHTML = `<h3 id="d-title">챗봇에게 물어볼 내용</h3><p class="lead">${name ? `${esc(E.josa(name, "이/가"))} 어떤 과목인지 묻는 글이에요.` : "지금 계획을 질문으로 정리했어요."} 복사해서 챗봇 대화창에 붙여넣으세요. 궁금한 점은 고쳐 써도 돼요.</p>
    <textarea id="asktext" spellcheck="false" aria-label="챗봇에 붙여넣을 질문">${esc(text)}</textarea>
    <p class="must" id="askstate" role="status">붙여넣은 글은 챗봇 서버로 보내져요. 이름이나 연락처는 적지 마세요.</p>
    <div class="acts"><a class="btn main" href="${BOT}" target="_blank" rel="noopener" data-askgo autofocus>복사하고 챗봇 열기</a>${name ? `<button type="button" class="btn" data-info="${esc(name)}">과목 설명으로</button>` : ""}<button type="button" class="btn quiet" data-close>닫기</button></div>`;
  if (d.open) $("[data-askgo]", d).focus(); else d.showModal();
}

/** 새 창이 열리면 이 화면은 초점을 잃어 클립보드 API가 실패할 수 있습니다. 그래서 누르는 순간 바로 끝나는 방식으로 복사합니다. */
function copyAsk(e, link) {
  const box = $("#asktext"), say = $("#askstate");
  box.focus();
  box.setSelectionRange(0, box.value.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* 복사를 막은 브라우저 */ }
  if (ok) {
    link.focus();
    say.textContent = "복사했어요. 챗봇 대화창에 붙여넣으세요.";
  } else {
    e.preventDefault(); // 글이 골라진 채로 두고, 직접 복사한 뒤 다시 누르면 챗봇이 열립니다
    delete link.dataset.askgo;
    link.textContent = "챗봇 열기";
    say.textContent = "자동으로 복사하지 못했어요. 위 글을 직접 복사한 뒤 챗봇을 열어 주세요.";
  }
}

// ---------- 그룹 공유 ----------
const summary = (rules) => (E.learned(rules).length ? `<dt>1학년</dt><dd>배우는 과목: ${E.learned(rules).sort(subjectOrder).map(esc).join(", ")}</dd>` : "") + E.TERMS.filter((t) => rules[t]).map((t) => {
  const r = rules[t], fixed = E.fixedIn(rules, t).length;
  const list = r.n.map((n, g) => `${E.groupName(model, r, g)} ${E.members(r, g).length}과목 중 ${n}과목`);
  if (fixed) list.unshift(`모두 듣는 과목 ${fixed}개`);
  return `<dt>${E.TERM_LABEL[t]}</dt><dd>${list.map(esc).join("<br>")}</dd>`;
}).join("");

function openShare() {
  const [year, other] = planYears(), sure = year && !other ? year : ""; // 어느 해인지 알 때만 함께 보냅니다
  const url = `${location.origin}${location.pathname}#g=${E.encodeShare(st.school, st.rules, sure)}`, d = $("#detail");
  d.className = "";
  d.innerHTML = `<h3 id="d-title" tabindex="-1" autofocus>선택 그룹 공유</h3><p class="lead">${esc(offer.name)}의 선택 그룹${sure ? `과 입학 연도(${sure}년)` : ""}만 담긴 링크예요. 희망 학과와 고른 과목은 들어가지 않아요.</p>
    <dl>${summary(st.rules)}</dl><input id="sharelink" class="linkbox" type="text" readonly value="${esc(url)}" aria-label="공유 링크">
    <div class="acts"><button type="button" class="btn main" data-sharecopy>링크 복사</button>${navigator.share ? `<button type="button" class="btn" data-sharesend>다른 앱으로 보내기</button>` : ""}<button type="button" class="btn quiet" data-close>닫기</button></div>`;
  d.showModal();
}

/** 공유 링크(#g=...)를 열었을 때. 바로 덮어쓰지 않고 무엇이 바뀌는지 먼저 보여 줍니다. */
function receive(text) {
  incoming = E.decodeShare(model, text);
  const d = $("#detail");
  d.className = "";
  if (!incoming) {
    d.innerHTML = `<h3 id="d-title">그룹을 불러올 수 없어요</h3><p class="lead">링크가 중간에 잘렸거나 잘못됐어요. 보낸 사람에게 링크를 다시 받아 주세요.</p><div class="acts"><button type="button" class="btn main" data-close>닫기</button></div>`;
  } else {
    const { school, rules, year } = incoming, same = st.school === school[3], own = same ? st : E.decodeState(savedRules()[school[3]] || "", model);
    // 꺼 둔 학기에 치워 둔 그룹도, 같은 학기의 그룹을 받으면 바뀝니다
    const old = (t) => own.rules[t] || ((rules[t] || !same) && own.parked[t]?.rule), gone = ["1", ...E.TERMS].filter((t) => old(t) && !E.sameRule(old(t), rules[t]));
    const lose = [];
    if (gone.length) lose.push(`이 학교에 만들어 둔 내 그룹(${say(gone)})`);
    if (!same && E.planned(st.plan).size) lose.push(`지금 보던 ${offer ? `${offer.name} ` : ""}과목 계획`);
    d.innerHTML = `<h3 id="d-title" tabindex="-1" autofocus>${esc(school[0])} 선택 그룹</h3><p class="lead">친구가 공유한 ${year ? `${year}년 입학생의 ` : ""}그룹이에요. 편제표는 입학 연도마다 다를 수 있으니, 우리 학년 것이 맞는지 확인하세요.</p>
      <dl>${summary(rules)}</dl>${incoming.lost ? `<p class="warnline">지금 자료에 없는 과목 ${incoming.lost}개는 빠져요. 불러온 뒤 편제표를 보고 넣어 주세요.</p>` : ""}${lose.length ? `<p class="warnline">불러오면 ${esc(lose.join("과 "))}이 바뀌어요.</p>` : ""}
      <div class="acts"><button type="button" class="btn main" data-import>그룹 불러오기</button><button type="button" class="btn quiet" data-close>닫기</button></div>`;
  }
  if (!d.open) d.showModal();
}

function importRules() {
  const { school, rules, third, lost, year } = incoming;
  if (st.school !== school[3]) {
    Object.assign(st, { school: school[3], plan: emptyPlan(), auto: [], off: [...E.DEFAULT_OFF], parked: {} });
    opened.clear();
    $("#q-school").value = school[0];
  }
  const had = st.auto.length;
  st.rules = rules;
  if (year) st.year = year; else delete st.year; // 예전 링크에는 연도가 없어서, 어느 해 편제표인지 새로 알아봅니다
  for (const t of st.off) if (rules[t]) wake(t);
  offer = E.schoolOffer(model, school, st.off);
  incoming = null;
  notice = { got: true, third, lost };
  applyRules(had);
}

// 끌어서 옮기기: 마우스는 바로, 손가락은 길게 눌렀을 때 시작합니다. (짧게 밀면 화면이 스크롤됩니다)
let drag = null, justDragged = false;
function startDrag() {
  if (drag.ghost) return;
  clearTimeout(drag.timer);
  const { chip, x, y } = drag, name = chip.dataset.chip;
  drag.names = draft.sel.has(name) ? [...draft.sel] : [name];
  drag.ghost = document.createElement("div");
  drag.ghost.className = "ghost";
  drag.ghost.textContent = drag.names.length > 1 ? `${name} 외 ${drag.names.length - 1}과목` : name;
  $("#detail").append(drag.ghost);
  for (const c of document.querySelectorAll("[data-chip]")) if (drag.names.includes(c.dataset.chip)) c.classList.add("away");
  moveDrag(x, y);
}
const scroller = () => $(".zones");
function moveDrag(x, y) {
  drag.x = x; drag.y = y;
  const box = $("#detail").getBoundingClientRect(), edit = scroller().getBoundingClientRect();
  drag.ghost.style.transform = `translate(${x - box.left + 10}px, ${y - box.top - 44}px)`;
  drag.over?.classList.remove("over");
  drag.over = document.elementFromPoint(x, y)?.closest("[data-drop]");
  drag.over?.classList.add("over");
  drag.scroll = y > edit.bottom - 32 ? 9 : y < edit.top + 24 && y > edit.top - 12 ? -9 : 0;
  if (drag.scroll && !drag.raf) drag.raf = requestAnimationFrame(autoScroll);
}
function autoScroll() {
  if (!drag) return;
  drag.raf = 0;
  if (!drag.scroll) return;
  scroller().scrollTop += drag.scroll;
  moveDrag(drag.x, drag.y);
}
function endDrag(drop) {
  if (!drag) return;
  const { ghost, over, names, timer } = drag;
  clearTimeout(timer);
  drag = null;
  if (!ghost) return;
  ghost.remove();
  justDragged = true;
  setTimeout(() => { justDragged = false; });
  if (drop && over) moveTo(names, over.dataset.drop);
  drawRule();
}
document.addEventListener("pointerdown", (e) => {
  const chip = e.target.closest?.("[data-chip]");
  if (!chip || e.button || drag) return;
  drag = { chip, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse", since: e.timeStamp };
  if (drag.touch) drag.timer = setTimeout(() => { if (drag) startDrag(); }, 260);
});
document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.ghost) return moveDrag(e.clientX, e.clientY);
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
  // 기기가 느려 타이머가 늦어도, 충분히 오래 눌렀다면 끌기로 봅니다
  if (!drag.touch || e.timeStamp - drag.since >= 250) startDrag(); else endDrag(false);
});
document.addEventListener("pointerup", (e) => { if (e.pointerId === drag?.id) endDrag(true); });
document.addEventListener("pointercancel", (e) => { if (e.pointerId === drag?.id) endDrag(false); });
document.addEventListener("touchmove", (e) => { if (drag?.ghost) e.preventDefault(); }, { passive: false });
document.addEventListener("contextmenu", (e) => { if (e.target.closest?.("[data-chip]") && (drag?.touch || drag?.ghost)) e.preventDefault(); });

/** 꺼 둔 학기를 켜고, 그때 담아 둔 과목을 되살립니다 */
/** 꺼 둔 학기에 남아 있는 추천 과목을 지웁니다. 직접 고른 과목은 그대로 두어 다시 켜면 되살립니다 */
function dropParked() {
  for (const k of Object.values(st.parked)) { k.plan = (k.plan || []).filter((n) => !k.auto?.includes(n)); k.auto = []; }
}

function wake(t) {
  const back = st.parked[t], had = E.planned(st.plan);
  st.plan[t] = (back?.plan || []).filter((n) => !had.has(n));
  st.auto = [...st.auto, ...(back?.auto || []).filter((n) => st.plan[t].includes(n))];
  delete st.parked[t];
  st.off = st.off.filter((x) => x !== t);
}

/** 학기를 끄면 그 학기의 그룹과 과목을 치워 두고, 다시 켜면 되살립니다. 켜 둔 학기에 추천으로 담은 과목이 없으면 다른 학기를 새로 채우지 않습니다 */
function setTerm(t, on) {
  let had = st.auto.length;
  if (on) {
    if (st.parked[t]?.rule) st.rules[t] = st.parked[t].rule;
    wake(t);
  } else {
    const auto = st.plan[t].filter((n) => st.auto.includes(n));
    if (st.rules[t] || st.plan[t].length) st.parked[t] = { rule: st.rules[t], plan: st.plan[t], auto };
    delete st.rules[t];
    st.plan[t] = [];
    st.auto = st.auto.filter((n) => !auto.includes(n));
    st.off = E.TERMS.filter((x) => x === t || st.off.includes(x));
    had = st.auto.length;
  }
  if (had) fill();
  if (!st.example) keepRules();
  sync();
}

function fill() {
  const own = E.dropAuto(st.plan, st.auto), kept = E.planned(own);
  st.plan = E.autoFill(model, E.recommend(model, { offer, dept, targets: chosen, rules: st.rules }), offer, own, st.rules, shelved());
  st.auto = [...E.planned(st.plan)].filter((n) => !kept.has(n));
}

function notes() {
  $("#notes").innerHTML = `<h2>꼭 확인하세요</h2><ul>
    <li>개설 과목은 ${model.year}학년도 2학년 시간표에서 4월과 10월 각 2주를 뽑은 것이에요. 빠진 과목이 있을 수 있고, ${model.year + 1}학년도 편제는 달라질 수 있어요. 최종 선택은 학교 편제표와 선생님 안내를 따르세요.</li>
    <li>1학년에 배우는 과목은 ${model.year}학년도 1학년이 모두 배우는 과목이에요. 학교 편제표를 불러오면 그 입학 연도의 편제표를 따라요.</li>
    <li>3학년 과목은 시간표로 확인할 수 없어요. 2022 개정 교육과정으로 배우는 3학년은 2027년에 처음 생겨요. 학교 편제표를 불러오거나, 없으면 직접 넣어 주세요.</li>
    <li>불러온 학교 편제표는 학교가 교육청에 내거나 학교알리미에 공시한 계획이에요. 실제로 열리는 과목과 고르는 수는 바뀔 수 있고 잘못 읽은 곳이 있을 수 있으니 원본과 견주어 보세요. 편제표는 일반고와 자율고 것만 있고, 아직 없는 학교도 있어요.</li>
    <li>학교가 정한 필수 과목인지, 몇 과목을 고르는지는 시간표에 나오지 않아요. 학기마다 "선택 그룹 만들기"에서 넣으면 추천이 그 수에 맞춰져요.</li>
    <li>대학 권장과목은 2028학년도 기준이에요. 2027년에 입학하는 학생은 2030학년도 대입을 치르므로 바뀔 수 있어요.</li>
    <li>먼저 배워야 하는 과목(노선도의 실선)을 앞 학기에 고를 수 있었는데 고르지 않으면(예: 생명과학 없이 세포와 물질대사) 경고하고, 3학년 과목은 고를 수 없게 표시해요. 학교에 따라 들을 수 있는 경우도 있으니 선생님께 확인하세요. 사회처럼 점선으로 이어진 과목은 순서와 관계없이 고를 수 있어요.</li>
    <li>학교에 없는 과목은 온라인학교나 공동교육과정으로 들을 수 있는지 학교에 물어보세요.</li></ul>
    <details><summary>자료 출처</summary><ul>
    <li>개설 과목: <a href="https://open.neis.go.kr" target="_blank" rel="noopener">나이스 교육정보 개방 포털</a> 고등학교 시간표</li>
    <li>학교 편제표(2026·2027년 입학생): ${[...SOURCES, DISCLOSED].map((s) => `<a href="${s.home[1]}" target="_blank" rel="noopener">${s.home[0]}</a>`).join(", ")}</li>
    <li>대학별 권장과목: 연세대·고려대·한양대·중앙대·경희대·서울시립대·건국대·동국대·부산대는 대학 안내와 대입정보포털 어디가 자료(대학 카드에 근거 표시), 그 밖의 대학은 아래 안내서</li>
    <li>과목 소개: 서울특별시교육청교육연구정보원 <a href="https://www.data.go.kr/data/15175622/fileData.do" target="_blank" rel="noopener">「과목선택길라잡이 선택과목 안내」</a>(공공데이터포털)</li>
    <li>학과별 관련 과목: 서울특별시교육청교육연구정보원 「2026학년도 입학생을 위한 2022 개정 교육과정 선택 과목 안내서」</li>
    <li>과목 순서: 실선은 <a href="https://www.jbecredit.kr/development/list/276" target="_blank" rel="noopener">전북특별자치도교육청 「고등학교 과목 선택 안내서」</a>의 과목 위계와 <a href="https://home.pen.go.kr/hscredit/cm/cntnts/cntntsView.do?cntntsId=3729&amp;mi=17411" target="_blank" rel="noopener">부산광역시교육청 선이수 과목 정보</a>, 점선은 전국 학교 편제표에서 먼저 여는 학교가 많은 순서</li>
    <li>고급 물리학 같은 과학 계열 고급 과목: 교육부 고시 제2022-33호 별책 20 「과학 계열 선택 과목 교육과정」</li>
    <li>서울대 권장과목과 단과대학별 모집단위: 서울대학교 「2028학년도 대학 신입학생 입학전형 시행계획」(2026년 4월)</li></ul></details>
    <p>입력한 내용은 이 기기와 주소창에만 남고 서버로 보내지 않아요. 챗봇에 직접 붙여넣은 글만 챗봇 서버로 보내져요.</p>`;
}

/** 교육청에 공개된 실제 편제표로 만든 예시를 엽니다 */
async function showExample(button) {
  button.disabled = true;
  button.textContent = "불러오는 중이에요";
  await Promise.race([loaded, new Promise((go) => setTimeout(go, 4000))]); // 편제표 자료가 아직 오지 않았으면 잠깐 기다립니다
  if (offer) return; // 기다리는 동안 학교를 직접 골랐으면 그대로 둡니다
  const { school, ...career } = E.EXAMPLE, years = plans[school], year = years && Object.keys(years).at(-1);
  restore(E.encodeState({ school, ...career, year, rules: years ? E.usePlan(model, years, year, {}) : {} }));
  demo = school;
  sync();
  $("[data-fill]")?.focus({ preventScroll: true });
}

// ---------- 동작 ----------
function toggle(name, term) {
  const before = new Set([...trouble.values()].map((w) => w.text)), last = { plan: { ...st.plan }, auto: st.auto };
  const had = st.plan[term].includes(name);
  for (const t of E.TERMS) st.plan[t] = st.plan[t].filter((n) => n !== name);
  st.auto = st.auto.filter((n) => n !== name); // 손댄 과목은 직접 고른 것으로 봅니다
  if (!had) st.plan[term].push(name);
  sync();
  showOrder([...trouble.values()].filter((w) => !w.soft && !before.has(w.text)), last);
}

document.addEventListener("click", async (e) => {
  if (justDragged) return;
  if (e.target === $("#detail")) return ["", "career"].includes($("#detail").className) && $("#detail").close(); // 그룹이나 질문을 고치다가 바깥을 눌러 잃지 않게
  const b = e.target.closest("[data-toggle],[data-career],[data-way],[data-with],[data-move],[data-movego],[data-info],[data-back],[data-hush],[data-jump],[data-fill],[data-clear],[data-copy],[data-print],[data-tab],[data-untarget],[data-close],[data-example],[data-rule],[data-ask],[data-asksubject],[data-askgo],[data-share],[data-sharecopy],[data-sharesend],[data-import],[data-learned],[data-unfix],[data-onoff],[data-undo],[data-addtext],[data-chip],[data-num],[data-kind],[data-put],[data-addgroup],[data-delgroup],[data-split],[data-saverule],[data-norule],[data-dropown],[data-plan],[data-year],[data-load],[data-mine]");
  if (!b) return;
  const d = b.dataset;
  if ("toggle" in d) { toggle(d.toggle, d.term); if (b.closest("dialog")) $("#detail").close(); }
  else if ("info" in d) info(d.info, d.from);
  else if ("career" in d) career(d.career);
  else if ("way" in d) { way = d.way; render(); }
  else if ("with" in d) { also[d.with] = !also[d.with]; render(); }
  else if ("move" in d) askMove(d.move);
  else if ("movego" in d) {
    $("#detail").close();
    $("#q-dept").value = d.movego;
    setDept(d.movego);
    $("#sec-plan h2")?.scrollIntoView({ block: "start" });
    $("[data-fill]")?.focus({ preventScroll: true });
  }
  else if ("back" in d) { Object.assign(st, back); sync(); }
  else if ("hush" in d) showOrder([]);
  else if ("jump" in d) { // 교과 단추 줄은 스크롤하면 위에 붙으므로, 붙은 뒤의 자리로 한 번 더 맞춥니다
    const tray = b.closest(".tray"), part = $(`[data-part="${d.jump}"]`, tray);
    for (let i = 0; i < 2; i++) tray.scrollTop += part.getBoundingClientRect().top - b.parentElement.getBoundingClientRect().bottom - 4;
    $(d.jump === "add" ? "#addtext" : "[data-chip]", part).focus({ preventScroll: true }); // 키보드로 온 사람이 바로 이어서 쓸 수 있게
  }
  else if ("close" in d) $("#detail").close();
  else if ("fill" in d) {
    fill();
    if (notice?.got) notice = null;
    sync();
  } else if ("rule" in d) openRule(d.rule);
  else if ("ask" in d) openAsk();
  else if ("asksubject" in d) openAsk(d.asksubject);
  else if ("askgo" in d) copyAsk(e, b);
  else if ("share" in d) openShare();
  else if ("sharecopy" in d) {
    const box = $("#sharelink");
    try { await navigator.clipboard.writeText(box.value); b.textContent = "복사했어요"; } catch { box.focus(); box.select(); b.textContent = "위 링크를 직접 복사해 주세요"; }
  } else if ("sharesend" in d) navigator.share({ title: `${offer.name} 선택 그룹`, url: $("#sharelink").value }).catch(() => { /* 보내기를 취소함 */ });
  else if ("import" in d) importRules();
  else if ("mine" in d) {
    if (d.mine === "back") restore(mine);
    if (offer && !st.example && Object.keys(st.rules).length) keepRules();
    sync(); // 고른 계획을 이 기기에 저장한 다음에, 남겨 둔 것을 지웁니다
    forgetMine();
    render();
  }
  else if ("plan" in d) openPlan(d.plan);
  else if ("year" in d) { st.year = d.year; keepRules(); sync(); $("#sec-credit h2")?.scrollIntoView({ block: "nearest" }); }
  else if ("load" in d) { loadPlan(d.load); $("[data-fill]")?.focus({ preventScroll: true }); }
  else if ("onoff" in d) setTerm(d.onoff, st.off.includes(d.onoff));
  else if ("unfix" in d) {
    for (const t of E.TERMS) if (st.rules[t]?.set[d.unfix] === "fix") {
      delete st.rules[t].set[d.unfix];
      if (!Object.keys(st.rules[t].set).length) delete st.rules[t]; // 남은 과목이 없으면 그룹을 넣지 않은 학기와 같습니다
    }
    applyRules();
  } else if ("undo" in d) { draft.rule = draft.last.rule; draft.last = null; drawRule("save"); }
  else if ("addtext" in d) addSubjects();
  else if ("learned" in d) {
    const set = (st.rules[1] ||= { n: [], set: {} }).set;
    if (set[d.learned]) delete set[d.learned]; else set[d.learned] = "fix";
    if (!Object.keys(set).length) delete st.rules[1];
    if (st.auto.length) fill();
    if (!st.example) keepRules();
    if (b.closest("dialog")) $("#detail").close();
    sync();
  } else if ("chip" in d) { draft.sel.delete(d.chip) || draft.sel.add(d.chip); drawRule(d.f); }
  else if ("num" in d) { const [g, n] = d.num.split("|").map(Number); draft.rule.n[g] = draft.rule.n[g] === n ? null : n; drawRule(d.f); }
  else if ("kind" in d) {
    const list = [...b.closest(".kind").querySelectorAll("[data-chip]")].map((c) => c.dataset.chip), all = list.every((n) => draft.sel.has(n)); // 아래의 관련 과목과 고급 과목은 빼고, 이 칸의 과목만
    for (const n of list) draft.sel[all ? "delete" : "add"](n);
    drawRule(d.f);
  } else if ("put" in d) { moveTo([...draft.sel], d.put); drawRule(d.put === "new" ? `n${draft.rule.n.length - 1}` : "save"); }
  else if ("addgroup" in d) { if (draft.sel.size) moveTo([...draft.sel], "new"); else draft.rule.n.push(null); drawRule(`n${draft.rule.n.length - 1}`); }
  else if ("delgroup" in d) { remember(`${E.LETTERS[d.delgroup]}그룹을 지웠어요`); dropGroup(+d.delgroup); drawRule("g+"); }
  else if ("split" in d) { remember("교과별로 묶었어요"); splitByKind(); drawRule("save"); }
  else if ("saverule" in d) saveRule();
  else if ("norule" in d) { delete st.rules[draft.t]; applyRules(); }
  else if ("dropown" in d) { st.plan = E.dropAuto(st.plan, notice.mine); notice = null; sync(); }
  else if ("clear" in d) { st.plan = emptyPlan(); st.auto = []; dropParked(); sync(); }
  else if ("print" in d) print();
  else if ("tab" in d) { tab = d.tab; render(); }
  else if ("untarget" in d) { st.targets = st.targets.filter((x) => x !== d.untarget); notice = null; sync(); }
  else if ("example" in d) showExample(b);
  else if ("copy" in d) {
    history.replaceState(null, "", "#" + E.encodeState(st)); // 저장해 둔 계획을 되살렸을 때는 주소창에 아직 계획이 없습니다
    try { await navigator.clipboard.writeText(location.href); b.textContent = "복사했어요"; } catch { b.textContent = "주소창의 주소를 복사해 주세요"; }
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.closest?.("g[data-info]")) { e.preventDefault(); info(e.target.closest("g").dataset.info); }
});
document.addEventListener("click", (e) => { if (e.target.closest?.(".skip")) { e.preventDefault(); $("#result").focus(); } }); // 주소를 바꾸지 않고 초점만 옮깁니다
document.addEventListener("keydown", (e) => { if (e.target.id === "addtext" && e.key === "Enter" && !e.isComposing) { e.preventDefault(); addSubjects(); } });
document.addEventListener("paste", (e) => {
  // 한 줄 입력칸은 줄바꿈을 지우므로, 편제표를 붙여넣으면 바로 읽습니다
  if (e.target.id !== "addtext") return;
  const text = e.clipboardData.getData("text");
  if (!/[\n\t,]/.test(text)) return;
  e.preventDefault();
  e.target.value = text.replace(/[\n\t]+/g, ", ");
  addSubjects(true);
});
document.addEventListener("click", (e) => {
  const box = e.target.closest?.("summary")?.parentElement, t = box?.dataset.more;
  if (t) opened[box.open ? "delete" : "add"](t);
  const tray = t && !box.open && box.closest(".tray"); // 좁은 목록 아래쪽에서 펼치면 내용이 가려지므로 보이는 데까지 올립니다
  if (tray) requestAnimationFrame(() => { const a = box.getBoundingClientRect(), b = tray.getBoundingClientRect(), nav = $(".jump", tray); tray.scrollTop += Math.max(0, Math.min(a.bottom - b.bottom + 12, a.top - b.top - (nav ? nav.offsetHeight : 0) - 8)); });
});

// ---------- 시작 ----------
async function start() {
  const get = async (n, how) => {
    const r = await fetch(`assets/data/${n}`, how);
    if (!r.ok) throw new Error(n);
    return r.json();
  };
  // 시간표도 과목을 번호로 적으므로 과목 목록과 짝이 맞아야 합니다. 게시 직후 옛 자료가 섞였으면 한 번 더 받고, 그래도 다르면 틀린 과목을 보여 주지 않고 멈춥니다
  const load = (how) => Promise.all([get("reference.json", how), get("schools.json", how)]), fits = ([a, b]) => !b.stamp || b.stamp === a.stamp;
  let files = await load();
  if (!fits(files)) files = await load({ cache: "reload" });
  if (!fits(files)) throw new Error("과목 목록과 시간표의 버전이 다릅니다");
  const [ref, schools] = files;
  model = E.createModel(ref, schools);
  targets = E.allTargets(ref);
  careers = C.careerIndex(ref);
  combos();
  const shared = () => (location.hash.startsWith("#g=") ? location.hash.slice(3) : "");
  const address = shared() || !location.hash.includes("=") ? "" : location.hash.slice(1);
  let saved = "";
  try { saved = localStorage.getItem(KEY) || ""; mine = localStorage.getItem(MINE) || ""; } catch { /* 저장소를 못 쓰는 환경 */ }
  if (address) openAddress(address); else restore(saved);
  ready = true;
  const typing = document.activeElement;
  if (typing?.closest?.(".combo") && typing.value) typing.dispatchEvent(new Event("input")); // 입력하던 칸의 목록을 엽니다
  notes();
  $("#bot").href = BOT;
  if (shared()) receive(shared());
  // 과목 번호가 다른 옛 자료가 남아 있으면 쓰지 않습니다. 이 파일이 없어도 나머지 기능은 그대로입니다
  loaded = get(`plans.json?${ref.stamp}`).then((p) => { if (p.stamp === ref.stamp) arrive(p.schools); }).catch(() => { /* 편제표 없이 씁니다 */ });
  // "결과로 바로 가기"(#result) 같은 주소는 저장된 계획이 아닙니다
  addEventListener("hashchange", () => { if (location.hash.length > 1 && !location.hash.includes("=")) return; if (shared()) receive(shared()); else if (location.hash.slice(1) !== E.encodeState(st)) { $("#detail").close(); openAddress(location.hash.slice(1)); } });
}

start().catch((e) => {
  console.error(e);
  $("#result").innerHTML = `<p class="empty"><strong>자료를 불러오지 못했어요</strong>인터넷 연결을 확인하고 새로고침해 주세요.</p>`;
});
