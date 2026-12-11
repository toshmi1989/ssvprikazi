/**
 * Проверка клиента lex.uz на ЛОКАЛЬНОМ поддельном сервере. Разметка собрана по заметкам прежнего проекта,
 * поэтому тест проверяет нашу логику, а не соответствие настоящему сайту (для этого есть `npm run lex:probe`).
 */
import http from "node:http";
import assert from "node:assert/strict";

process.env.LEX_BASE = "http://127.0.0.1:3999";
process.env.LEX_MIN_INTERVAL_MS = "0";

const hits: string[] = [];
let flaky = 0;

const row = (id: string, title: string, cls: string) =>
  `<tr class="dd-table__main-item"><td class="dd-table__main-item_number">1</td><td><div class="dd-table__main-left-desc"><a href="/ru/docs/${id}">${title}</a></div>` +
  `<div class="lx_act_state"><i class="fa status_code_${cls}"></i></div><div class="dd-table__main-extra">x</div></td></tr>`;
const search = (rows: string) =>
  `<html><body><div class="refind__result-export__title">По запросу найдено 1 документа(ов)</div><table>${rows}</table></body></html>`;

const card = (status: string, bodyRow: string, mj = "", term = "") =>
  `<table>
   <tr><td class="lbl">Наименование акта</td><td class="codL">Тест акт</td></tr>
   <tr><td class="lbl">Статус акта</td><td class="codL">${status}</td></tr>
   <tr><td class="lbl">Дата прекращения действия</td><td class="codL">${term}</td></tr>
   <tr><td class="lbl">Регистрационный № МЮ</td><td class="codL">${mj.split("|")[0] ?? ""}</td></tr>
   <tr><td class="lbl">Дата регистрации в МЮ</td><td class="codL">${mj.split("|")[1] ?? ""}</td></tr>
   </table><table id="bodyTab"><tbody id="bodyTBody">${bodyRow}</tbody></table>`;

const cell = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join("")}</tr>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  hits.push(u.pathname + u.search);
  const send = (code: number, body: string) => { res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" }); res.end(body); };

  if (u.pathname === "/ru/search/nat") {
    const n = u.searchParams.get("actnum");
    if (n === "477") {
      const good = row("6612635", "Об аттестации", "y").replace("x</div>", "от 18.09.2023 г. № 477</div>") + row("6612637", "Об аттестации (рус)", "y").replace("x</div>", "от 18.09.2023 г. № 477</div>");
      if (u.searchParams.get("from") === "18.09.2023") return send(200, search(good));
      if (u.searchParams.get("from")) return send(200, search(""));
      let junk = "";
      for (let i = 0; i < 15; i++) junk += row(String(9000 + i), "Другой акт", "y").replace("x</div>", "от 05.05.2019 г. № 477</div>");
      return send(200, search(junk + good)); // нужный акт — после 15 чужих
    }
    if (n === "31") return send(200, search(row("8000001", "Об утверждении перечня", "r")));
    if (n === "3600" && u.searchParams.get("regnummj")) return send(200, search(row("8000001", "Об утверждении перечня", "r")));
    if (n === "flaky") { if (flaky++ < 1) return send(503, "busy"); return send(200, search(row("1", "ok", "y"))); }
    return send(200, search(""));
  }
  const m = /^\/ru\/actinfo\/card1\/(\d+)$/.exec(u.pathname);
  if (m) {
    if (+m[1] >= 9000 && +m[1] < 9100)
      return send(200, card("Действующий", cell("Другой орган", "Министр", "05.05.2019", "477", "г. Ташкент")));
    if (m[1] === "6612635" || m[1] === "6612637")
      return send(200, card("Действующий", cell("Кабинет Министров", "Премьер-министр А. Арипов", "18.09.2023", "477", "г. Ташкент")));
    if (m[1] === "8000001")
      return send(200, card("Утративший силу", cell("Минздрав", "Министр", "03.01.2025", "31", "г. Ташкент"), "3600|17.01.2025", "26.02.2026"));
    return send(404, "<title>404. Страница не найдена.</title>");
  }
  if (u.pathname === "/ru/docs/8000001" && u.searchParams.get("type") === "doc") {
    return send(200, `<body><div id="divCont"><div class="ACT_TEXT"><div name="111" id="111">1. Текст.</div></div></div></body>`);
  }
  if (u.pathname === "/ru/docs/6612635") {
    return send(200, `<html><body><div class="dropdown-menu lx_date_ddm" id="lx_var_t">
      <div class="dropdown-menu__item lx_date_link">22.01.2027</div>
      <div class="dropdown-menu__item lx_date_selected stopProp">16.09.2026</div>
      <div class="dropdown-menu__item lx_date_link">20.09.2023</div></div><div id="divCont"></div></body></html>`);
  }
  if (u.pathname === "/ru/docs/8000001") {
    return send(200, `<html><body><div class="act_warning">Акт утратил силу 26.02.2026</div>
      <div class="dropdown-menu lx_date_ddm" id="lx_var_t">
        <div class="dropdown-menu__item lx_date_link">22.01.2027</div>
        <div class="dropdown-menu__item lx_date_selected stopProp">16.09.2026</div></div>
      <span onclick="openUrl('/ru/docs/6612637')">Рус</span><div id="divCont"></div></body></html>`);
  }
  send(404, "<title>404</title>");
});

