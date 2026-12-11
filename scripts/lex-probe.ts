/**
 * Зонд: сверяет наши парсеры с НАСТОЯЩИМ lex.uz. Запускать на своём компьютере:
 *   npm run lex:probe            (по умолчанию: акт № 477)
 *   npm run lex:probe -- 31      (любой номер акта)
 * Складывает сырые ответы в ./lex-probe/ и печатает отчёт. Папку lex-probe/ пришлите Claude.
 * База данных не нужна.
 */
process.env.LEX_NO_CACHE = "1";
import fs from "node:fs";
import path from "node:path";
import { lexGet } from "../src/lib/lex/http";
import { parseCard1, parsePage, parseSearch } from "../src/lib/lex/parse";
import { parseLex } from "../src/lib/regulations";

const OUT = path.join(process.cwd(), "lex-probe");
fs.mkdirSync(OUT, { recursive: true });
const lines: string[] = [];
const log = (s: string) => { console.log(s); lines.push(s); };
const save = (name: string, body: string) => fs.writeFileSync(path.join(OUT, name), body, "utf8");
const check = (ok: boolean, what: string) => log(`${ok ? "OK  " : "FAIL"} ${what}`);

async function main() {
  const actnum = process.argv[2] ?? "477";
  log(`Зонд lex.uz, ${new Date().toISOString()}, actnum=${actnum}`);

  const s = await lexGet(`/ru/search/nat?actnum=${encodeURIComponent(actnum)}`);
  save("01_search.html", s.body);
  const sr = parseSearch(s.body);
  log(`поиск: HTTP ${s.status}, строк ${sr.rows.length}, всего ${sr.total}`);
  check(s.status === 200 && sr.rows.length > 0, "выдача поиска разобрана");
  check(sr.total !== null, "найден счётчик «найдено N документов»");
  for (const r of sr.rows.slice(0, 5)) log(`   ${r.id} [${r.state}] ${r.title.slice(0, 70)}`);
  const id = sr.rows[0]?.id;
  if (!id) { log("Нет id для дальнейших проверок."); fs.writeFileSync(path.join(OUT, "report.txt"), lines.join("\n")); return; }

  const c = await lexGet(`/ru/actinfo/card1/${id}`);
  save("02_card1.html", c.body);
  const card = parseCard1(c.body);
  log(`карточка ${id}: HTTP ${c.status}`);
  log("   " + JSON.stringify(card));
  check(card.status !== "unknown", "статус распознан");
  check(card.bodies.length > 0 && !!card.bodies[0].number && !!card.bodies[0].date, "орган, дата и номер распознаны");
  check(!!card.title, "название распознано");

  const p = await lexGet(`/ru/docs/${id}`);
  save("03_page.html", p.body);
  const pi = parsePage(p.body);
  log(`страница ${id}: HTTP ${p.status}, divCont=${pi.isDocument}, предупреждение=${JSON.stringify(pi.warning)}, редакций ${pi.editions.length}`);
  check(pi.isDocument, "страница документа опознана (#divCont)");
  check(pi.editions.length > 0, "список редакций найден");
  log(`   выбранная редакция: ${pi.editions.find((e) => e.selected)?.date ?? "не найдена"}; языковые ссылки: ${pi.langLinks.map((l) => l.label + "=" + l.path).join(", ")}`);

  const d = await lexGet(`/ru/docs/${id}?type=doc`);
  save("04_export.doc.html", d.body);
  const parsed = parseLex(d.body);
  log(`выгрузка ?type=doc: HTTP ${d.status}, ${d.body.length} байт, абзацев ${parsed.clauses.length}, с якорями ${parsed.clauses.filter((x) => x.anchor_id).length}`);
  check(parsed.clauses.length > 0, "выгрузка разобрана нашим парсером");
  const anchorOnPage = parsed.clauses.find((x) => x.anchor_id && p.body.includes(`id="${x.anchor_id}"`));
  check(!!anchorOnPage, "якоря выгрузки совпадают с id на странице документа");

  const dead = await lexGet(`/ru/docs/1`);
  log(`несуществующий документ: HTTP ${dead.status}, divCont=${dead.body.includes('id="divCont"')}`);

  const t = await lexGet(`/ru/search/nat?searchtitle=${encodeURIComponent("аттестация")}&status=R`);
  save("05_search_lost.html", t.body);
  const tr = parseSearch(t.body);
  log(`поиск утративших силу: строк ${tr.rows.length}, состояния: ${[...new Set(tr.rows.map((r) => r.state))].join(",")}`);
  check(tr.rows.length > 0 && tr.rows.every((r) => r.state === "lost_force"), "status=R даёт status_code_r");

  const rep = path.join(OUT, "report.txt");
  fs.writeFileSync(rep, lines.join("\n"), "utf8");
  console.log(`\nОтчёт и сырые ответы: ${OUT}`);
}
main().catch((e) => { log("ОШИБКА: " + (e instanceof Error ? e.message : e)); fs.writeFileSync(path.join(OUT, "report.txt"), lines.join("\n")); process.exit(1); });
