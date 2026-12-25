import * as E from "./engine.js";

const BOT = "https://app.baze.co/public/chatbots/silly-stonebraker-0up1bqvu";
const KEY = "subject-guide";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (group) => `var(--g${E.GROUPS.indexOf(group)})`;

let model, targets, st = E.decodeState(""), offer = null, dept = null, chosen = [], tab = null;
let lastDept = ""; // 학과 칸을 비웠다가 새로 골라도 바꾼 것으로 알아보기 위해 기억
let notice = null; // 학과를 바꾸면서 정리한 내용
let draft = null; // 선택 규칙 창에서 고치는 중인 값
const emptyPlan = () => ({ "2-1": [], "2-2": [], 3: [] });
const opened = new Set();

function restore(text) {
  st = E.decodeState(text);
  const ok = (n) => model.byName.has(n);
  for (const t of E.TERMS) st.plan[t] = st.plan[t].filter(ok);
  const inPlan = E.planned(st.plan);
  st.auto = st.auto.filter((n) => inPlan.has(n));
  notice = null;
  const school = model.schools.find((s) => s[3] === st.school);
  if (!school) st.school = "";
  if (!model.ref.departments.some((d) => d.name === st.dept)) st.dept = "";
  st.targets = st.targets.filter((id) => targets.some((t) => t.id === id)).slice(0, 3);
  for (const r of Object.values(st.rules)) for (const n of Object.keys(r.set)) if (!ok(n)) delete r.set[n];
  if (st.old) {
    // 자동으로 담은 기록이 없던 때의 계획은, 그때 추천에 있던 과목을 자동으로 담은 것으로 봅니다.
    const d = model.ref.departments.find((x) => x.name === st.dept);
    if (school && (d || st.targets.length)) {
      const recs = E.recommend(model, { offer: E.schoolOffer(model, school), dept: d, targets: st.targets.map((id) => targets.find((t) => t.id === id)) });
      st.auto = recs.filter((r) => r.score >= 3 && inPlan.has(r.name)).map((r) => r.name);
    }
    delete st.old;
  }
  lastDept = st.dept;
  $("#q-school").value = school ? school[0] : "";
  $("#q-dept").value = st.dept;
  sync(false);
}

function sync(save = true) {
  const school = model.schools.find((s) => s[3] === st.school);
  offer = school ? E.schoolOffer(model, school) : null;
  dept = model.ref.departments.find((d) => d.name === st.dept) || null;
  chosen = st.targets.map((id) => targets.find((t) => t.id === id));
  if (save) {
    const text = E.encodeState(st);
    history.replaceState(null, "", text ? "#" + text : location.pathname);
    try { localStorage.setItem(KEY, text); } catch { /* 저장소를 못 쓰는 환경 */ }
  }
  render();
}

// 학과를 바꾸면 이전 학과 추천으로 담은 과목은 빼고, 견주어 볼 대학도 새 학과에 맞춥니다. 직접 담은 과목은 남깁니다.
function setDept(name) {
  if (st.dept !== name) {
    st.plan = E.dropAuto(st.plan, st.auto);
    st.auto = [];
    if (name && lastDept && name !== lastDept) {
      const moved = E.moveTargets(targets, st.targets, model.ref.departments.find((d) => d.name === name));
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
function combo(id, { search, pick, clear }) {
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
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (ul.hidden) return open(input.value);
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % (items.length || 1);
      mark();
    } else if (e.key === "Enter") { e.preventDefault(); choose(Math.max(at, 0)); } else if (e.key === "Escape") close();
  });
  ul.addEventListener("pointerdown", (e) => e.preventDefault());
  ul.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) choose(+li.dataset.i); });
}

