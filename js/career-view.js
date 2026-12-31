// 「다른 진로도 알아보기」의 화면. 셈은 career.js와 outlook.js가 하고, 여기서는 그 결과를 HTML로 적기만 합니다.
// 계획과 화면 상태는 app.js에 있고 필요한 것을 ctx로 받습니다. 이 파일의 함수는 아무것도 바꾸지 않습니다.
import { TERMS, TERM_LABEL, groupName, josa } from "./engine.js";
import { LANGUAGE, byPicks, compareItems, elsewhere, nearest, parts, picksOf, sortPicks } from "./career.js";
import { chances, outlook, planIssues, seats } from "./outlook.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x) => (x >= 1 ? "100%" : x > 0 ? `${Math.min(Math.max(x * 100, 0.1), 99.9).toFixed(1)}%` : "0%"); // 구성이 똑같을 때만 100%, 하나도 겹치지 않을 때만 0%로 적습니다
const end = (word, pair) => josa(word, pair).slice(-1); // 조사만
const FEW = 5; // 이보다 적게 고르면 하나만 더 담아도 결과가 크게 달라집니다 (네 과목에서 하나를 더하면 상위 여덟 곳의 18%)
/** 계열을 나타내는 색. 색각 이상에서도 서로 구분되는지 계산으로 확인했습니다. 역의 테두리와 점에만 쓰고, 늘 계열 이름을 함께 적습니다 */
export const AREAS = { 인문: "#893502", 사회: "#c71f52", 자연: "#8343ae", 공학: "#447efd", 의약: "#007051", 교육: "#a07802", 예체능: "#cf5ab9" };
const tint = (area) => AREAS[area] || "#5a5e66", tag = (area) => `<span class="ar" style="--a:${tint(area)}">${esc(area)}</span>`;

/** 화면에 쓸 셈을 한 번에 합니다. 노선도, 목록, 카드, 안내가 모두 이 결과를 씁니다
 *  ctx: { model, index, offer, home(희망 학과 이름), plan, rules, held, also, sort, tab, area, opened, past, table, label(편제표 이름), example } */
export function analyze(ctx) {
  const { index, home, held } = ctx, enough = sortPicks(index, held.own).used.length >= FEW;
  const tab = ctx.tab || (!home || enough ? "mine" : "dept"), byDept = tab === "dept", mine = byPicks(index, picksOf(held, ctx.also), { dept: home, sort: ctx.sort }), r = byDept ? nearest(index, home) : mine;
  const { split, grouped, unsure } = chances(index, mine, ctx), seen = new Map(), fair = (name) => { if (!seen.has(name)) seen.set(name, split(index.byName.get(name).set)); return seen.get(name); }; // fair: 학과마다의 분모
  return { tab, byDept, mine, rows: r.rows, all: r.all, more: r.more, fair, grouped, unsure, score: (x) => (byDept ? x.score : x.count / fair(x.name).room) };
}

// ---------- 방사형 노선도 ----------
// W: 그림 너비, rx·ry: 가운데에서 역까지, hub: 가운데 역의 반지름, dot: 바깥 역의 반지름, n: 보여 줄 학과 수, nm·sm: 글자 크기
const LAYOUT = {
  wide: { W: 1040, rx: 312, ry: 206, hub: 90, dot: 18, n: 8, nm: 18, sm: 14.5 },
  mid: { W: 740, rx: 172, ry: 222, hub: 78, dot: 17, n: 8, nm: 17, sm: 14.5 },
  mini: { W: 338, rx: 121, ry: 130, hub: 55, dot: 16, n: 4, nm: 15.5, sm: 13.8 },
};
const units = (text) => [...text].reduce((a, c) => a + (/[가-힣]/.test(c) ? 0.94 : /[A-Z0-9%]/i.test(c) ? 0.62 : /[()/]/.test(c) ? 0.42 : 0.34), 0); // 글자 너비를 어림해 자리를 잡습니다 (글자 크기의 배수)
/** 긴 학과 이름은 가운뎃점, 괄호, 빈칸에서 두 줄로 나눕니다 */
function halves(name) {
  if ([...name].length <= 8) return [name];
  const cuts = [...name].flatMap((c, i) => (c === "·" ? [i + 1] : c === "(" || c === " " ? [i] : [])).filter((i) => i > 1), both = (i) => [name.slice(0, i).trim(), name.slice(i).trim()];
  return cuts.length ? cuts.map(both).sort((a, b) => Math.max(...a.map(units)) - Math.max(...b.map(units)))[0] : [name];
}
/** 1위는 12시, 그다음은 시계 방향으로 고르게 놓습니다. 자료가 같으면 그림도 늘 같습니다 */
export const place = (i, n, cx, cy, rx, ry) => { const angle = -Math.PI / 2 + (2 * Math.PI * i) / n; return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle), cos: Math.cos(angle), sin: Math.sin(angle) }; };
export const thick = (score) => Math.round((2 + 7 * score) * 10) / 10; // 선 굵기 2~9px. 점수에 그대로 비례합니다