async function main() {
  await new Promise<void>((r) => server.listen(3999, r));
  const { verifyReference } = await import("../src/lib/lex/verify");
  const { searchActs, getCard, getPageInfo, getDocumentText } = await import("../src/lib/lex/client");
  const { pool } = await import("../src/lib/db");
  await pool.query("delete from lex_cache");

  // поиск и разбор выдачи
  const s = await searchActs({ actnum: "477" });
  assert.equal(s.total, 1); assert.equal(s.rows.length, 17); assert.equal(s.rows[0].state, "in_force");
  const lost = await searchActs({ actnum: "31" });
  assert.equal(lost.rows[0].state, "lost_force");

  // карточка и 404
  const c = await getCard("8000001");
  assert.equal(c?.status, "lost_force"); assert.equal(c?.terminationDate, "26.02.2026");
  assert.equal(c?.mjNumber, "3600"); assert.equal(c?.bodies[0].number, "31"); assert.equal(c?.bodies[0].date, "03.01.2025");
  assert.equal(await getCard("999"), null);

  // страница: предупреждение, редакции, выбранная ≠ верхняя
  const p = await getPageInfo("8000001");
  assert.match(p!.warning!, /утратил силу/); assert.equal(p!.editions.find((e) => e.selected)?.date, "16.09.2026");
  assert.equal(p!.langLinks[0].path, "/ru/docs/6612637");

  // текст через выгрузку (общий парсер)
  const t = await getDocumentText("8000001");
  assert.equal(t!.clauses[0].anchor_id, "111");

  // проверка ссылок
  const v1 = await verifyReference({ raw: "ВМ 18.09.2023 № 477", number: "477", date: "18.09.2023" });
  assert.equal(v1.verdict, "in_force"); assert.equal(v1.lex_id, "6612635");
  assert.match(v1.detail, /действующая редакция от 16\.09\.2026/); assert.match(v1.detail, /22\.01\.2027/);
  assert.ok(hits.some((h) => h.includes("from=18.09.2023")), "поиск должен идти с фильтром по дате");
  // без даты: нужный акт стоит за 15 чужими, но ранжирование по «extra» и номеру его находит
  const v1b = await verifyReference({ raw: "№ 477 от 18.09.2023", number: "477" , date: undefined });
  assert.equal(v1b.verdict, "ambiguous"); assert.match(v1b.detail, /Укажите в проекте дату/);
  const v2 = await verifyReference({ raw: "приказ № 31 от 03.01.2025", number: "31", date: "03.01.2025" });
  assert.equal(v2.verdict, "lost_force"); assert.match(v2.detail, /26\.02\.2026/);
  // номер из заголовка (рег. № МЮ) тоже находит акт
  const v3 = await verifyReference({ raw: "рег. № 3600", mj_number: "3600" });
  assert.equal(v3.verdict, "lost_force");
  // неверная дата при совпавшем номере: должен быть не_найден, а не «действует»
  const v4 = await verifyReference({ raw: "№ 477 от 01.01.2020", number: "477", date: "01.01.2020" });
  assert.equal(v4.verdict, "ambiguous"); assert.match(v4.detail, /05\.05\.2019/);
  const v5 = await verifyReference({ raw: "№ 999", number: "999" });
  assert.equal(v5.verdict, "not_found");

  // кеш: повторный запрос не идёт на сервер
  const before = hits.length;
  await verifyReference({ raw: "ВМ 18.09.2023 № 477", number: "477", date: "18.09.2023" });
  assert.equal(hits.length, before, "повтор должен браться из кеша");

  // повтор на 503
  const f = await searchActs({ actnum: "flaky" });
  assert.equal(f.rows.length, 1);

  console.log("lex: все проверки на поддельном сервере пройдены");
  await pool.query("delete from lex_cache");
  await pool.end(); server.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
