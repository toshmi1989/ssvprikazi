import { docUrl, getCard, getPageInfo, searchActs } from "./client";
import type { Card, SearchRow } from "./parse";

export type RefInput = {
  raw: string;
  number?: string; // номер акта («477», «ПҚ-3666»)
  date?: string; // DD.MM.YYYY
  mj_number?: string; // регистрационный номер Минюста
  title_hint?: string;
};

export type Verdict = "in_force" | "lost_force" | "inactive" | "not_found" | "ambiguous" | "error";

export type RefResult = {
  raw: string;
  verdict: Verdict;
  lex_id: string | null;
  title: string | null;
  url: string | null;
  detail: string;
};

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[\s\-–—№#]/g, "");

/** Совпадение карточки со ссылкой. Номер приказа и рег. номер МЮ — разные вещи, проверяем оба. */
export function match(card: Card, ref: RefInput) {
  const nums = [ref.number, ref.mj_number].filter(Boolean).map(norm);
  const cardNums = [...card.bodies.map((b) => norm(b.number)), norm(card.mjNumber)].filter(Boolean);
  const numberOk = nums.length > 0 && nums.some((n) => cardNums.includes(n));
  const dates = [...card.bodies.map((b) => b.date), card.mjDate].filter(Boolean);
  const dateOk = !!ref.date && dates.includes(ref.date);
  let titleOk = false;
  if (ref.title_hint && card.title) {
    const words = ref.title_hint.toLowerCase().split(/\s+/).filter((w) => w.length > 4);
    const t = card.title.toLowerCase();
    titleOk = words.length > 0 && words.filter((w) => t.includes(w.slice(0, Math.max(4, w.length - 2)))).length / words.length >= 0.6;
  }
  return { numberOk, dateOk, titleOk, dates: dates as string[] };
}

/** Номера актов повторяются из года в год: если дата указана, она обязана совпасть. */
export function score(card: Card, ref: RefInput): number {
  const m = match(card, ref);
  if (ref.date && !m.dateOk) return 0;
  return (m.numberOk ? 3 : 0) + (m.dateOk ? 2 : 0) + (m.titleOk ? 1 : 0);
}

const STATUS_TEXT: Record<string, string> = {
  in_force: "действует",
  lost_force: "утратил силу",
  inactive: "не действует",
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Строка выдачи содержит дату и номер на всех языках («от 30.07.2025 г. № 477», «30.07.2025 йилдаги 477-сон»),
 * поэтому кандидатов можно ранжировать без запроса карточек.
 */
export function rankRows(rows: SearchRow[], ref: RefInput): SearchRow[] {
  const numbers = [ref.number, ref.mj_number].filter(Boolean) as string[];
  const rank = (r: SearchRow) => {
    let s = 0;
    if (ref.date && r.extra.includes(ref.date)) s += 2;
    if (numbers.some((n) => new RegExp(`(?<![\\w])${esc(n)}(?![\\w])`).test(r.extra))) s += 1;
    return s;
  };
  return [...rows].map((r, i) => ({ r, i, s: rank(r) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.r);
}

const toDate = (d: string) => {
  const [dd, mm, yy] = d.split(".").map(Number);
  return new Date(yy, mm - 1, dd);
};

/** Редакция, действующая сегодня, и будущие изменения (в списке редакций сайта бывают даты в будущем). */
async function editionNote(id: string): Promise<string | null> {
  try {
    const info = await getPageInfo(id);
    if (!info || info.editions.length === 0) return null;
    const now = new Date();
    const cur = info.editions.find((e) => e.selected);
    const future = info.editions.filter((e) => toDate(e.date) > now).map((e) => e.date);
    const parts = [];
    if (cur) parts.push(`действующая редакция от ${cur.date}`);
    if (future.length) parts.push(`ожидаются изменения с ${future.join(", ")}`);
    return parts.join("; ") || null;
  } catch {
    return null; // примечание о редакциях — дополнение, а не условие проверки
  }
}

export async function verifyReference(ref: RefInput): Promise<RefResult> {
  const base = { raw: ref.raw, lex_id: null, title: null, url: null };
  try {
    const rows = new Map<string, SearchRow>();
    const add = (rs: SearchRow[]) => rs.forEach((r) => rows.set(r.id, r));

    if (ref.mj_number) add((await searchActs({ actnum: ref.mj_number, regnummj: true })).rows);
    if (ref.number) {
      // дата в фильтре — дата принятия; если в проекте указана дата регистрации, фильтр даст пусто, и мы повторим без него
      if (ref.date) add((await searchActs({ actnum: ref.number, from: ref.date, to: ref.date })).rows);
      if (!ref.date || rows.size === 0) add((await searchActs({ actnum: ref.number })).rows);
    }
    if (rows.size === 0 && ref.title_hint) add((await searchActs({ searchtitle: ref.title_hint })).rows);
    if (rows.size === 0) return { ...base, verdict: "not_found", detail: "Поиск lex.uz ничего не нашёл. Проверьте номер, дату и вид акта." };

    const needScore = ref.number || ref.mj_number ? 3 : 1;
    const ranked = rankRows([...rows.values()], ref);

    // без даты номеру отвечают разные акты разных лет; их даты видны прямо в выдаче (карточки не нужны)
    if (!ref.date && !ref.mj_number && ref.number) {
      const numRe = new RegExp(`(?<![\\w])${esc(ref.number)}(?![\\w])`);
      const dates = [...new Set(ranked.filter((r) => numRe.test(r.extra)).flatMap((r) => r.extra.match(/\d{2}\.\d{2}\.\d{4}/g) ?? []))];
      if (dates.length > 1) {
        return {
          ...base,
          verdict: "ambiguous",
          lex_id: ranked[0].id,
          title: ranked[0].title,
          url: docUrl(ranked[0].id),
          detail: `Номеру соответствует несколько актов (даты: ${dates.slice(0, 8).join(", ")}${dates.length > 8 ? "…" : ""}). Укажите в проекте дату акта.`,
        };
      }
    }
    const scored: { id: string; card: Card; s: number }[] = [];
    for (const r of ranked.slice(0, 6)) {
      const card = await getCard(r.id);
      if (card) scored.push({ id: r.id, card, s: score(card, ref) });
      // один акт = несколько id по языкам с одинаковым статусом; двух подтверждённых совпадений достаточно
      if (scored.filter((x) => x.s >= needScore).length >= 2) break;
    }
    scored.sort((a, b) => b.s - a.s);
    const top = scored.filter((x) => x.s === scored[0]?.s && x.s >= needScore);
    if (top.length === 0) {
      // номер совпал, а дата нет: покажем, что нашёл сайт, чтобы автор исправил опечатку
      const same = scored.filter((x) => match(x.card, ref).numberOk);
      if (same.length && ref.date) {
        const dates = [...new Set(same.flatMap((x) => match(x.card, ref).dates))];
        return {
          ...base,
          verdict: "ambiguous",
          lex_id: same[0].id,
          title: same[0].card.title,
          url: docUrl(same[0].id),
          detail: `Акт с таким номером есть, но дата в проекте (${ref.date}) не совпала. На lex.uz: ${dates.join(", ") || "даты нет"}. Проверьте реквизиты.`,
        };
      }
      return { ...base, verdict: "not_found", detail: `Найдено кандидатов: ${rows.size}, но номер и дата ни у одного не совпали.` };
    }
    // язык версии не важен, но для ссылки удобнее русская/узбекская страница, а не английская
    const best = top.find((t) => !/англ/i.test(t.card.languages ?? "")) ?? top[0];
    const statuses = new Set(top.map((t) => t.card.status));
    const title = best.card.title ?? null;
    const common = { raw: ref.raw, lex_id: best.id, title, url: docUrl(best.id) };
    if (statuses.size > 1 || best.card.status === "unknown") {
      return { ...common, verdict: "ambiguous", detail: "Статус не удалось определить однозначно. Откройте карточку на lex.uz." };
    }
    const parts = [`Статус на lex.uz: ${best.card.statusText ?? STATUS_TEXT[best.card.status]}`];
    if (best.card.terminationDate) parts.push(`дата прекращения действия: ${best.card.terminationDate}`);
    if (best.card.mjNumber) parts.push(`рег. № МЮ ${best.card.mjNumber}${best.card.mjDate ? " от " + best.card.mjDate : ""}`);
    if (best.card.status === "in_force") {
      const ed = await editionNote(best.id);
      if (ed) parts.push(ed);
    }
    return { ...common, verdict: best.card.status, detail: parts.join("; ") };
  } catch (e) {
    return { ...base, verdict: "error", detail: e instanceof Error ? e.message : "Ошибка запроса к lex.uz" };
  }
}