/** rows: 학과들, hub: 가운데 역에 적을 줄들 [{ text, big }], say: 학과마다 적을 두 조각 [큰 글자, 작은 글자], score: 선 굵기가 되는 점수 */
export function radial(rows, hub, { say, score, size = "wide" }) {
  const { W, rx, ry, hub: R, dot, n: max, nm, sm } = LAYOUT[size], list = rows.slice(0, max), cx = W / 2, mini = size === "mini", r1 = (x) => Math.round(x * 10) / 10;
  const nodes = list.map((r, i) => {
    const p = place(i, list.length, cx, 0, rx, ry), [main, full] = say(r), sub = mini ? r.area : full, name = mini && Math.abs(p.cos) > 0.3 ? halves(r.name) : [r.name], l1 = Math.max(...name.map(units)) * nm + (mini ? 0 : 8 + units(r.area) * (sm - 1)), l2 = units(main) * (sm + 1.5) + 7 + units(sub) * sm, wide = Math.max(l1, l2);
    // 이름표는 선이 지나지 않는 바깥쪽에: 위아래 역은 위와 아래, 옆 역은 옆. 작은 그림의 옆 역은 자리가 없어 아래에 둡니다
    const middle = Math.abs(p.cos) < 0.3, below = middle ? p.sin > 0 : mini, side = p.cos > 0 ? 1 : -1;
    const at = middle || mini ? { x: Math.min(Math.max(p.x, wide / 2 + 2), W - wide / 2 - 2), y: p.y + (below ? dot + nm + (middle ? 6 : 12) : -dot - sm - 19), a: "middle" } : { x: p.x + side * (dot + 11), y: p.y - 3, a: side > 0 ? "start" : "end" };
    return { r, p, main, full, sub, name, low: at.y + (name.length - 1) * nm * 1.15 + sm + 7, at, wide, left: at.a === "middle" ? at.x - wide / 2 : at.a === "end" ? at.x - wide : at.x };
  });
  const top = Math.min(-R - 6, ...nodes.map((n) => Math.min(n.p.y - dot, n.at.y - nm))) - 14, bottom = Math.max(R + 6, ...nodes.map((n) => Math.max(n.p.y + dot, n.low + 1))) + 14;
  const lines = nodes.map(({ r, p }) => { const a = Math.atan2(p.y, p.x - cx); return `<line class="spoke" data-dept="${esc(r.name)}" x1="${r1(cx + (R - 3) * Math.cos(a))}" y1="${r1((R - 3) * Math.sin(a))}" x2="${r1(p.x - (dot + thick(score(r)) / 2) * Math.cos(a))}" y2="${r1(p.y - (dot + thick(score(r)) / 2) * Math.sin(a))}" stroke-width="${thick(score(r))}" style="--a:${tint(r.area)}"/>`; }).join("");
  const stops = nodes.map(({ r, p, main, full, sub, name, low, at, wide, left }) => { const x0 = Math.min(left, p.x - dot) - 7, x1 = Math.max(left + wide, p.x + dot) + 7, y0 = Math.min(at.y - nm, p.y - dot) - 5, y1 = Math.max(low + 2, p.y + dot) + 5;
    return `<g class="node" data-dept="${esc(r.name)}" data-career="${esc(r.name)}" data-f="node-${size}|${esc(r.name)}" tabindex="0" role="button" aria-label="${r.rank}위 ${esc(r.name)}, ${esc(r.area)} 계열, ${main} ${full}, 자세히 보기" style="--a:${tint(r.area)}"><rect class="ring" x="${r1(x0)}" y="${r1(y0)}" width="${r1(x1 - x0)}" height="${r1(y1 - y0)}" rx="10"/><circle cx="${r1(p.x)}" cy="${r1(p.y)}" r="${dot}"/><text class="rk" x="${r1(p.x)}" y="${r1(p.y + 5.5)}" text-anchor="middle" font-size="16">${r.rank}</text>
      <text x="${r1(at.x)}" y="${r1(at.y)}" text-anchor="${at.a}">${name.map((x, i) => `<tspan class="nm" font-size="${nm}"${i ? ` x="${r1(at.x)}" dy="1.15em"` : ""}>${esc(x)}</tspan>`).join("")}${mini ? "" : `<tspan class="sm" font-size="${sm - 1}" dx="7">${esc(r.area)}</tspan>`}</text><text x="${r1(at.x)}" y="${r1(low)}" text-anchor="${at.a}"><tspan class="sc" font-size="${sm + 1.5}">${main}</tspan><tspan class="sm" font-size="${sm}" dx="6">${sub}</tspan></text></g>`; }).join("");
  // 가운데 역: 줄마다 원 안에 들어가는 가장 큰 글자로. 작은 그림에서 이름이 두 줄이면 마지막 줄(관련 과목 수)은 뺍니다
  const long = hub.some((h) => h.big && halves(h.text).length > 1), rowsIn = hub.slice(0, mini && long ? 2 : 3).flatMap((h) => (h.big ? halves(h.text) : [h.text]).map((text) => ({ text, big: h.big, size: h.big ? h.big * (mini ? 0.78 : 1) : mini ? 13.2 : 14.5 })));
  for (let k = 0; k < 4; k++) { // 줄의 자리를 잡고, 원 밖으로 나가는 줄은 줄이기를 되풀이합니다
    let y = -rowsIn.reduce((a, x) => a + x.size * 1.3, 0) / 2;
    for (const x of rowsIn) { const edge = Math.max(Math.abs(y + x.size * 0.15), Math.abs(y + x.size * 1.12)), room = 2 * Math.sqrt(Math.max((R - 7) ** 2 - edge ** 2, 0)); x.y = y + x.size; y += x.size * 1.3; x.size *= Math.min(1, room / (units(x.text) * x.size)); }
  }
  const words = rowsIn.map((x) => `<text class="${x.big ? "nm" : "sm"}" x="${cx}" y="${r1(x.y)}" text-anchor="middle" font-size="${r1(x.size)}">${esc(x.text)}</text>`).join("");
  return `<svg class="radial ${size}" viewBox="0 ${r1(top)} ${W} ${r1(bottom - top)}" role="group" aria-label="가운데 역에서 ${list.length}개 학과로 이어지는 노선도">${lines}<g class="hub"><circle cx="${cx}" cy="0" r="${R}"/>${words}</g>${stops}</svg>`;
}

