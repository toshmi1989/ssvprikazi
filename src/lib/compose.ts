import { callTool, client, cached, depthOf, renderClauses, retrieve, sourcesLine, stripMarkdown, typeGuidance, withLexTools, LEX_RULES, MENTOR, noCtx, type ClauseRef, type Ctx } from "./ai";
import { docTypeLabel, typeNote, unitOfType } from "./drafts";
import { numberOutline, outlineText, type OutlineItem, type OutlineKind } from "./outline";
import { mapForAi, parseStructure } from "./structure";

/**
 * Создание длинного документа без потери информации: сначала план (его правит пользователь),
 * затем раздел за разделом, причём модель каждый раз видит план, нормы и уже написанное.
 * Нумерацию ставит программа, поэтому ссылки на пункты не «плывут».
 */

const OUTLINE_TOOL = {
  name: "report_outline",
  description: "Сообщить план документа",
  input_schema: {
    type: "object" as const,
    properties: {
      title: { type: "string", description: "Ҳужжатнинг номи (масалан: «… тартибини тасдиқлаш тўғрисида»), ўзбекча (кирилл)" },
      items: {
        type: "array",
        maxItems: 40,
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["preamble", "chapter", "clause", "annex"], description: "preamble — реквизитлар ва муқаддима (биринчи элемент, фақат бир марта); chapter — боб сарлавҳаси; clause — битта банд; annex — илова сарлавҳаси" },
            title: { type: "string", description: "Қисқа сарлавҳа (3-10 сўз), ўзбекча (кирилл)" },
            brief: { type: "string", description: "Бу бўлимда нима ёзилиши керак: асосий фактлар, қайси меъёрга таяниши, 1-2 жумла (ўзбекча, кирилл)" },
          },
          required: ["kind", "title", "brief"],
        },
      },
    },
    required: ["title", "items"],
  },
};

const WRITER_RULES =
  " Ты пишешь ОДИН раздел проекта за раз. Выведи ТОЛЬКО текст этого раздела на узбекском (кириллица), без номера пункта в начале (номер добавит программа), без markdown и без пояснений. " +
  "Стиль нормативного акта: законченная норма, чёткие формулировки, подпункты — а), б) или 1.1 только при необходимости. " +
  "Ссылаться на другие пункты и приложения можно ТОЛЬКО по номерам из плана. Неизвестные данные оставляй в квадратных скобках [ ... ]. Не придумывай номера и даты актов. " +
  "Не повторяй то, что уже написано в предыдущих разделах, и согласуй с ними термины, сроки и ответственные органы.";

export async function makeOutline(type: string, brief: string, ctx: Ctx = noCtx) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  ctx.emit({ step: "Тавсифни ўқияпман", detail: `${brief.length} белги, тури: ${docTypeLabel(type)}` });
  ctx.emit({ step: "Меъёрларни эслаяпман: база бундай ҳужжат учун нима талаб қилади" });
  const [near, guide] = await Promise.all([retrieve([brief], dp.perText + 3, Math.round(dp.cap * 0.6)), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  ctx.emit({ step: "Меъёрлар танланди", detail: `${clauses.length} банд (${sourcesLine(clauses)})` });
  ctx.emit({ step: `Ҳужжат режасини тузяпман (${model})` });
  const out = (await callTool(
    ai,
    {
      model,
      kind: "outline",
      max_tokens: 3500,
      system: [cached(MENTOR + typeNote(type))],
      tool: OUTLINE_TOOL,
      user: [
        cached(`=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}`),
        {
          type: "text",
          text:
            `Вид документа: ${docTypeLabel(type)}\nЧто нужно оформить: ${brief}\n\n` +
            "Составь ПЛАН проекта (не сам текст). Первый элемент — preamble (реквизиты и преамбула). Дальше — пункты (clause), каждый про одно: один пункт — одна норма. " +
            "Главы (chapter) вводи только если пунктов не меньше 8. Приложения (annex) — только если без них не обойтись (например, утверждаемое положение); пункты приложения идут после его заголовка. " +
            "Как правило нужны завершающие пункты: контроль исполнения и вступление в силу, если это принято для такого вида документа. " +
            "Всего не более 25 элементов. В brief указывай, о чём пункт и на какую норму из справочника он опирается (только если она там есть).",
        },
      ],
    },
    ctx,
  )) as { title?: string; items?: OutlineItem[] };
  const kinds: OutlineKind[] = ["preamble", "chapter", "clause", "annex"];
  const items = (out.items ?? [])
    .filter((i) => kinds.includes(i.kind) && i.title)
    .map((i) => ({ kind: i.kind, title: String(i.title).trim(), brief: String(i.brief ?? "").trim() }));
  if (!items.some((i) => i.kind === "preamble")) items.unshift({ kind: "preamble", title: out.title ?? "Реквизитлар ва муқаддима", brief: "" });
  return { title: String(out.title ?? "").trim(), items };
}

const clean = (t: string) =>
  stripMarkdown(t)
    .replace(/^\s*\d{1,3}\s*[.)]\s+/, "")
    .replace(/^\s*\d{1,3}-\s*(?:банд|модда)[:.]?\s*/i, "")
    .trim();

