import { lexGet } from "./http";
import { parseCard1, parsePage, parseSearch, type Card, type PageInfo, type SearchRow } from "./parse";
import { parseLex, type Clause } from "../regulations";

export const PUBLIC_BASE = "https://lex.uz";
export const docUrl = (id: string, anchor?: string | null) =>
  `${PUBLIC_BASE}/ru/docs/${id}${anchor ? "#" + anchor : ""}`;

export type SearchParams = {
  actnum?: string;
  regnummj?: boolean; // actnum — это регистрационный номер Минюста
  searchtitle?: string;
  query?: string;
  exact?: boolean;
  form_id?: number;
  body_id?: number;
  status?: "Y" | "R" | "N";
  lang?: number;
  /** дата принятия, формат ДД.ММ.ГГГГ (подтверждено на живом сайте; ISO-формат даёт 404) */
  from?: string;
  to?: string;
};

/** Поиск по национальному законодательству (раздел nat), первая страница выдачи (20 строк). */
export async function searchActs(p: SearchParams): Promise<{ total: number | null; rows: SearchRow[] }> {
  const q = new URLSearchParams();
  if (p.query) q.set("query", p.query.slice(0, 100));
  if (p.query && p.exact) q.set("exact", "1");
  if (p.searchtitle) q.set("searchtitle", p.searchtitle.slice(0, 100));
  if (p.actnum) q.set("actnum", p.actnum.slice(0, 30));
  if (p.actnum && p.regnummj) q.set("regnummj", "1");
  if (p.form_id) q.set("form_id", String(p.form_id));
  if (p.body_id) q.set("body_id", String(p.body_id));
  if (p.status) q.set("status", p.status);
  if (p.lang) q.set("lang", String(p.lang));
  if (p.from) q.set("from", p.from);
  if (p.to) q.set("to", p.to);
  const r = await lexGet(`/ru/search/nat?${q.toString()}`);
  if (r.status !== 200) throw new Error(`Поиск lex.uz вернул HTTP ${r.status}`);
  return parseSearch(r.body);
}

/** Карточка акта: статус, даты, номера. null — документа нет (404). */
export async function getCard(id: string): Promise<Card | null> {
  const r = await lexGet(`/ru/actinfo/card1/${id}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`Карточка ${id}: HTTP ${r.status}`);
  return parseCard1(r.body);
}

/** Страница документа: предупреждение о статусе и список редакций (включая будущие). */
export async function getPageInfo(id: string, ondate?: string): Promise<PageInfo | null> {
  const r = await lexGet(`/ru/docs/${id}${ondate ? `?ONDATE=${ondate}` : ""}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`Документ ${id}: HTTP ${r.status}`);
  const info = parsePage(r.body);
  return info.isDocument ? info : null;
}

/**
 * Текст документа через выгрузку ?type=doc (HTML для Word). Формат тот же, что у файлов, которые
 * вы загружали вручную, поэтому разбирается тем же парсером. Якоря абзацев совпадают с lex.uz.
 */
export async function getDocumentText(id: string, ondate?: string): Promise<{ clauses: Clause[]; lexDocId: string | null } | null> {
  const r = await lexGet(`/ru/docs/${id}?type=doc${ondate ? `&ONDATE=${ondate}` : ""}`, { ttlHours: 24 * 7 });
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error(`Выгрузка ${id}: HTTP ${r.status}`);
  const parsed = parseLex(r.body);
  return parsed.clauses.length ? { clauses: parsed.clauses, lexDocId: id } : null;
}