// ---------- 목록과 카드에 쓰는 말 ----------
/** 학기들을 짧게: "2학년 1학기, 3학년 1·2학기" */
const when = (terms) => [...new Set(terms.map((t) => t[0]))].map((y) => { const own = [...new Set(terms.filter((t) => t[0] === y))]; return own.length > 1 ? `${y}학년 1·2학기` : TERM_LABEL[own[0]]; }).join(", ");
const count = (names, k) => `${names.slice(0, k).join(", ")}${names.length > k ? ` 외 ${names.length - k}과목` : ""}`;

/** 새로 연관되는 과목. 우리 학교 편제표에 있는 것부터, 그 안에서는 몇몇 학과에만 나오는 과목부터 놓습니다 */
function fresh(ctx, name) {
  const held = [...ctx.held.own, ...ctx.held.auto, ...ctx.held.fixed], cut = compareItems(ctx.index, name, ctx.home === name ? "" : ctx.home, held), look = (c) => ({ c, ...(ctx.offer ? seats(ctx.index.members(c), ctx) : { places: [], taught: [] }) });
  const rank = (x) => (x.places.length ? 0 : x.taught.length ? 1 : 2), idf = (x) => ctx.index.idf.get(x.c), sorted = (list) => list.map(look).sort((a, b) => rank(a) - rank(b) || idf(b) - idf(a));
  return { cut, news: sorted(cut.fresh), rest: sorted(cut.rest.filter((c) => !cut.fresh.includes(c))) };
}
const spot = (ctx, x) => (!ctx.offer ? "" : x.places.length ? when(x.places.map((p) => p.t)) : x.taught.length ? `${when(x.taught)} 시간표` : ctx.label ? "편제표에 없음" : "확인 필요");
function preview(ctx, name, { news }) {
  const title = ctx.home && ctx.home !== name ? "새롭게 연관되는 과목" : "더 알아볼 관련 과목";
  if (!news.length) return ctx.home && ctx.home !== name ? `<span class="new"><i>${title}</i> 없음 <small>모두 ${esc(ctx.home)}에도 있거나 이미 담은 과목이에요</small></span>` : "";
  return `<span class="new"><i>${title}</i> ${news.slice(0, 2).map((x) => `<span>${esc(x.c)}${spot(ctx, x) ? ` <small>${spot(ctx, x)}</small>` : ""}</span>`).join(", ")}${news.length > 2 ? ` <small>외 ${news.length - 2}과목</small>` : ""}</span>`;
}
/** 과목 일치: 고른 관련 과목 / 관련 과목을 고를 수 있던 자리 */
const ratio = (a, x) => { const { room } = a.fair(x.name); return room ? `${x.count}/${room}` : "0"; };
const called = (a, list) => a.mine.used.filter((c) => list.includes(c)).map((c) => (LANGUAGE.includes(c) ? a.mine.from.get(c).join("·") : c));
/** 견준 과목과 이 학과가 어떻게 겹치는지 한두 문장으로. 관련 과목이 아닌 것은 분모에 넣은 것만 적어, 적힌 수가 두 숫자의 차이와 같습니다. have: 내 계획 전체에 있는 관련 과목 수 */
function match(ctx, a, x, have) {
  const { mine } = a, { swap, blind, room } = a.fair(x.name), own = ctx.also.fixed || ctx.also.auto ? "견준" : "직접 선택한";
  return `<span class="say">${x.count === mine.total ? `${own} ${mine.total}과목이 ${mine.total > 1 ? "모두 " : ""}관련돼요.` : x.count === room ? `나머지 ${mine.total - room}과목은 대신 고를 관련 과목이 없었어요.` : `관련 과목이 아닌 것: ${esc(count(called(a, [...swap, ...blind]), 3))}`} <span class="soft">관련 과목 ${x.size}개 중 ${have}개가 내 계획에 있어요</span></span>`;
}
const other = (ctx, area) => (ctx.home && area !== ctx.index.byName.get(ctx.home)?.area ? `<em class="far">다른 계열</em>` : "");

function card(ctx, a, x) {
  const { byDept } = a, home = esc(ctx.home), news = fresh(ctx, x.name);
  return `<li data-dept="${esc(x.name)}" style="--a:${tint(x.area)}"><button type="button" data-career="${esc(x.name)}" data-f="career|${esc(x.name)}"><span class="rk"><span class="sr">순위 </span>${x.rank}</span><span class="who"><b>${esc(x.name)}</b> ${tag(x.area)}${other(ctx, x.area)}</span>
    <span class="big">${byDept ? pct(x.score) : `${ratio(a, x)}<small>과목 일치</small>`}</span>${byDept ? `<span class="say">${x.score >= 1 ? `${home}${end(ctx.home, "과/와")} 관련 과목 구성이 같아요 (${x.count}개)` : `${home}${end(ctx.home, "과/와")} 공통 과목 ${x.count}개`}</span>` : match(ctx, a, x, news.cut.have.length)}${preview(ctx, x.name, news)}<span class="go">자세히 보기 <span aria-hidden="true">→</span></span></button></li>`;
}

