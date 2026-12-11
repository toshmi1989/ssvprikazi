import { docUrl, getCard, getPageInfo, searchActs } from "./client";
import type { SearchRow } from "./parse";

/** Инструменты, которые получает модель, когда ей нужно найти акт или проверить его статус на lex.uz. */
export const LEX_TOOLS = [
  {
    name: "find_acts",
    description:
      "Найти акты на lex.uz. Укажи хотя бы одно из: title (слова из названия, в той форме, в какой они стоят в актах), number, text. " +
      "Поиск буквальный, без морфологии: используй короткие фразы из названия. Возвращает до 8 актов с id, статусом и реквизитами. " +
      "Версии на разных языках одного акта объединены.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: { type: "string", description: "Слова из названия акта (3–100 знаков)" },
        text: { type: "string", description: "Фраза из текста акта (до 100 знаков)" },
        number: { type: "string", description: "Номер акта" },
        date: { type: "string", description: "Дата принятия ДД.ММ.ГГГГ, если известна" },
        include_inactive: { type: "boolean", description: "Включить утратившие силу (по умолчанию только действующие)" },
      },
    },
  },
  {
    name: "get_act",
    description:
      "Получить с lex.uz статус и реквизиты акта по id из find_acts: статус, даты принятия и вступления в силу, номер, рег. номер Минюста, редакции. " +
      "Ссылаться на акт можно только после этого вызова, номер и дату брать отсюда.",
    input_schema: {
      type: "object" as const,
      properties: { id: { type: "string", description: "id акта на lex.uz" } },
      required: ["id"],
    },
  },
];

const STATE: Record<SearchRow["state"], string> = {
  in_force: "действует",
  lost_force: "утратил силу",
  inactive: "не действует",
  unknown: "статус неизвестен",
};

/** Версии одного акта на разных языках различаются только языком; ключ — первая дата и номер из строки. */
export function dedupeLanguages(rows: SearchRow[]): SearchRow[] {
  const seen = new Set<string>();
  const out: SearchRow[] = [];
  for (const r of rows) {
    const date = r.extra.match(/\d{2}\.\d{2}\.\d{4}/)?.[0] ?? "";
    const num = r.extra.match(/(?:№|рег\. номер|рақами|raqami)\s*([\w\-/]+)|([\w\-/]+)-(?:сон|son)(?![\p{L}\d])/iu);
    const key = date + "|" + (num?.[1] ?? num?.[2] ?? r.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export async function executeLexTool(name: string, input: unknown): Promise<string> {
  try {
    const a = (input ?? {}) as Record<string, unknown>;
    if (name === "find_acts") {
      const title = typeof a.title === "string" ? a.title : undefined;
      const text = typeof a.text === "string" ? a.text : undefined;
      const number = typeof a.number === "string" ? a.number : undefined;
      const date = typeof a.date === "string" && /^\d{2}\.\d{2}\.\d{4}$/.test(a.date) ? a.date : undefined;
      if (!title && !text && !number) return "Укажи title, text или number.";
      const res = await searchActs({
        searchtitle: title,
        query: text,
        actnum: number,
        from: date,
        to: date,
        status: a.include_inactive ? undefined : "Y",
      });
      const rows = dedupeLanguages(res.rows).slice(0, 8);
      if (rows.length === 0) return `Ничего не найдено (всего по запросу: ${res.total ?? 0}). Попробуй другие слова из названия.`;
      return (
        `Найдено по запросу: ${res.total ?? "?"}; показаны первые ${rows.length}:\n` +
        rows.map((r) => `- id ${r.id} [${STATE[r.state]}] ${r.title.slice(0, 160)} | ${r.extra.slice(0, 140)}`).join("\n")
      );
    }
    if (name === "get_act") {
      const id = String(a.id ?? "").trim();
      if (!/^-?\d+$/.test(id)) return "id должен быть числом из find_acts.";
      const card = await getCard(id);
      if (!card) return `Акт ${id} на lex.uz не найден (404).`;
      const parts = [
        `id ${id}: ${card.title ?? "без названия"}`,
        `вид: ${card.form ?? "?"}`,
        `статус: ${card.statusText ?? "неизвестен"}${card.terminationDate ? " с " + card.terminationDate : ""}`,
        ...card.bodies.map((b) => `принят: ${b.name}, ${b.date ?? "?"}, № ${b.number ?? "?"}`),
        card.effectiveDate ? `вступил в силу: ${card.effectiveDate}` : "",
        card.mjNumber ? `рег. № МЮ: ${card.mjNumber} от ${card.mjDate ?? "?"}` : "",
        `ссылка: ${docUrl(id)}`,
      ].filter(Boolean);
      const page = await getPageInfo(id).catch(() => null);
      if (page?.editions.length) {
        parts.push(`редакции: ${page.editions.map((e) => e.date + (e.selected ? " (действующая)" : "")).join(", ")}`);
      }
      return parts.join("\n");
    }
    return `Неизвестный инструмент ${name}`;
  } catch (e) {
    return `Ошибка lex.uz: ${e instanceof Error ? e.message : "неизвестная"}. Скажи пользователю, что проверить на сайте не удалось.`;
  }
}
