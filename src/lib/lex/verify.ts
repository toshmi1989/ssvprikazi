import { docUrl, getCard, searchActs } from "./client";
import type { Card } from "./parse";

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

export async function verifyReference(ref: RefInput): Promise<RefResult> {
  const base = { raw: ref.raw, lex_id: null, title: null, url: null };
  try {
    const found = new Map<string, string>(); // id -> title
    const add = (rows: { id: string; title: string }[]) => rows.forEach((r) => found.set(r.id, r.title));

    if (ref.mj_number) add((await searchActs({ actnum: ref.mj_number, regnummj: true })).rows);
    if (ref.number) add((await searchActs({ actnum: ref.number })).rows);
    if (found.size === 0 && ref.title_hint) add((await searchActs({ searchtitle: ref.title_hint })).rows);
    if (found.size === 0) return { ...base, verdict: "not_found", detail: "Поиск lex.uz ничего не нашёл. Проверьте номер, дату и вид акта." };

    const needScore = ref.number || ref.mj_number ? 3 : 1;
    const scored: { id: string; card: Card; s: number }[] = [];
    for (const id of [...found.keys()].slice(0, 6)) {
      const card = await getCard(id);
      if (card) scored.push({ id, card, s: score(card, ref) });
    }
    scored.sort((a, b) => b.s - a.s);
    const top = scored.filter((x) => x.s === scored[0]?.s && x.s >= needScore);
    if (top.length === 0) {
      // номер совпал, а дата нет: покажем, что нашёл сайт, чтобы автор исправил опечатку
      const sameNumber = scored.find((x) => match(x.card, ref).numberOk);
      if (sameNumber && ref.date) {
        const { dates } = match(sameNumber.card, ref);
        return {
          ...base,
          verdict: "ambiguous",
          lex_id: sameNumber.id,
          title: sameNumber.card.title,
          url: docUrl(sameNumber.id),
          detail: `Акт с таким номером есть, но дата в проекте (${ref.date}) не совпала. На lex.uz: ${dates.join(", ") || "даты нет"}. Проверьте реквизиты.`,
        };
      }
      return { ...base, verdict: "not_found", detail: `Найдено кандидатов: ${found.size}, но номер и дата ни у одного не совпали.` };
    }
    // один акт на нескольких языках имеет несколько id; важно только, чтобы статус не расходился
    const statuses = new Set(top.map((t) => t.card.status));
    const best = top[0];
    const title = best.card.title ?? found.get(best.id) ?? null;
    const common = { raw: ref.raw, lex_id: best.id, title, url: docUrl(best.id) };
    if (statuses.size > 1 || best.card.status === "unknown") {
      return { ...common, verdict: "ambiguous", detail: "Статус не удалось определить однозначно. Откройте карточку на lex.uz." };
    }
    const parts = [`Статус на lex.uz: ${best.card.statusText ?? STATUS_TEXT[best.card.status]}`];
    if (best.card.terminationDate) parts.push(`дата прекращения действия: ${best.card.terminationDate}`);
    if (best.card.mjNumber) parts.push(`рег. № МЮ ${best.card.mjNumber}${best.card.mjDate ? " от " + best.card.mjDate : ""}`);
    return { ...common, verdict: best.card.status, detail: parts.join("; ") };
  } catch (e) {
    return { ...base, verdict: "error", detail: e instanceof Error ? e.message : "Ошибка запроса к lex.uz" };
  }
}