const flat = (s) => s.normalize("NFKC").replace(/[\s·・]/g, "").toLowerCase();
const matches = (text, q) => q.trim().split(/\s+/).every((w) => flat(text).includes(flat(w)));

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
      if (st.school !== x.s[3]) { st.school = x.s[3]; st.plan = emptyPlan(); st.auto = []; st.rules = {}; notice = null; opened.clear(); }
      sync();
    },
    clear: () => { st.school = ""; sync(); },
  });
  combo("#c-dept", {
    search: (q) => {
      const out = [];
      for (const a of ["인문", "사회", "자연", "공학", "의약", "교육", "예체능"]) {
        const d = model.ref.departments.filter((x) => x.area === a && (matches(x.name, q) || (q.trim() && a === q.trim())));
        if (d.length) out.push({ head: `${a} 계열` }, ...d.map((x) => ({ text: x.name, d: x })));
      }
      return out.length ? out : [{ none: "꼭 맞는 학과가 없어요. 비슷한 학과로 찾아보세요. (예: AI학과 → 컴퓨터)" }];
    },
    pick: (x, input) => { input.value = x.d.name; setDept(x.d.name); },
    clear: () => setDept(""),
  });
  combo("#c-target", {
    search: (q) => {
      if (st.targets.length >= 3) return [{ none: "3곳까지 견줄 수 있어요. 고른 대학을 하나 빼고 추가하세요." }];
      const rest = targets.filter((t) => !st.targets.includes(t.id) && matches(t.name, q));
      const near = rest.filter((t) => st.dept && t.depts?.includes(st.dept)), other = rest.filter((t) => !near.includes(t));
      const li = (t) => ({ text: t.name, t });
      const snu = other.filter((t) => t.kind === "snu"), un = other.filter((t) => t.kind !== "snu");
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
  $("#picked").innerHTML = chosen.map((t) => `<button type="button" data-untarget="${esc(t.id)}" aria-label="${esc(t.name)} 빼기">${esc(t.name)}</button>`).join("");
  const root = $("#result");
  if (!offer) {
    root.innerHTML = `<div class="empty"><strong>먼저 학교를 골라 주세요</strong>전국 고등학교 ${model.schools.length.toLocaleString()}곳의 ${model.year}학년도 2학년 시간표를 바탕으로 보여 드려요.<br><button type="button" class="try" data-example>예시로 둘러보기</button></div>`;
    return;
  }
  const focus = document.activeElement?.dataset?.f;
  const recs = E.recommend(model, { offer, dept, targets: chosen });
  root.innerHTML = board(recs) + compare() + mapSection(recs);
  if (focus) root.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

const typeTag = (s) => (s.type === "공통" ? "공통" : `${s.type} 선택`);

// 목록에는 짧게, 자세한 이유는 설명 창에서 보여 줍니다.
function brief(reasons) {
  const univ = [...new Set(reasons.filter((r) => r.includes(" 권장: ")).map((r) => r.split(" ")[0]))];
  const next = reasons.filter((r) => r.endsWith("앞 단계"));
  return [univ.length && `${univ.join("·")} 권장`, reasons.some((r) => r.endsWith("관련 과목")) && "학과 관련", next[0]].filter(Boolean).join(", ");
}

const letter = (g) => `${"ABCD"[g]}묶음`;

function row(name, term, reasons) {
  const rule = E.ruleOf(st.rules, term), group = rule.n.length > 1 ? ` · ${letter(E.groupOf(rule, name))}` : "";
  const s = model.byName.get(name), on = st.plan[term].includes(name);
  const why = reasons?.length ? `<p class="why">${esc(brief(reasons))}</p>` : "";
  return `<li class="sub${on ? " on" : ""}" style="--c:${color(s.group)}">
    <button type="button" class="tick" data-toggle="${esc(name)}" data-term="${term}" data-f="t|${term}|${esc(name)}" aria-pressed="${on}" aria-label="${esc(name)} ${E.TERM_LABEL[term]}에 담기"><i>✓</i></button>
    <div><button type="button" class="name" data-info="${esc(name)}" data-f="n|${term}|${esc(name)}">${esc(name)}<small>${typeTag(s)}${group}</small></button>${why}</div></li>`;
}

function board(recs) {
  const why = new Map(recs.map((r) => [r.name, r.reasons]));
  const good = recs.filter((r) => r.score >= 3);
  const mine = E.planned(E.withFixed(st.plan, st.rules));
  const next = E.autoFill(model, recs, offer, st.plan, st.rules), fits = E.planned(next);
  const cols = E.TERMS.map((t) => {
    const picked = st.plan[t];
    const isRec = (r) => (t === "3" ? !r.terms.length : r.terms.includes(t));
    const top = [...picked, ...next[t].filter((n) => !picked.includes(n))], fixed = E.fixedIn(st.rules, t);
    const over = good.filter((r) => isRec(r) && !mine.has(r.name) && !fits.has(r.name)).map((r) => r.name);
    const elsewhere = good.filter((r) => isRec(r) && !top.includes(r.name)).map((r) => r.name);
    const spare = over.length ? `<details data-more="o${t}"${opened.has("o" + t) ? " open" : ""}><summary>고를 수가 차서 뺀 추천 ${over.length}개</summary><ul class="subs">${over.map((n) => row(n, t, why.get(n))).join("")}</ul></details>` : "";
    let more = "";
    if (t !== "3") {
      const set = t === "2-1" ? offer.s1 : offer.s2;
      const rest = [...set].filter((n) => !top.includes(n) && !over.includes(n) && !fixed.includes(n)).sort((a, b) => E.GROUPS.indexOf(model.byName.get(a).group) - E.GROUPS.indexOf(model.byName.get(b).group));
      if (rest.length) more = `<details data-more="${t}"${opened.has(t) || !top.length ? " open" : ""}><summary>${top.length ? "이 학기에 열리는 다른 과목" : "이 학기에 열리는 과목"} ${rest.length}개</summary><ul class="subs">${rest.map((n) => row(n, t, elsewhere.includes(n) ? why.get(n) : null)).join("")}</ul></details>`;
    } else {
      const opts = E.GROUPS.map((g) => `<optgroup label="${g}">${model.ref.subjects.filter((s) => s.group === g && s.type !== "공통" && !mine.has(s.name)).map((s) => `<option>${esc(s.name)}</option>`).join("")}</optgroup>`).join("");
      more = `<div class="addsub"><select id="add3" aria-label="3학년에 다른 과목 추가"><option value="">다른 과목 추가하기</option>${opts}</select></div>`;
    }
    const gap = offer.missing.includes(t === "2-1" ? 1 : t === "2-2" ? 2 : 0);
    const blank = gap ? `<p class="blank">나이스에 이 학기 시간표가 없어요. 학교 편제표를 확인해 주세요.</p>`
      : t === "3" && !top.length ? `<p class="blank">학과를 고르면 3학년에 이어서 들을 과목을 추천해요.</p>` : "";
    const rule = E.ruleOf(st.rules, t), use = E.usage(st.plan, st.rules, t), total = rule.n.reduce((a, b) => a + b, 0);
    const count = rule.guess ? `${picked.length}과목 담음` : `${total}과목 중 ${picked.length}과목 담음`;
    const say = rule.guess ? `${total}과목을 고른다고 어림했어요.` : use.length > 1 ? use.map(([a, b], g) => `<b${a > b ? ' class="bad"' : ""}>${letter(g)} ${a}/${b}</b>`).join(" ") : `우리 학교는 ${total}과목을 골라요.`;
    const pick = `<div class="pick"><span>${say}</span><button type="button" class="link" data-rule="${t}" data-f="rule|${t}" aria-label="${E.TERM_LABEL[t]} 선택 과목 수 ${rule.guess ? "넣기" : "고치기"}">${rule.guess ? "우리 학교 수 넣기" : "고치기"}</button></div>`;
    const must = fixed.length ? `<p class="must">모두 듣는 과목: ${fixed.map((n) => `<button type="button" class="link" data-info="${esc(n)}">${esc(n)}</button>`).join(", ")}</p>` : "";
    return `<div class="term"><header><h3>${E.TERM_LABEL[t]}</h3><span>${count}</span></header>${pick}${must}${blank}<ul class="subs">${top.map((n) => row(n, t, why.get(n))).join("")}</ul>${spare}${more}</div>`;
  }).join("");
  const warn = E.warnings(model, st.plan, offer, st.rules);
  const hint = dept
    ? "왼쪽 띠 색은 교과를 나타내요. 과목 이름을 누르면 설명과 추천 이유가 나와요."
    : "희망 학과를 고르면 관련 과목을 골라 추천해 드려요.";
  const said = [];
  if (notice?.swapped.length) said.push(`견주어 볼 대학을 새 학과에 맞췄어요: ${notice.swapped.map(([a, b]) => `${esc(a)} → ${esc(b)}`).join(", ")}.`);
  if (notice?.dropped.length) said.push(`새 학과와 맞지 않는 ${notice.dropped.map(esc).join(", ")}${E.josa(notice.dropped.at(-1), "은/는").slice(-1)} 견주기에서 뺐어요.`);
  const own = notice ? notice.mine.filter((n) => E.planned(st.plan).has(n)) : [];
  if (own.length) said.push(`직접 담은 ${own.map(esc).join(", ")}${E.josa(own.at(-1), "은/는").slice(-1)} 그대로 뒀어요. <button type="button" class="link" data-dropown>이 과목도 빼기</button>`);
  const kept = said.length ? `<p class="note" role="status">${said.join("<br>")}</p>` : "";
  const voc = offer.kind === "특성화고" ? `<p class="note">특성화고는 전문교과 비중이 커서, 이 추천은 보통교과 중심으로만 봐 주세요.</p>` : "";
  const gap = offer.missing.length ? `<p class="note">이 학교는 나이스에 ${offer.missing.join("·")}학기 시간표가 올라와 있지 않아요. 그 학기에 열리는 과목이 추천의 3학년 칸에 나타날 수 있으니 학교 편제표와 함께 봐 주세요.</p>` : "";
  const etc = offer.etc.length ? `<p class="etc">그 밖에 시간표에 보이는 과목: ${esc(offer.etc.slice(0, 24).join(", "))}${offer.etc.length > 24 ? " 등" : ""}</p>` : "";
  return `<section id="sec-plan"><div class="sec-head"><div><h2>${esc(offer.name)} 학기별 과목 계획${dept ? ` — ${esc(dept.name)}` : ""}</h2><p>${hint}</p></div>
    <div class="acts">${good.length ? `<button type="button" class="btn main" data-fill data-f="fill">추천대로 담기</button>` : ""}${E.planned(st.plan).size ? `<button type="button" class="btn" data-clear data-f="clear">비우기</button><button type="button" class="btn" data-copy data-f="copy">링크 복사</button><button type="button" class="btn" data-print>인쇄</button>` : ""}</div></div>
    ${kept}${gap}${voc}<div class="board">${cols}</div>${etc}
    ${warn.length ? `<ul class="warns">${warn.map((w) => `<li>${esc(w.text)}</li>`).join("")}</ul>` : ""}</section>`;
}

const LABEL = { done: "계획에 담김", open: "2학년에 가능", check: "3학년 확인" };

function compare() {
  if (!chosen.length) return "";
  const cards = chosen.map((t) => {
    const rows = E.evaluate(model, t, offer, E.withFixed(st.plan, st.rules));
    const list = rows.map((r) => {
      let msg;
      const many = r.items.length > 1;
      if (r.state === "done") msg = many ? `담은 과목: ${r.got.join(", ")}` : "";
      else if (r.state === "open") msg = many ? `2학년에 열리는 과목: ${r.open.join(", ")}` : `${r.open.map((n) => offer.terms(n).map((x) => E.TERM_LABEL[x]).join("·")).join("")}에 열려요.`;
      else msg = `${r.open.length && many ? `2학년에 열리는 과목: ${r.open.join(", ")}. ` : ""}${r.fixed && many ? `${r.lack}과목이 더 필요해요. ` : ""}2학년 시간표에 없어서 3학년 개설 여부를 학교에 확인해야 해요.`;
      if (r.fixed && many && r.state !== "done" && r.got.length) msg = `지금 ${r.got.length}과목 담음. ${msg}`;
      return `<li><div class="row"><b>${r.level ? `<small class="lv">${r.level}</small> ` : ""}${esc(r.label)}</b><span class="st ${r.state}">${LABEL[r.state]}</span></div>${msg ? `<p>${esc(msg)}</p>` : ""}</li>`;
    }).join("");
    const foot = t.kind !== "univ" ? "" : t.source
      ? `<p>${t.note ? `${esc(t.note)} ` : ""}${t.recheck && !t.unknown ? "입학처의 최신 안내를 다시 확인하세요. " : ""}근거: ${esc(t.source)}</p>`
      : `<p>${t.star ? "이 대학은 일반 선택을 먼저 듣고 진로·적성에 맞춰 이수하도록 권장해요. " : ""}안내서의 요약표라서 "이 중 몇 과목" 같은 조건은 빠져 있을 수 있어요. 입학처에서 확인하세요. 선택 과목 안내서 ${t.page}쪽</p>`;
    const none = t.unknown ? "공식 권장과목표를 확인하지 못했어요. 권장과목이 없다는 뜻은 아니니 입학처에서 확인하세요." : "따로 정한 권장과목이 없어요. 진로와 적성에 맞게 고르면 돼요.";
    return `<article class="target"><h3>${esc(t.name)}</h3>${rows.length ? `<ul class="req">${list}</ul>` : `<p>${none}</p>`}${foot}</article>`;
  }).join("");
  return `<section id="sec-univ"><div class="sec-head"><div><h2>대학 권장과목과 견주기</h2><p>2028학년도 기준이에요. 권장과목은 지원 자격이 아니고, 들었다고 합격이 보장되지도 않아요.</p></div></div><div class="targets">${cards}</div></section>`;
}

function mapSection(recs) {
  const hl = new Set([...recs.filter((r) => r.score >= 3).map((r) => r.name), ...E.planned(E.withFixed(st.plan, st.rules))]);
  const groups = E.GROUPS.filter((g) => !["교양", "체육", "예술"].includes(g));
  if (!tab) tab = ["수학", "과학", "사회", "국어"].map((g) => [g, recs.filter((r) => r.subject.group === g).reduce((a, r) => a + r.score, 0)]).sort((a, b) => b[1] - a[1])[0][0];
  const m = E.lineMap(model, tab, offer, hl), mine = E.planned(E.withFixed(st.plan, st.rules));
  const W = innerWidth > 860 ? 270 : 205, H = 58, px = (c) => 34 + c * W, py = (r) => 46 + r * H;
  const pos = new Map(m.nodes.map((n) => [n.name, n]));
  const c = color(tab);
  const lines = m.edges.map(([a, b]) => {
    const p = pos.get(a), q = pos.get(b), x1 = px(p.col), y1 = py(p.row), x2 = px(q.col), y2 = py(q.row);
    const known = (n) => E.COMMON.includes(n) || offer.has(n) || mine.has(n);
    return `<path d="M${x1} ${y1}C${x1 + 46} ${y1} ${x1 + 26} ${y2} ${x1 + 76} ${y2}H${x2}" fill="none" stroke-width="6" stroke-linecap="round" style="stroke:${known(a) && known(b) ? c : "#ccd4e2"}"/>`;
  });
  lines.sort((a) => (a.includes("#ccd4e2") ? -1 : 1));
  const dots = m.nodes.map((n) => {
    const common = E.COMMON.includes(n.name), on = offer.has(n.name) || common, my = mine.has(n.name);
    const say = common ? "1학년 공통" : my ? "내 계획에 담김" : on ? "2학년 개설" : "2학년 미개설";
    const tail = my ? " ✓" : "";
    return `<g class="stn${on || my ? "" : " off"}" ${common ? "" : `tabindex="0" role="button" data-info="${esc(n.name)}"`} aria-label="${esc(n.name)}, ${say}"><circle cx="${px(n.col)}" cy="${py(n.row)}" r="9" stroke-width="4" style="stroke:${my ? "var(--ink)" : on ? c : "#b3bccd"};fill:${my ? "var(--ink)" : on ? c : "#fff"}"/><text x="${px(n.col) - 9}" y="${py(n.row) - 16}">${esc(n.name)}${tail}</text></g>`;
  });
  const w = px(m.cols - 1) + 190, h = py(m.rows - 1) + 26;
  const svg = m.nodes.length ? `<div class="map" tabindex="0" role="group" aria-label="${tab} 과목 노선도"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${lines.join("")}${dots.join("")}</svg></div>` : `<div class="map"><p class="empty">이 교과는 열리는 과목이 확인되지 않아 노선도를 그릴 수 없어요.</p></div>`;
  return `<section id="sec-map" style="--c:${c}"><div class="sec-head"><div><h2>과목 노선도</h2><p>왼쪽에서 오른쪽으로 배우는 일반적인 순서예요. 꼭 지켜야 하는 규칙은 아니에요.</p></div></div>
    <div class="tabs">${groups.map((g) => `<button type="button" data-tab="${g}" data-f="tab|${g}" aria-pressed="${g === tab}" style="--c:${color(g)}">${g}</button>`).join("")}</div>${svg}
    <ul class="legend"><li class="f"><i></i>2학년에 열리는 과목 (공통 과목 포함)</li><li class="p"><i></i>내 계획에 담은 과목</li><li class="n"><i></i>2학년 시간표에 없는 과목</li></ul>
    ${m.loose.length ? `<p class="loose">순서와 관계없이 들을 수 있는 과목: ${m.loose.map((n) => `<button type="button" class="link" data-info="${esc(n)}">${esc(n)}</button>`).join(", ")}</p>` : ""}</section>`;
}

function info(name) {
  const s = model.byName.get(name), t = offer.terms(name);
  const noRank = ["체육", "예술", "교양"].includes(s.group) || (["사회", "과학"].includes(s.group) && s.type === "융합");
  const link = (list) => list.map((n) => (model.byName.has(n) ? `<button type="button" class="link" data-info="${esc(n)}">${esc(n)}</button>` : esc(n))).join(", ");
  const why = E.recommend(model, { offer, dept, targets: chosen }).find((r) => r.name === name)?.reasons;
  const place = E.TERMS.find((x) => st.plan[x].includes(name)), fixed = E.TERMS.find((x) => E.fixedIn(st.rules, x).includes(name));
  const rows = [
    ["구분", `${s.group} · ${typeTag(s)}`],
    ["우리 학교", t.length ? `${t.map((x) => E.TERM_LABEL[x]).join(", ")} 시간표에 있어요` : E.likelyTaken(model, offer, name) ? "2학년 시간표에 없어요. 1학년에 배우는 학교일 수 있으니 확인해 주세요." : "2학년 시간표에서 찾지 못했어요. 3학년에 열리는지 학교에 확인해 주세요."],
    ["성적", s.group === "교양" ? "이수 여부만 적어요 (석차등급 없음)" : noRank ? "성취도로 평가해요 (석차등급 없음)" : "성취도와 석차등급(5등급)을 함께 적어요"],
    model.before(name).length && ["먼저", link(model.before(name))],
    model.after(name).length && ["다음", link(model.after(name))],
    why && ["추천 이유", why.map(esc).join("<br>")],
    ["자세히", `선택 과목 안내서 ${s.page}쪽`],
  ].filter(Boolean);
  const d = $("#detail");
  d.innerHTML = `<h3 id="d-title">${esc(name)}</h3><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>
    <div class="acts">${fixed ? "" : place ? `<button type="button" class="btn" data-toggle="${esc(name)}" data-term="${place}">계획에서 빼기</button>`
      : (t.length ? t : ["3"]).map((x) => `<button type="button" class="btn main" data-toggle="${esc(name)}" data-term="${x}">${E.TERM_LABEL[x]}에 담기</button>`).join("")}<button type="button" class="btn" data-close>닫기</button></div>`;
  if (!d.open) d.showModal();
}

// ---------- 학교의 선택 규칙 넣기 ----------
function ruleSubjects(t) {
  const recs = E.recommend(model, { offer, dept, targets: chosen });
  const names = t === "3" ? [...st.plan[t], ...recs.filter((r) => r.score >= 3 && !r.terms.length).map((r) => r.name)] : [...(t === "2-1" ? offer.s1 : offer.s2), ...st.plan[t]];
  const at = (n) => model.ref.subjects.indexOf(model.byName.get(n));
  return [...new Set([...names, ...Object.keys(draft.rule.set)])].sort((a, b) => at(a) - at(b));
}

function openRule(t) {
  const { n, set } = E.ruleOf(st.rules, t);
  draft = { t, rule: { n: [...n], set: { ...set } } };
  drawRule();
}

function drawRule(focus) {
  const { t, rule } = draft, d = $("#detail"), many = rule.n.length > 1;
  const count = rule.n.map((n, g) => `<div class="cnt"><b>${many ? letter(g) : "고르는 과목"}</b><button type="button" data-step="${g}|-1" data-f="s${g}-" aria-label="${many ? letter(g) : "고르는 과목"} 하나 줄이기"${n < 1 ? " disabled" : ""}>−</button><output>${n}과목</output><button type="button" data-step="${g}|1" data-f="s${g}+" aria-label="${many ? letter(g) : "고르는 과목"} 하나 늘리기"${n > 11 ? " disabled" : ""}>+</button></div>`).join("");
  const list = ruleSubjects(t).map((name) => {
    const g = E.groupOf(rule, name);
    return `<li><label><span>${esc(name)}</span><select data-set="${esc(name)}" data-f="g|${esc(name)}">${rule.n.map((_, i) => `<option value="${i}"${g === i ? " selected" : ""}>${many ? letter(i) : "고르는 과목"}</option>`).join("")}<option value="fix"${g === "fix" ? " selected" : ""}>모두 듣는 과목</option></select></label></li>`;
  }).join("");
  const top = $(".rules", d)?.scrollTop || 0;
  d.innerHTML = `<h3 id="d-title">${E.TERM_LABEL[t]} 선택 과목 수</h3><p class="lead">학교 편제표나 수강 신청 안내에 적힌 "택 3" 같은 숫자를 넣어 주세요. 나이스 자료에는 이 숫자가 없어요.</p>
    ${count}<div class="acts">${rule.n.length < 4 ? `<button type="button" class="link" data-group="1" data-f="g+">묶음 나누기</button>` : ""}${many ? `<button type="button" class="link" data-group="-1" data-f="g-">마지막 묶음 없애기</button>` : ""}</div>
    ${list ? `<p class="lead">모두 듣는 과목은 수에서 빠져요.${many ? " 과목마다 어느 묶음인지 골라 주세요." : ""}</p><ul class="rules">${list}</ul>` : ""}
    <div class="acts"><button type="button" class="btn main" data-saverule>저장</button>${st.rules[t] ? `<button type="button" class="btn" data-noguess>숫자 지우기</button>` : ""}<button type="button" class="btn" data-close>닫기</button></div>`;
  if (!d.open) d.showModal();
  const ul = $(".rules", d);
  if (ul) ul.scrollTop = top;
  if (focus) (d.querySelector(`[data-f="${CSS.escape(focus)}"]:not(:disabled)`) || $("[data-saverule]", d)).focus({ preventScroll: true });
}

function saveRule(rule) {
  const { t } = draft;
  if (rule) {
    for (const [k, v] of Object.entries(rule.set)) if (v !== "fix" && (v < 1 || v >= rule.n.length)) delete rule.set[k];
    st.rules[t] = rule;
  } else delete st.rules[t];
  const fixed = new Set(E.TERMS.flatMap((x) => E.fixedIn(st.rules, x)));
  st.plan = E.dropAuto(st.plan, [...fixed]);
  if (st.auto.length) fill();
  $("#detail").close();
  sync();
}

function fill() {
  const own = E.dropAuto(st.plan, st.auto), kept = E.planned(own);
  st.plan = E.autoFill(model, E.recommend(model, { offer, dept, targets: chosen }), offer, own, st.rules);
  st.auto = [...E.planned(st.plan)].filter((n) => !kept.has(n));
}

function notes() {
  $("#notes").innerHTML = `<h2>꼭 확인하세요</h2><ul>
    <li>개설 과목은 ${model.year}학년도 2학년 시간표에서 4월과 10월 각 2주를 뽑은 것이에요. 빠진 과목이 있을 수 있고, 내년 편제는 달라질 수 있어요. 최종 선택은 학교 편제표와 선생님 안내를 따르세요.</li>
    <li>학교가 정한 필수 과목인지, 몇 과목을 고르는지는 시간표에 나오지 않아요. 학기마다 "우리 학교 수 넣기"로 넣으면 추천이 그 수에 맞춰져요.</li>
    <li>대학 권장과목은 2028학년도 기준이에요. 2027년에 입학하는 학생은 2030학년도 대입을 치르므로 바뀔 수 있어요.</li>
    <li>학교에 없는 과목은 온라인학교나 공동교육과정으로 들을 수 있는지 학교에 물어보세요.</li></ul>
    <p><a class="btn" href="${BOT}" target="_blank" rel="noopener">AI 챗봇에게 이어서 묻기</a></p>
    <h2>자료 출처</h2><ul>
    <li>개설 과목: <a href="https://open.neis.go.kr" target="_blank" rel="noopener">나이스 교육정보 개방 포털</a> 고등학교 시간표</li>
    <li>대학별 권장과목: 연세대·고려대·한양대·중앙대·경희대·서울시립대·건국대·동국대·부산대는 대학 안내와 대입정보포털 어디가 자료(대학 카드에 근거 표시), 그 밖의 대학은 아래 안내서</li>
    <li>학과별 관련 과목: 서울특별시교육청교육연구정보원 「2026학년도 입학생을 위한 2022 개정 교육과정 선택 과목 안내서」</li>
    <li>서울대 권장과목: 서울대학교 2028학년도 대학 신입학생 입학전형 안내</li></ul>
    <p>입력한 내용은 이 기기와 주소창에만 남고 서버로 보내지 않아요.</p>`;
}

// ---------- 동작 ----------
function toggle(name, term) {
  const had = st.plan[term].includes(name);
  for (const t of E.TERMS) st.plan[t] = st.plan[t].filter((n) => n !== name);
  st.auto = st.auto.filter((n) => n !== name); // 손댄 과목은 직접 고른 것으로 봅니다
  if (!had) st.plan[term].push(name);
  sync();
}

document.addEventListener("click", async (e) => {
  if (e.target === $("#detail")) return $("#detail").close();
  const b = e.target.closest("[data-toggle],[data-info],[data-fill],[data-clear],[data-copy],[data-print],[data-tab],[data-untarget],[data-close],[data-example],[data-rule],[data-step],[data-group],[data-saverule],[data-noguess],[data-dropown]");
  if (!b) return;
  const d = b.dataset;
  if ("toggle" in d) { toggle(d.toggle, d.term); if (b.closest("dialog")) $("#detail").close(); }
  else if ("info" in d) info(d.info);
  else if ("close" in d) $("#detail").close();
  else if ("fill" in d) {
    fill();
    sync();
  } else if ("rule" in d) openRule(d.rule);
  else if ("step" in d) { const [g, by] = d.step.split("|").map(Number); draft.rule.n[g] = Math.min(12, Math.max(0, draft.rule.n[g] + by)); drawRule(d.f); }
  else if ("group" in d) { if (d.group === "1") draft.rule.n.push(1); else draft.rule.n.pop(); drawRule(d.f); }
  else if ("saverule" in d) saveRule(draft.rule);
  else if ("noguess" in d) saveRule(null);
  else if ("dropown" in d) { st.plan = E.dropAuto(st.plan, notice.mine); notice = null; sync(); }
  else if ("clear" in d) { st.plan = emptyPlan(); st.auto = []; sync(); }
  else if ("print" in d) print();
  else if ("tab" in d) { tab = d.tab; render(); }
  else if ("untarget" in d) { st.targets = st.targets.filter((x) => x !== d.untarget); notice = null; sync(); }
  else if ("example" in d) {
    const s = E.searchSchools(model, "가락고")[0];
    restore(E.encodeState({ school: s[3], dept: "기계공학과", targets: ["서울대:공과대학 기계공학부", "부산대:기계공학부"] }));
    sync();
  } else if ("copy" in d) {
    try { await navigator.clipboard.writeText(location.href); b.textContent = "복사했어요"; } catch { b.textContent = "주소창의 주소를 복사해 주세요"; }
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.closest?.("g[data-info]")) { e.preventDefault(); info(e.target.closest("g").dataset.info); }
});
document.addEventListener("change", (e) => {
  const name = e.target.dataset?.set;
  if (name) draft.rule.set[name] = e.target.value === "fix" ? "fix" : +e.target.value;
});
document.addEventListener("change", (e) => { if (e.target.id === "add3" && e.target.value) toggle(e.target.value, "3"); });
document.addEventListener("click", (e) => {
  const box = e.target.closest?.("summary")?.parentElement, t = box?.dataset.more;
  if (t) opened[box.open ? "delete" : "add"](t);
});

// ---------- 시작 ----------
async function start() {
  const get = async (n) => {
    const r = await fetch(`assets/data/${n}`);
    if (!r.ok) throw new Error(n);
    return r.json();
  };
  const [ref, schools] = await Promise.all([get("reference.json"), get("schools.json")]);
  model = E.createModel(ref, schools);
  targets = E.allTargets(ref);
  combos();
  let saved = location.hash.slice(1);
  if (!saved) try { saved = localStorage.getItem(KEY) || ""; } catch { /* 저장소를 못 쓰는 환경 */ }
  restore(saved);
  notes();
  addEventListener("hashchange", () => { if (location.hash.slice(1) !== E.encodeState(st)) restore(location.hash.slice(1)); });
}

start().catch((e) => {
  console.error(e);
  $("#result").innerHTML = `<p class="empty"><strong>자료를 불러오지 못했어요</strong>인터넷 연결을 확인하고 새로고침해 주세요.</p>`;
});