// ---------- 결과보다 먼저 보여 줄 것 ----------
/** 몇 과목을 분석했고 무엇을 왜 뺐는지. raw: 켜 둔 종류의 과목 수, out: 자료가 없어 뺀 과목 */
export function counted(ctx, mine) {
  const kinds = [["own", "직접 선택한"], ["fixed", "학교가 정한"], ["auto", "추천으로 담은"]].filter(([k]) => ctx.held[k].length && (k === "own" || ctx.also[k])), raw = kinds.reduce((a, [k]) => a + ctx.held[k].length, 0), out = mine.unknown.length + mine.unrelated.length;
  const joined = [...mine.from].filter(([, list]) => list.length > 1), what = kinds.map(([k, text]) => `${text} ${ctx.held[k].length}과목`).join(", "), all = kinds.length > 1 ? `${what}, 모두 ${raw}과목` : what;
  return { raw, out, joined, text: !raw ? "" : out ? `${all} 중 ${raw - out}과목을 분석했어요.` : `${all}을 모두 분석했어요.` };
}
function basis(ctx, a) {
  const { mine } = a, c = counted(ctx, mine), chips = (list) => esc(list.join(", ")), both = (list) => `${esc(list.join(", "))}${end(list.at(-1), "은/는")}`;
  const why = [mine.unrelated.length && `${both(mine.unrelated)} 학과별 관련 과목 자료가 없어 이번 계산에서 제외했어요.`, mine.unknown.length && `${both(mine.unknown)} 안내서에 없는 과목이라 어느 학과와 관련되는지 알 수 없어 제외했어요.`,
    ...c.joined.map(([k, list]) => `${both(list)} 「${k}」 한 과목으로 셌어요.`), c.joined.length && `그래서 모두 ${mine.total}과목으로 계산했어요.`, ctx.also.fixed && ctx.held.fixed.length && "학교가 정한 과목은 모두가 들어요. 체육을 학기마다 들어서, 넣고 세면 스포츠 쪽 학과가 앞에 오기 쉬워요."].filter(Boolean);
  const few = mine.total && mine.total < FEW ? `고른 과목이 ${mine.total}개뿐이에요. 과목을 하나만 더 담아도 결과가 크게 달라질 수 있어요.` : "";
  const bad = ctx.offer ? planIssues(ctx.model, ctx) : null, todo = bad ? [...bad.crowd, ...bad.stray, ...bad.order] : [], blank = bad?.blank.length ? `${bad.blank.length > 3 ? "선택 그룹이" : `${bad.blank.join(", ")}의 선택 그룹이`} 없어서, 고른 과목을 함께 들을 수 있는지 확인하지 못했어요.` : "";
  const issue = todo.length || (blank && c.raw) ? `<div class="alert${todo.length ? "" : " mild"}"><b>${todo.length ? "아직 신청할 수 있다고 정해진 계획이 아니에요" : "신청할 수 있는지는 아직 몰라요"}</b><ul>${[...todo.slice(0, 4).map(esc), todo.length > 4 && `그 밖에 ${todo.length - 4}가지가 더 있어요. 과목 계획에서 확인하세요.`, blank].filter(Boolean).map((x) => `<li>${x}</li>`).join("")}</ul>${todo.length ? "<p>진로 탐색은 이대로 계속할 수 있어요. 담은 과목은 바꾸지 않았어요.</p>" : ""}</div>` : "";
  const row = (title, list, note = "") => (list.length ? `<dt>${title} <small>${list.length}</small></dt><dd>${chips(list)}${note && `<small>${note}</small>`}</dd>` : "");
  const detail = !c.raw ? "" : `<details class="fold" data-more="career-picks"${ctx.opened.has("career-picks") ? " open" : ""}><summary>분석한 과목과 제외한 과목 보기</summary><dl class="picks">${row("분석한 과목", [...mine.from.values()].flat())}${row("관련 과목 자료가 없는 과목", mine.unrelated, "안내서에 있지만 어느 학과의 관련 과목에도 없어요.")}${row("알 수 없는 과목", mine.unknown, "안내서에 없는 과목이에요.")}${ctx.also.fixed ? "" : row("학교가 정해서 뺀 과목", ctx.held.fixed, "위의 \"학교가 정한 과목\"을 켜면 함께 세요.")}${ctx.also.auto ? "" : row("추천으로 담아서 뺀 과목", ctx.held.auto, "위의 \"추천으로 담은 과목\"을 켜면 함께 세요.")}</dl></details>`;
  return `<div class="basis">${c.text ? `<p class="total"><b>${c.text}</b></p>` : ""}${few ? `<p class="few">${few}</p>` : ""}${why.length ? `<ul class="why-out">${why.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}${issue}${detail}</div>`;
}

/** 개인 기준에서 희망 학과를 목록에 섞지 않고 따로 보여 주는 카드 */
function homeCard(ctx, a) {
  const { home, total } = a.mine;
  if (a.byDept || !home || !total) return "";
  const left = count(called(a, a.fair(home.name).shut), 2), have = compareItems(ctx.index, home.name, "", Object.values(ctx.held).flat()).have.length;
  const say = [!home.count ? "고른 과목 가운데 이 학과의 관련 과목이 없어요." : home.count === total ? `${ctx.also.fixed || ctx.also.auto ? "견준" : "직접 선택한"} ${total}과목이 ${total > 1 ? "모두 " : ""}관련돼요.` : `분석한 ${total}과목 중 ${home.count}과목이 관련 과목이에요.`,
    left && `${esc(left)}${end(left, "은/는")} 대신 고를 관련 과목이 없어서 세지 않았어요.`, `내 계획 전체로는 관련 과목 ${home.size}개 중 ${have}개를 들어요.`, home.count && `많이 겹치는 순으로는 ${ctx.index.n}개 학과 가운데 ${home.at}위예요.`].filter(Boolean).join(" ");
  return `<div class="homecard" style="--a:${tint(home.area)}"><div class="who"><small>현재 희망 학과</small><b>${esc(home.name)}</b> ${tag(home.area)}</div><span class="big">${ratio(a, home)}<small>과목 일치</small></span><p>${say}</p><button type="button" class="btn small" data-career="${esc(home.name)}" data-f="home">자세히 보기</button></div>`;
}

// ---------- 더 찾아보기 ----------
const line = (a, x) => (a.byDept ? pct(x.score) : ratio(a, x));
/** 짧은 목록의 숫자가 무엇인지는 줄마다 적지 않고 위에 한 번만 적습니다 */
const legendOf = (ctx, a) => `동그라미 안은 전체 학과에서의 순위, 오른쪽은 ${a.byDept ? `${esc(ctx.home)}${end(ctx.home, "과/와")} 과목 유사도` : a.grouped ? "관련 과목을 고를 수 있던 자리 가운데 고른 수" : "고른 과목 중 관련된 과목 수"}예요.`;
const small = (a, x) => `<li style="--a:${tint(x.area)}"><button type="button" data-career="${esc(x.name)}" data-f="more|${esc(x.name)}"><span class="rk"><span class="sr">순위 </span>${x.rank}</span><b>${esc(x.name)}</b>${tag(x.area)}<span class="big">${line(a, x)}</span></button></li>`;
function farther(ctx, a) {
  if (!a.byDept && a.mine.total < FEW) return `<p class="soft farther">과목을 ${FEW}개 이상 고르면 다른 계열에서도 찾아볼 수 있어요.</p>`; // 적게 고르면 거의 모든 학과가 절반 넘게 겹칩니다
  const area = ctx.home ? ctx.index.byName.get(ctx.home)?.area : "", groups = elsewhere(a.all, { area, shown: a.rows.map((x) => x.name), ...(a.byDept && { score: a.score }) }), what = a.byDept ? "유사도가 50% 이상인" : `분석한 ${a.mine.total}과목의 절반 이상이 겹치는`;
  return `<div class="farther"><h3>${area ? "다른 계열에서 찾아보기" : "계열마다 더 찾아보기"}</h3>${groups.length ? `<p class="soft">위 목록에 없는 학과 가운데 ${what} 곳을 계열마다 두 곳까지 골랐어요. ${legendOf(ctx, a)}</p><ul class="mores">${groups.flatMap((g) => g.rows).map((x) => small(a, x)).join("")}</ul>` : `<p class="soft">위 목록 밖에는 ${what} ${area ? "다른 계열 " : ""}학과가 없어요.</p>`}</div>`;
}
/** 전체 학과 목록. 펼쳤을 때만 그립니다 */
export function everyDept(ctx, a = analyze(ctx)) {
  const areas = Object.keys(AREAS).filter((x) => a.all.some((r) => r.area === x)), on = areas.includes(ctx.area) ? ctx.area : "", list = a.all.filter((r) => !on || r.area === on), none = ctx.index.n - a.all.length - (ctx.home && (a.byDept || a.mine.home?.count) ? 1 : 0);
  return `<div class="areas" role="group" aria-label="계열별로 보기">${["", ...areas].map((x) => `<button type="button" data-area="${x}" data-f="area|${x}" aria-pressed="${x === on}"${x ? ` style="--a:${tint(x)}"` : ""}>${x || "전체"}</button>`).join("")}</div><p class="soft">${on ? `${on} 계열 ${list.length}곳이에요.` : `겹치는 과목이 있는 ${list.length}곳이에요.${none ? ` 겹치는 과목이 없는 ${none}곳은 뺐어요.` : ""}`} ${legendOf(ctx, a)}</p><ul class="mores">${list.map((x) => small(a, x)).join("")}</ul>`;
}

/** 계산 방법. 지금 보이는 학과들의 실제 값을 함께 적습니다 */
function how(ctx, a) {
  const { index, home } = ctx, { mine, byDept, rows } = a, f = (x) => (Math.round(x * 100) / 100).toFixed(2), top = rows[0], add = (list) => list.reduce((x, c) => x + index.idf.get(c), 0), often = [...index.df].sort((x, y) => y[1] - x[1])[0][0], seldom = top?.shared[0];
  const w = (c) => `${esc(c)}(${index.df.get(c)}개 학과) ${f(index.idf.get(c))}`, p = byDept && top && parts(index, index.byName.get(home).items, index.byName.get(top.name).items);
  const show = !top ? "" : byDept ? `<li>1위 ${esc(top.name)}: 공통 과목의 무게 합 ${f(p.dot)} ÷ √(${esc(home)} ${f(p.a)} × ${esc(top.name)} ${f(p.b)}) = ${pct(top.score)}</li>` : `<li>1위 ${esc(top.name)}: 가중 일치율 ${f(add(top.shared))} ÷ ${f(add(mine.used))} = ${pct(top.share)}, 가중 자카드 ${f(add(top.shared))} ÷ ${f(add(mine.used) + add(index.byName.get(top.name).items) - add(top.shared))} = ${pct(top.jac)}</li>`;
  const table = byDept || !rows.length ? "" : `<div class="scroll"><table><thead><tr><th>학과</th><th>고른 과목 중</th><th>고를 수 있던 자리 중</th><th>가중 일치율</th><th>가중 자카드</th>${home ? `<th>${esc(home)}${end(home, "과/와")} 유사도</th>` : ""}</tr></thead><tbody>${rows.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.count}/${mine.total}</td><td>${ratio(a, x)}</td><td>${pct(x.share)}</td><td>${pct(x.jac)}</td>${home ? `<td>${pct(x.near)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
  return `<details class="fold how" data-more="career-how"${ctx.opened.has("career-how") ? " open" : ""}><summary>계산 방법과 자료 출처</summary><ul>
    <li>서울특별시교육청교육연구정보원의 선택 과목 안내서가 학과 ${index.n}개에 적어 둔 관련 과목만 견줬어요. 성적이나 검사 결과는 쓰지 않아요.</li>
    <li>여러 학과에 나오는 과목은 작게, 몇몇 학과에만 나오는 과목은 크게 세요. 과목의 무게 = ln(전체 학과 수 ÷ 그 과목이 나오는 학과 수)이고, ln은 자연로그예요. 예: ${[...new Set([often, seldom].filter(Boolean))].map(w).join(", ")}</li>
    ${byDept ? "<li>과목 유사도: 두 학과에 함께 나오는 과목의 무게 합을, 두 학과의 무게 합을 곱한 값의 제곱근으로 나눠요(√IDF 코사인 유사도). 구성이 같으면 100%, 겹치는 과목이 없으면 0%예요.</li>"
    : `<li>먼저 겹치는 과목 수를 보고, 같으면 가중 일치율, 그것도 같으면 ${ctx.sort === "near" && home ? "희망 학과와의 유사도, 가중 자카드" : "가중 자카드"} 차례로 견줘요. 점수를 섞어 종합 점수를 만들지 않아요.</li>${a.grouped ? "<li>12/13처럼 적은 숫자: 앞은 겹치는 과목 수, 뒤는 분석한 과목 가운데 그 학과의 관련 과목을 고를 수 있던 자리 수예요. 관련 과목이 아닌 것을 골랐어도 같은 그룹에 아직 담지 않은 관련 과목이 있었으면 세고, 없었으면 세지 않아요. 대신 고를 과목 하나는 한 번만 세요. 순위에는 쓰지 않아요.</li>" : ""}<li>가중 일치율: 고른 과목의 무게 가운데 그 학과와 겹치는 무게예요. 가중 자카드: 고른 과목과 그 학과 관련 과목을 모두 합친 무게 가운데 겹치는 무게예요. 같은 과목이 겹치면 관련 과목이 적은 학과가 앞에 와요.</li>`}
    ${show}<li>점수가 모두 같으면 같은 순위로 두고 가나다순으로 적어요. 제2외국어는 어느 언어든, 몇 개를 고르든 하나로 세요. 1학년 공통 과목은 모두가 배워서 넣지 않아요.</li>
    <li>계산은 이 기기에서만 하고, 고른 과목을 밖으로 보내지 않아요.</li></ul>${table}</details>`;
}

// ---------- 진로 탐색 전체 ----------
export function careerSection(ctx) {
  if (!ctx.offer && !ctx.home) return "";
  const a = analyze(ctx), { byDept, mine, rows } = a, { home, held } = ctx, us = esc(home), on = (x) => `aria-pressed="${x}"`;
  const tabs = [["dept", "희망 학과 기준"], ["mine", "내 선택 과목 기준"]].map(([id, text]) => `<button type="button" data-way="${id}" data-f="way|${id}" ${on(a.tab === id)}>${text}</button>`).join("");
  const near = ctx.sort === "near" && home, tools = byDept || !ctx.offer ? "" : `<div class="tools"><div class="pickone" role="group" aria-label="보는 차례"><button type="button" data-sort="overlap" data-f="sort|overlap" ${on(!near)}>많이 겹치는 순</button><button type="button" data-sort="near" data-f="sort|near" ${on(!!near)}${home ? "" : " disabled"}>${home ? `${us}${end(home, "과/와")} 가까운 순` : "희망 학과와 가까운 순"}</button></div>
      <div class="terms with"><span>함께 셀 과목</span><div>${[["fixed", "학교가 정한 과목"], ["auto", "추천으로 담은 과목"]].map(([k, text]) => `<button type="button" data-with="${k}" data-f="with|${k}" ${on(!!(ctx.also[k] && held[k].length))}${held[k].length ? "" : " disabled"}><i aria-hidden="true">✓</i>${text} ${held[k].length}</button>`).join("")}</div></div>${home ? "" : `<p class="soft">희망 학과를 고르면 그 학과와 가까운 순으로도 볼 수 있어요.</p>`}</div>`;
  const none = byDept ? (home ? "이 학과와 관련 과목이 겹치는 학과가 없어요." : "희망 학과를 고르면 볼 수 있어요. 아직 정하지 못했으면 \"내 선택 과목 기준\"으로 찾아보세요.") : !ctx.offer ? "학교를 고르고 과목을 담으면 볼 수 있어요." : mine.unknown.length + mine.unrelated.length ? "고른 과목이 모두 분석에서 빠져서 견줄 수 없어요. 다른 과목도 담아 보세요." : `직접 선택한 과목이 아직 없어요. 과목 계획에서 과목을 담으면 볼 수 있어요.${held.auto.length || held.fixed.length ? " 위에서 함께 셀 과목을 켜도 볼 수 있어요." : ""}`;
  const score = a.score, say = (x) => (byDept ? [pct(x.score), `공통 ${x.count}과목`] : [ratio(a, x), "과목 일치"]), hub = byDept ? [{ text: "현재 희망 학과" }, { text: home, big: 25 }, { text: `관련 과목 ${ctx.index.byName.get(home)?.items.length}개` }] : [{ text: "내 선택 과목", big: 21 }, { text: `${mine.total}개`, big: 33 }];
  const graph = (size) => radial(rows, hub, { say, score, size }), present = Object.keys(AREAS).filter((x) => rows.some((r) => r.area === x));
  const legend = !rows.length ? "" : `<div class="legend2"><p>${byDept ? "선이 굵을수록 두 학과의 관련 과목 구성이 많이 겹쳐요." : a.grouped ? "앞의 숫자가 뒤의 숫자에 가까울수록 선이 굵어요." : "선이 굵을수록 내가 고른 과목이 많이 포함돼요."} ${[0.25, 0.5, 1].map((x) => `<span class="thick"><i style="height:${thick(x)}px"></i>${x * 100}%</span>`).join("")}</p><p>동그라미 안의 숫자는 순위예요. 1위부터 시계 방향으로 놓았고, 거리와 방향에는 다른 뜻이 없어요. 색은 계열이에요. ${present.map((x) => tag(x)).join("")}</p></div>`;
  // 숫자의 뜻. 노선도를 그리지 않는 좁은 화면에서도 보이도록 범례와 따로 둡니다. 두 숫자가 다른 학과를 예로 듭니다
  const one = rows.find((x) => x.count < a.fair(x.name).room) || rows[0], unit = !one || byDept || !a.grouped ? "" : `<p class="unit"><b>${ratio(a, one)}</b> 관련 과목을 고를 수 있던 ${a.fair(one.name).room}자리${ctx.also.fixed ? "(학교가 정한 관련 과목 포함)" : ""} 중 ${one.count}자리에서 골랐다는 뜻이에요. 대신 고를 관련 과목이 없던 과목은 세지 않아서 뒤의 숫자는 학과마다 달라요.${a.unsure ? " 선택 그룹을 모르는 과목은 모두 셌어요." : ""}</p>`;
  const more = !a.more.length ? "" : `<p class="soft tie">${rows.at(-1).rank}위와 점수가 같은 학과가 ${a.more.length}곳 더 있어요: ${a.more.slice(0, 8).map((n) => `<button type="button" class="link" data-career="${esc(n)}" data-f="tie|${esc(n)}">${esc(n)}</button>`).join(", ")}${a.more.length > 8 ? " 등. 아래 전체 학과에서 모두 볼 수 있어요." : ""}</p>`;
  const all = !rows.length ? "" : `<details class="fold" data-more="career-all" id="career-all"${ctx.opened.has("career-all") ? " open" : ""}><summary>전체 학과 결과 보기 <small>${a.all.length}곳</small></summary><div class="inside">${ctx.opened.has("career-all") ? everyDept(ctx, a) : ""}</div></details>`;
  return `<section id="sec-career"><div class="sec-head"><div><h2>다른 진로도 알아보기</h2><p>지금까지 고른 과목을 살려서 생각해 볼 수 있는 학과를 찾아요. 과목만 견준 결과라, 어떤 학과가 나에게 맞는지는 알려 주지 못해요.</p></div></div>
    <div class="tabs big">${tabs}</div>${tools}${byDept || !ctx.offer ? "" : basis(ctx, a)}${!rows.length ? `<p class="none">${none}</p>` : `${homeCard(ctx, a)}
    <div class="graph">${graph("wide")}${graph("mid")}${graph("mini")}${rows.length > 4 ? `<p class="mini soft">노선도에는 앞의 4곳만 그렸어요. 아래 목록에 ${rows.length}곳이 있어요.</p>` : ""}</div>${legend}${unit}
    <ol class="near" style="--rows:${Math.ceil(rows.length / 2)}">${rows.map((x) => card(ctx, a, x)).join("")}</ol>${more}${farther(ctx, a)}${all}`}${how(ctx, a)}</section>`;
}

// ---------- 학과 상세 창 ----------
/** 여러 창이 함께 쓰는 틀: 위에는 이름과 닫기, 아래에는 단추를 붙여 두고 가운데만 스크롤합니다 */
export const frame = (title, sub, body, buttons) => `<div class="ch"><div><h3 id="d-title" tabindex="-1">${title}</h3><p>${sub}</p></div><button type="button" class="x" data-close aria-label="닫기">✕</button></div><div class="cb" id="d-body">${body}</div><div class="cf">${buttons}</div>`;

/** 학과를 눌렀을 때. 보여 주기만 하고 계획, 희망 학과, 대학은 바꾸지 않습니다. folds: 이용자가 펼치거나 접은 칸 (이름 → 펼침) */
export function careerDialog(ctx, name, folds = new Map()) {
  const { index, home, offer, held, model } = ctx, me = index.byName.get(name), rival = home && home !== name ? home : "", { cut, news, rest } = fresh(ctx, name), mine = byPicks(index, picksOf(held, ctx.also), { dept: home, sort: ctx.sort });
  const hit = [mine.home, ...mine.all].find((x) => x?.name === name), like = rival && nearest(index, rival, { k: 0 }).all.find((x) => x.name === name), has = new Set(cut.have);
  const link = (n, text = n) => (offer && model.byName.has(n) ? `<button type="button" class="link" data-info="${esc(n)}" data-from="${esc(name)}">${esc(text)}</button>` : esc(text)), called = (c, among) => (LANGUAGE.includes(c) ? `${esc(c)}${among.length ? ` (${among.map((n) => link(n)).join(", ")})` : ""}` : link(c));
  const facts = [rival && [like ? pct(like.score) : "0%", `${esc(rival)}${end(rival, "과/와")} 과목 유사도`], mine.total && [ratio({ fair: () => chances(index, mine, ctx).split(me.set) }, { name, count: hit?.count || 0 }), ctx.also.fixed || ctx.also.auto ? "견준 과목 일치" : "선택 과목 일치"], [`${news.length}개`, rival ? "새 관련 과목" : "더 알아볼 관련 과목"]].filter(Boolean);
  // 과목마다: 고를 수 있는 학기와 그룹(계획), 그리고 담을 때 꼭 알아야 할 것
  const told = new Set(), later = new Set(), lost = [], group = (p) => `${TERM_LABEL[p.t]} ${groupName(model, ctx.rules[p.t], p.g)}`;
  const look = (x, inline) => {
    if (!offer) return `<li><b>${called(x.c, [])}</b></li>`;
    const { places, taught } = outlook(model, index.members(x.c), ctx), every = (f) => places.length && places.every(f), full = (p) => `${group(p)}은 ${p.max}과목을 다 골랐어요(${p.full.join(", ")}). 담으려면 그만큼 빼야 해요.`, over = (p) => `${x.c}${end(x.c, "을/를")} 담으면 국어·수학·영어 학점이 졸업 기준의 상한을 ${p.over}학점 넘어요.`;
    const must = [...new Set([...(every((p) => p.full.length) ? places.map(full) : []), ...(every((p) => p.order.some((o) => o.must)) ? places.flatMap((p) => p.order.filter((o) => o.must).map((o) => o.text)) : []), ...(every((p) => p.over) ? places.map(over) : [])])];
    for (const t of must) if (inline) told.add(t); else later.add(t);
    for (const p of places) for (const o of p.order) if (!must.includes(o.text)) later.add(o.text);
    if (!places.length && !taught.length) lost.push(x.c);
    const at = places.length ? places.map((p) => `<span>${esc(group(p))}${p.credit ? ` · ${p.credit}학점` : ""}</span>`).join("") : taught.length ? `<span>${when(taught)} 시간표에 있어요${ctx.label ? ". 선택 그룹에는 없으니 학교에 확인하세요" : ""}</span>` : `<span class="soft">${ctx.label ? "편제표와 시간표" : "시간표"}에서 찾지 못했어요</span>`;
    return `<li><b>${called(x.c, places.flatMap((p) => p.names))}</b><div class="at">${at}</div>${inline ? must.map((t) => `<p class="care">${esc(t)}</p>`).join("") : ""}</li>`;
  };
  const SHOW = 5, rows = news.map((x) => look(x, true)), restRows = rest.map((x) => look(x, false)), issue = offer ? planIssues(model, ctx) : null, now = issue ? [...issue.crowd, ...issue.stray, ...issue.order] : [];
  const fold = (id, title, n, body, open = false) => (n ? `<details class="fold" data-fold="${id}"${folds.get(id) ?? open ? " open" : ""}><summary>${title} <small>${n}</small></summary><div class="inside">${body}</div></details>` : "");
  const names = (list) => `<p>${list.map((n) => (LANGUAGE.includes(index.canon(n)) ? `${link(n)} <small>${esc(index.canon(n))}</small>` : link(n))).join(", ")}</p>`, related = (list) => list.filter((n) => has.has(index.canon(n)));
  const cares = [...[...later].filter((t) => !told.has(t)).map(esc), lost.length && `${ctx.label ? "편제표와 시간표" : "시간표"}에서 찾지 못한 과목: ${esc(lost.join(", "))}. ${issue?.blank.some((t) => t[0] === "3") ? "3학년에 열릴 수도 있으니 학교에 확인하세요." : "온라인학교 등으로 들을 수 있는지 학교에 물어보세요."}`, issue?.blank.length && `${esc(issue.blank.join(", "))}는 선택 그룹이 없거나 꺼 두어서 ${issue.blank.some((t) => t[0] === "3") ? "고를 수 있는지 알 수 없어요" : "시간표만 봤어요"}.`].filter(Boolean);
  const basis = !offer ? "학교를 고르면 어느 학기에 고를 수 있는지 볼 수 있어요." : ctx.example ? "둘러보기용으로 지어낸 그룹 기준이에요. 실제 편제와 달라요." : ctx.label ? `${esc(ctx.label)} 기준이에요. 학교의 계획이라, 실제로 열리는지는 학교에 확인하세요.` : TERMS.some((t) => ctx.rules[t]) ? "내가 넣은 선택 그룹 기준이에요. 실제로 열리는지는 학교에 확인하세요." : `편제표가 없어서 ${model.year}학년도 2학년 시간표로 찾았어요. 고를 수 있는지는 학교에 확인하세요.`;
  const body = `<ul class="facts">${facts.map(([big, text]) => `<li><b>${big}</b><span>${text}</span></li>`).join("")}</ul>
    ${now.length ? `<div class="alert"><b>지금 계획에 먼저 정리할 것이 있어요</b><ul>${now.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join("")}${now.length > 3 ? `<li>그 밖에 ${now.length - 3}가지</li>` : ""}</ul></div>` : ""}
    <h4>${rival ? "새롭게 연관되는 과목" : "더 알아볼 관련 과목"}</h4>${news.length ? `<p class="soft">${rival ? `${esc(rival)}의 관련 과목에는 없고, 내 계획에도 아직 없는 과목이에요. ` : "내 계획에 아직 없는 관련 과목이에요. "}${basis}</p><ul class="subjects">${rows.slice(0, SHOW).join("")}</ul>${fold("news", "나머지 과목도 보기", Math.max(rows.length - SHOW, 0), `<ul class="subjects">${rows.slice(SHOW).join("")}</ul>`)}` : `<p class="soft">${rival ? `없어요. 이 학과의 관련 과목은 모두 ${esc(rival)}에도 있거나 이미 내 계획에 있어요.` : "없어요. 관련 과목이 모두 내 계획에 있어요."}</p>`}
    <div class="folds">${fold("own", "직접 선택한 관련 과목", related(held.own).length, names(related(held.own)))}${fold("auto", "추천으로 담은 관련 과목", related(held.auto).length, names(related(held.auto)))}${fold("fixed", "학교가 정한 관련 과목", related(held.fixed).length, names(related(held.fixed)))}
    ${rival ? fold("shared", `${esc(rival)}${end(rival, "과/와")} 공통 과목`, cut.shared.length, `<p>${cut.shared.map((c) => (has.has(c) ? `<span class="has">${called(c, [])} ✓</span>` : called(c, []))).join(", ")}</p>${cut.shared.some((c) => has.has(c)) ? `<p class="soft">✓는 내 계획에 있는 과목이에요.</p>` : ""}`) : ""}
    ${fold("rest", "아직 담지 않은 공통 과목과 고를 수 있는 학기", restRows.length, `<p class="soft">${basis}</p><ul class="subjects">${restRows.join("")}</ul>`, !news.length)}${fold("cares", "과목 순서·학점에서 주의할 점", cares.length, `<ul class="cares">${cares.map((x) => `<li>${x}</li>`).join("")}</ul>`, later.size > 0)}</div>
    <p class="soft note2">관련 과목은 안내서가 학과와 이어 놓은 과목이에요. 필수 과목도, 대학이 정한 권장과목도 아니에요. 대학별 권장과목은 "견주어 볼 대학"에서 따로 확인하세요.</p>`;
  return frame(esc(name), `${tag(me.area)} 관련 과목 ${me.items.length}개${name === home ? ", 현재 희망 학과" : ""}`, body, `<button type="button" class="btn" data-close>닫기</button>${name === home ? "" : `<button type="button" class="btn main" data-move="${esc(name)}">희망 학과로 ${home ? "변경" : "정하기"}</button>`}`);
}
