/**
 * Разбор страниц lex.uz. Селекторы взяты из заметок прежнего проекта (lexbot);
 * пометка в каждом месте: что именно подтверждено живым сайтом, а что нет.
 */
import { parse } from "node-html-parser";

const clean = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
const DATE = /^\d{2}\.\d{2}\.\d{4}$/;

export type SearchRow = {
  id: string;
  title: string;
  state: "in_force" | "lost_force" | "inactive" | "unknown";
  extra: string;
};

/** Выдача поиска: tr.dd-table__main-item; статус — класс иконки status_code_{y|r|n}. */
export function parseSearch(html: string): { total: number | null; rows: SearchRow[] } {
  const root = parse(html);
  const head = clean(root.querySelector(".refind__result-export__title")?.text ?? "");
  const m = /найдено\s+([\d\s]+)\s+документ/i.exec(head);
  const total = m ? Number(m[1].replace(/\s/g, "")) : null;

  const rows: SearchRow[] = [];
  for (const tr of root.querySelectorAll("tr.dd-table__main-item")) {
    const a = tr.querySelector(".dd-table__main-left-desc a");
    const href = a?.getAttribute("href") ?? "";
    const idm = /\/docs\/(-?\d+)/.exec(href);
    if (!a || !idm) continue;
    const cls = tr.querySelector(".lx_act_state i")?.getAttribute("class") ?? "";
    const state = /status_code_y/.test(cls)
      ? "in_force"
      : /status_code_r/.test(cls)
        ? "lost_force"
        : /status_code_n/.test(cls)
          ? "inactive"
          : "unknown";
    rows.push({ id: idm[1], title: clean(a.text), state, extra: clean(tr.querySelector(".dd-table__main-extra")?.text ?? "") });
  }
  return { total, rows };
}

export type Card = {
  title: string | null;
  form: string | null;
  status: "in_force" | "lost_force" | "inactive" | "unknown";
  statusText: string | null;
  effectiveDate: string | null;
  terminationDate: string | null;
  mjNumber: string | null;
  mjDate: string | null;
  languages: string | null;
  bodies: { name: string; date: string | null; number: string | null }[];
};

function statusOf(text: string | null): Card["status"] {
  const t = (text ?? "").toLowerCase();
  if (t.startsWith("утративш")) return "lost_force";
  if (t.startsWith("не действ")) return "inactive";
  if (t.startsWith("действ")) return "in_force";
  return "unknown";
}

/**
 * Карточка card1: ячейка-подпись td.lbl, значение — следующая ячейка (подтверждено пробами 09, 18).
 * Порядок колонок в блоке «Органы, принявшие акт» неизвестен, поэтому дату и номер ищем по виду.
 */
export function parseCard1(html: string): Card {
  const root = parse(html);
  const fields = new Map<string, string>();
  for (const lbl of root.querySelectorAll("td.lbl")) {
    const row = lbl.parentNode;
    const cells = row?.childNodes.filter((n) => n.nodeType === 1) ?? [];
    const i = cells.indexOf(lbl);
    const val = cells[i + 1];
    const key = clean(lbl.text).replace(/[:：]$/, "").toLowerCase();
    if (key && val) fields.set(key, clean(val.text));
  }
  const get = (...prefixes: string[]) => {
    for (const [k, v] of fields) if (prefixes.some((p) => k.startsWith(p))) return v || null;
    return null;
  };
  const date = (v: string | null) => (v && DATE.test(v) ? v : null);

  const bodies: Card["bodies"] = [];
  for (const tr of root.querySelectorAll("#bodyTBody tr")) {
    const cells = tr.querySelectorAll("td").map((c) => clean(c.text));
    if (cells.length === 0) continue;
    const di = cells.findIndex((c) => DATE.test(c));
    bodies.push({
      name: cells.find((c) => !/^\d+$/.test(c)) ?? "", // первая ячейка — порядковый номер строки
      date: di >= 0 ? cells[di] : null,
      number: di >= 0 ? (cells[di + 1] || null) : null,
    });
  }

  const statusText = get("статус акта");
  return {
    title: get("наименование акта"),
    form: get("форма акта", "вид акта"),
    status: statusOf(statusText),
    statusText,
    effectiveDate: date(get("дата вступления в силу")),
    terminationDate: date(get("дата прекращения действия")),
    mjNumber: get("регистрационный № мю", "регистрационный №мю"),
    mjDate: date(get("дата регистрации в мю")),
    languages: get("язык акта"),
    bodies,
  };
}

export type PageInfo = {
  isDocument: boolean;
  warning: string | null;
  editions: { date: string; selected: boolean }[];
  langLinks: { label: string; path: string }[];
};

/** Страница документа: признак настоящей страницы, предупреждение «Акт утратил силу», список редакций. */
export function parsePage(html: string): PageInfo {
  const isDocument = html.includes('id="divCont"');
  const root = parse(html);
  const warning = clean(root.querySelector("div.act_warning")?.text ?? "") || null;

  const editions: PageInfo["editions"] = [];
  const first = root.querySelector("#lx_var_t") ?? root.querySelector("div.lx_date_ddm");
  for (const it of first?.querySelectorAll(".dropdown-menu__item") ?? []) {
    const d = clean(it.text);
    if (DATE.test(d)) editions.push({ date: d, selected: (it.getAttribute("class") ?? "").includes("lx_date_selected") });
  }

  const langLinks: PageInfo["langLinks"] = [];
  for (const el of root.querySelectorAll("[onclick*='openUrl']")) {
    const m = /openUrl\('([^']+)'\)/.exec(el.getAttribute("onclick") ?? "");
    if (m && /\/docs\/-?\d+/.test(m[1])) langLinks.push({ label: clean(el.text), path: m[1] });
  }
  return { isDocument, warning, editions, langLinks };
}