export async function writeFromOutline(
  type: string,
  brief: string,
  title: string,
  items: OutlineItem[],
  ctx: Ctx = noCtx,
  opts: { lex?: boolean } = {},
) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  const numbered = numberOutline(items);
  ctx.emit({ step: "Меъёрларни эслаяпман: режадаги ҳар бир бўлим учун" });
  const texts = [brief, ...items.map((i) => `${i.title} ${i.brief}`)];
  const [near, guide] = await Promise.all([retrieve(texts, 1, Math.round(dp.cap * 0.8)), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  ctx.emit({ step: "Меъёрлар танланди", detail: `${clauses.length} банд (${sourcesLine(clauses)})` });

  // этот блок одинаков для всех разделов, поэтому кешируется: каждый следующий раздел читает его по сниженной цене
  const stable = `Вид документа: ${docTypeLabel(type)}\nНазвание: ${title}\nЧто нужно оформить: ${brief}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}\n\n=== ПЛАН ДОКУМЕНТА (с номерами) ===\n${outlineText(items, unitOfType(type))}`;

  const chunks: string[] = [];
  const todo = numbered.filter((i) => i.kind === "preamble" || i.kind === "clause").length;
  let done = 0;
  for (const [idx, it] of numbered.entries()) {
    if (ctx.signal?.aborted) throw new Error("Тўхтатилди");
    if (it.kind === "chapter") { chunks.push(`${it.num}. ${it.title}`); continue; }
    if (it.kind === "annex") { chunks.push(`${it.num}\n${it.title}`); continue; }
    done++;
    const label = `Бўлим ${done}/${todo}: ${it.kind === "preamble" ? "реквизитлар ва муқаддима" : `${it.num}-${unitOfType(type)}, ${it.title}`}`;
    const written = chunks.join("\n\n");
    const previous =
      written.length > 9000
        ? chunks.slice(0, -4).map((c) => c.split("\n")[0].slice(0, 140)).join("\n") + "\n…\n" + chunks.slice(-4).join("\n\n")
        : written;
    ctx.emit({ step: label });
    const wrap: Ctx = { ...ctx, emit: (e) => ctx.emit(e.step === "Матнни ёзяпман" ? { ...e, step: label } : e) };
    const useLex = !!opts.lex && it.kind === "preamble";
    const text = await withLexTools(
      ai,
      model,
      MENTOR + typeNote(type) + WRITER_RULES + (useLex ? LEX_RULES : " Инструментов lex.uz нет: где нужна ссылка на акт, оставь пометку [lex.uz да текширинг]."),
      {
        cached: stable,
        tail:
          (previous ? `=== УЖЕ НАПИСАНО ===\n${previous}\n\n` : "") +
          `=== ПИШИ СЕЙЧАС ===\n${it.kind === "preamble" ? "Реквизиты, название и преамбула документа" : unitOfType(type) === "модда" ? `Статья ${it.num}` : `Пункт ${it.num}`}: ${it.title}\nЗадача: ${it.brief || "по смыслу названия"}`,
      },
      it.kind === "preamble" ? 1500 : 1000,
      "write",
      wrap,
      useLex ? 4 : 1,
    );
    const body = clean(text);
    chunks.push(it.kind === "preamble" ? body : unitOfType(type) === "модда" ? `${it.num}-модда. ${it.title}\n${body}` : `${it.num}. ${body}`);
    void idx;
  }
  return chunks.join("\n\n") + "\n";
}

/** Переписать один раздел с учётом остального документа. Возвращает новый полный текст. */
export async function regenSection(type: string, content: string, sectionId: string, note: string, ctx: Ctx = noCtx) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  const st = parseStructure(content);
  const sec = st.sections.find((s) => s.id === sectionId);
  if (!sec || sec.kind === "chapter") throw new Error("Бу бўлимни қайта ёзиб бўлмайди.");
  const original = content.slice(sec.start, sec.end);
  const trimmed = original.replace(/\s+$/, "");
  ctx.emit({ step: `Бўлимни ўқияпман: ${sec.label}` });
  ctx.emit({ step: "Меъёрларни эслаяпман" });
  const [near, guide] = await Promise.all([retrieve([trimmed, note], dp.perText + 1, Math.round(dp.cap * 0.4)), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide.slice(0, 4), ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  ctx.emit({ step: `Бўлимни қайта ёзяпман: ${sec.label} (${model})` });
  const wrap: Ctx = { ...ctx, emit: (e) => ctx.emit(e.step === "Матнни ёзяпман" ? { ...e, step: `Бўлимни қайта ёзяпман: ${sec.label} (${model})` } : e) };
  const text = await withLexTools(
    ai,
    model,
    MENTOR + WRITER_RULES + " Сейчас ты ПЕРЕПИСЫВАЕШЬ существующий раздел: сохрани смысл и всё важное, исправь то, что просит пользователь, и согласуй с соседними разделами.",
    {
      cached: `Вид документа: ${docTypeLabel(type)}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}\n\n=== КАРТА ДОКУМЕНТА ===\n${mapForAi(st)}`,
      tail:
        `=== ПРЕДШЕСТВУЮЩИЙ ТЕКСТ ===\n${content.slice(Math.max(0, sec.start - 4000), sec.start)}\n\n=== СЛЕДУЮЩИЙ ТЕКСТ ===\n${content.slice(sec.end, sec.end + 800)}\n\n` +
        `=== ПЕРЕПИШИ ЭТОТ РАЗДЕЛ (${sec.label}) ===\n${trimmed}\n\n=== ПОЖЕЛАНИЕ ПОЛЬЗОВАТЕЛЯ ===\n${note || "улучшить формулировки и согласовать с остальным текстом"}`,
    },
    1500,
    "write",
    wrap,
    1,
  );
  let body = clean(text);
  if (sec.kind === "clause") body = `${sec.number}. ${body}`;
  if (sec.kind === "annex") body = `${trimmed.split("\n")[0]}\n${body}`;
  return { content: content.slice(0, sec.start) + body + content.slice(sec.start + trimmed.length), label: sec.label };
}

/** Написать текст нового пункта, который пользователь вставит после выбранного раздела. Номер и пересчёт ссылок делает программа. */
export async function draftClause(type: string, content: string, afterId: string | null, note: string, ctx: Ctx = noCtx) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  const st = parseStructure(content);
  const after = afterId ? st.sections.find((s) => s.id === afterId) : null;
  const pos = after ? after.end : 0;
  ctx.emit({ step: after ? `Янги банд жойини ўқияпман: ${after.label} дан кейин` : "Янги банд жойини ўқияпман" });
  ctx.emit({ step: "Меъёрларни эслаяпман" });
  const [near, guide] = await Promise.all([retrieve([note], dp.perText + 2, Math.round(dp.cap * 0.4)), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide.slice(0, 4), ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  const label = `Янги банд ёзяпман (${model})`;
  ctx.emit({ step: label });
  const wrap: Ctx = { ...ctx, emit: (e) => ctx.emit(e.step === "Матнни ёзяпман" ? { ...e, step: label } : e) };
  const text = await withLexTools(
    ai,
    model,
    MENTOR + WRITER_RULES + " Сейчас ты пишешь НОВЫЙ пункт, который будет вставлен в уже существующий документ. Номера пунктов в карте — текущие (до вставки); если ссылаешься на пункт, используй его текущий номер: программа сама пересчитает ссылки. Не повторяй то, что уже сказано в других пунктах.",
    {
      cached: `Вид документа: ${docTypeLabel(type)}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}\n\n=== КАРТА ДОКУМЕНТА ===\n${mapForAi(st)}`,
      tail:
        `=== ТЕКСТ ПЕРЕД МЕСТОМ ВСТАВКИ ===\n${content.slice(Math.max(0, pos - 3000), pos)}\n\n=== ТЕКСТ ПОСЛЕ ===\n${content.slice(pos, pos + 700)}\n\n` +
        `=== НАПИШИ НОВЫЙ ПУНКТ ===\nЧто должно быть в пункте: ${note || "по смыслу окружающего текста"}`,
    },
    1000,
    "write",
    wrap,
    1,
  );
  return { body: clean(text) };
}
