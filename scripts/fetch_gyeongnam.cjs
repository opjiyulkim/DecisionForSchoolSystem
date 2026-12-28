// 경남 고교학점제 누리집에서 학교별 교육과정 편성표(PDF)를 받습니다. 사용법: node scripts/fetch_gyeongnam.cjs <폴더>
// 파일이 화면의 내려받기 단추로만 열려서, 브라우저(Playwright)로 학교마다 화면을 새로 열고 단추를 누릅니다. 한 번에 한 학교씩이라 30분쯤 걸립니다.
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const SITE = "https://www.gne.go.kr/h-creditsystem/education/schul/BD_selectSchulBbsMap.do", folder = path.join(process.argv[2], "gn"), LIST = path.join(process.argv[2], "gn-list.json");
const now = () => new Date().toISOString().slice(11, 19);
(async () => {
  fs.mkdirSync(folder, { recursive: true });
  const browser = await chromium.launch(), rows = [];
  const open = async () => {
    const context = await browser.newContext({ locale: "ko-KR", acceptDownloads: true }), page = await context.newPage(); page.on("dialog", (d) => d.accept());
    await page.route(/\.(png|jpe?g|gif|woff2?|mp4)(\?|$)/, (r) => r.abort());
    await page.goto(SITE, { timeout: 60000, waitUntil: "domcontentloaded" }); await page.waitForFunction(() => window.jQuery && typeof loadSchulDetail === "function" && typeof RAONKUpload === "function", null, { timeout: 60000 }); return page;
  };
  const first = await open(), schools = await first.evaluate(async () => (await $.ajax({ url: "ND_selectSchulList.do", type: "post", dataType: "json", data: { q_searchVal: "" } })).value.map((s) => ({ id: String(s.regSn), name: s.schulNm, area: s.schulAreaNm || "" })));
  const found = await first.evaluate(async (list) => { // 학교마다 올린 파일의 이름과 크기
    const out = []; for (const s of list) { try { const v = (await $.ajax({ url: "ND_selectSchulDetail.do", type: "post", dataType: "json", data: { schulNm: s.name, schulArea: s.area } })).value, f = v.bbs?.fileList1?.[0]; if (f) out.push({ ...s, year: v.crtrYr, file: f.orgnlFileNm, size: f.byteFileSz }); } catch { /* 올린 자료가 없는 학교 */ } } return out;
  }, schools);
  await first.context().close(); console.log(now(), "학교", schools.length, "가장 새 입학 연도의 파일이 있는 학교", found.length);
  const good = (f, s) => fs.existsSync(f) && fs.statSync(f).size === s.size && fs.readFileSync(f).subarray(0, 4).toString() === "%PDF";
  for (const s of found) {
    const file = path.join(folder, `${s.id}.pdf`);
    for (let turn = 1; turn <= 3 && !good(file, s); turn++) {
      let page;
      try {
        page = await open(); await page.evaluate(({ name, area }) => { loadSchulDetail(name, area); $("#schulContentList").hide(); $("#schulDetail").show(); }, s);
        const button = page.locator("#schulBbsTbody td:nth-child(3) button"); await button.waitFor({ timeout: 20000 }); await page.waitForTimeout(400); // 셋째 칸이 가장 새 입학 연도
        const [d] = await Promise.all([page.waitForEvent("download", { timeout: 45000 }), button.click()]); await d.saveAs(file);
        if (!good(file, s)) throw new Error("크기가 다르거나 PDF가 아님");
      } catch (e) { console.log(now(), s.name, `${turn}번째 실패`, String(e.message).split("\n")[0].slice(0, 90)); }
      await page?.context().close();
    }
    if (good(file, s)) rows.push({ id: s.id, name: s.name, year: s.year, file: s.file });
    if (rows.length % 10 === 0) console.log(now(), "받음", rows.length);
  }
  fs.writeFileSync(LIST, JSON.stringify(rows)); console.log(now(), "받은 학교", rows.length, "/", found.length); await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
