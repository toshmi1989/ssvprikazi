import Anthropic from "@anthropic-ai/sdk";
import { nearest, type IndexedClause } from "./clauseIndex";
import { getSettings, DEPTH_OPTIONS, type Depth } from "./settings";
import { query } from "./db";
import { parseStructure, labelAt, mapForAi, type Structure } from "./structure";
import { similarity, trigrams, loadClauses } from "./clauseIndex";
import { docTypeLabel, docTypeUz, isNormative, typeNote } from "./drafts";
import { LEX_TOOLS, executeLexTool } from "./lex/tools";

export type ClauseRef = {
  id: number;
  short_name: string;
  heading_path: string | null;
  number: string | null;
  text: string;
  anchor_id: string | null;
  lex_doc_id: string | null;
  edition_note: string | null;
};

export class AiNotConfigured extends Error {
  constructor() {
    super("ИИ не подключён: добавьте API-ключ в настройках.");
  }
}

/** Сообщение о ходе работы: показывается пользователю в строке состояния. */
export type Emit = (e: { step: string; detail?: string; chars?: number; found?: number }) => void;
export type UsageEntry = { model: string; input: number; output: number; cacheRead: number; cacheWrite: number };
export type Ctx = { emit: Emit; signal?: AbortSignal; onUsage?: (u: UsageEntry) => void };
export const noCtx: Ctx = { emit: () => {} };

export async function client() {
  const s = await getSettings();
  if (!s.apiKey) throw new AiNotConfigured();
  return { ai: new Anthropic({ apiKey: s.apiKey, maxRetries: 1, timeout: 180_000 }), settings: s, model: s.model };
}

type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
async function logUsage(kind: string, model: string, u: Usage | undefined, ctx?: Ctx) {
  if (!u) return;
  ctx?.onUsage?.({ model, input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 });
  try {
    await query(
      "insert into usage_log(kind, model, input_tokens, output_tokens, cache_read, cache_write) values ($1,$2,$3,$4,$5,$6)",
      [kind, model, u.input_tokens ?? 0, u.output_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0],
    );
  } catch {
    // учёт расхода не должен ломать работу
  }
}

/** Системный промпт и справочный блок помечаются для кеша: повторные обращения по тому же проекту стоят в разы дешевле. */
export const cached = (text: string): Anthropic.TextBlockParam => ({ type: "text", text, cache_control: { type: "ephemeral" } });

/** Модели, которые отвергли принудительный tool_choice: дальше обращаемся к ним в режиме auto. */
const noForce = new Set<string>();

const isToolChoiceError = (e: unknown) => e instanceof Error && /tool_choice/i.test(e.message);

/**
 * Вызов с «обязательным» инструментом для структурного ответа. Часть моделей не принимает
 * tool_choice "tool"/"any" (400): тогда просим тем же инструментом в режиме auto, а если модель
 * ответила текстом, один раз напоминаем вызвать инструмент.
 */
export async function callTool(
  ai: Anthropic,
  p: { model: string; max_tokens: number; system: Anthropic.TextBlockParam[]; tool: Anthropic.Tool; user: Anthropic.ContentBlockParam[]; kind: string },
  ctx: Ctx,
  onProgress?: (snapshot: unknown, chars: number) => void,
) {
  const run = async (force: boolean, messages: Anthropic.MessageParam[]) => {
    const stream = ai.messages.stream(
      {
        model: p.model,
        max_tokens: p.max_tokens,
        system: p.system,
        tools: [p.tool],
        tool_choice: force ? { type: "tool", name: p.tool.name } : { type: "auto" },
        messages,
      },
      { signal: ctx.signal },
    );
    let chars = 0;
    stream.on("inputJson", (d, snap) => {
      chars += d.length;
      onProgress?.(snap, chars);
    });
    const res = await stream.finalMessage();
    await logUsage(p.kind, p.model, res.usage, ctx);
    return res;
  };
  const first: Anthropic.MessageParam[] = [{ role: "user", content: p.user }];
  let res: Anthropic.Message;
  try {
    res = await run(!noForce.has(p.model), first);
  } catch (e) {
    if (!isToolChoiceError(e)) throw e;
    noForce.add(p.model);
    res = await run(false, first);
  }
  let block = res.content.find((b) => b.type === "tool_use");
  if (!block) {
    res = await run(false, [
      ...first,
      { role: "assistant", content: res.content.length ? res.content : [{ type: "text", text: "…" }] },
      { role: "user", content: `Верни результат, вызвав инструмент ${p.tool.name}. Ответ текстом не принимается.` },
    ]);
    block = res.content.find((b) => b.type === "tool_use");
  }
  if (!block || block.type !== "tool_use") throw new Error("Модель тузилмали жавоб бермади. Яна уриниб кўринг ёки Созламаларда бошқа модель танланг.");
  return fixToolInput(block.input, p.tool.input_schema as { properties?: Record<string, { type?: string }> });
}

/**
 * Модель иногда отдаёт массив строкой с JSON или одним объектом вместо списка («x.map is not a function»).
 * Приводим поля, объявленные в схеме как array, к настоящему массиву.
 */
export function fixToolInput(input: unknown, schema?: { properties?: Record<string, { type?: string }> }): unknown {
  if (!input || typeof input !== "object") return input;
  const out = { ...(input as Record<string, unknown>) };
  for (const [k, def] of Object.entries(schema?.properties ?? {})) {
    if (def?.type !== "array" || !(k in out)) continue;
    let v = out[k];
    if (typeof v === "string") {
      try { v = JSON.parse(v); } catch { v = []; }
    }
    if (v == null) v = [];
    else if (!Array.isArray(v)) v = typeof v === "object" ? (Object.keys(v as object).every((x) => /^\d+$/.test(x)) ? Object.values(v as object) : [v]) : [];
    out[k] = v;
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function lexUrl(c: Pick<ClauseRef, "lex_doc_id" | "anchor_id">) {
  return c.lex_doc_id ? `https://lex.uz/docs/${c.lex_doc_id}${c.anchor_id ? "#" + c.anchor_id : ""}` : null;
}

export const toRef = ({ lower: _l, grams: _g, ...c }: IndexedClause): ClauseRef => c;

/** Подбор самых близких абзацев регуляторики по тексту (триграммное сходство, считается в приложении). */
export async function retrieve(texts: string[], perText = 3, cap = 70): Promise<ClauseRef[]> {
  if (cap <= 0) return [];
  const seen = new Map<number, ClauseRef>();
  for (const t of texts) {
    const probe = t.slice(0, 400).trim();
    if (probe.length < 15) continue;
    for (const r of await nearest(probe, perText)) if (!seen.has(r.id)) seen.set(r.id, toRef(r));
    if (seen.size >= cap) break;
  }
  return [...seen.values()].slice(0, cap);
}

/** Для законопроектов: опорные нормы из документов «только для законов» (регламенты, юридико-технические правила). */
const LAW_PROBES = [
  "юридико-техническое оформление законопроекта структура статья глава часть пункт",
  "требования к проекту закона название преамбула заключительные положения вступление в силу",
  "внесение законопроекта в Законодательную палату законодательная инициатива",
  "ссылки на другие акты изменения и дополнения признание утратившим силу",
  "рассмотрение проекта закона в палате чтения комитет заключение",
];

export async function typeGuidance(type: string): Promise<ClauseRef[]> {
  const kw = docTypeUz(type);
  if (!kw) return [];
  const base = (await nearest(kw, 8)).map(toRef);
  if (type !== "law_draft") return base;
  const out = new Map<number, ClauseRef>();
  for (const c of base) out.set(c.id, c);
  for (const p of LAW_PROBES) for (const r of await nearest(p, 5, "law")) out.set(r.id, toRef(r));
  return [...out.values()];
}

export function renderClauses(cl: ClauseRef[], chars = 1200) {
  return cl
    .map((c) => `[C${c.id}] ${c.short_name}${c.heading_path ? " › " + c.heading_path : ""}\n${c.text.slice(0, chars)}`)
    .join("\n\n");
}

export const depthOf = (d: Depth) => DEPTH_OPTIONS.find((x) => x.id === d) ?? DEPTH_OPTIONS[1];

/** Короткая сводка по найденным нормам: «ЎРҚ-682 — 4, №3686 — 3». */
export function sourcesLine(cl: ClauseRef[]) {
  const by = new Map<string, number>();
  for (const c of cl) by.set(c.short_name, (by.get(c.short_name) ?? 0) + 1);
  return [...by].map(([n, k]) => `${n} — ${k}`).join(", ");
}


export const LEX_RULES =
  " Если нужно сослаться на другой акт или проверить, действует ли он, используй инструменты find_acts и get_act (живой поиск на lex.uz). " +
  "Ссылайся на акт только после get_act и бери номер, дату и статус оттуда, а не из памяти. Утративший силу акт в проект не предлагай. " +
  "Если инструменты вернули ошибку или ничего не нашли, так и скажи, а в тексте оставь пометку [lex.uz да текширинг]. " +
  "Делай не более 5 обращений к lex.uz, проверяй только то, что действительно нужно для ответа, и не пиши в ответ служебных примечаний о лимитах и инструментах.";

const TOOL_LABEL = (name: string, input: unknown) => {
  const a = (input ?? {}) as Record<string, string>;
  if (name === "find_acts") return `lex.uz дан излаяпман: ${[a.title, a.number && "№" + a.number, a.text].filter(Boolean).join(", ") || "…"}`;
  if (name === "get_act") return `lex.uz да ${a.id} ҳужжатни очяпман: ҳолат ва реквизитларни текширяпман`;
  return name;
};

/**
 * Цикл «модель просит инструмент — код выполняет — модель продолжает». Число запросов к lex.uz ограничено.
 * Справочный блок (user) кешируется: каждый следующий ход цикла перечитывает его по цене кеша, а не полной.
 */
export async function withLexTools(
  ai: Anthropic,
  model: string,
  system: string,
  user: { cached: string; tail: string },
  maxTokens: number,
  kind: string,
  ctx: Ctx,
  maxTurns = 4,
): Promise<string> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: [cached(user.cached), { type: "text", text: user.tail }] },
  ];
  const textOf = (c: Anthropic.ContentBlock[]) => c.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  const sys = [cached(system)];
  // maxTurns = 1: инструменты lex.uz отключены (экономия: без них не нужен цикл и описание инструментов)
  const tools = maxTurns <= 1 ? undefined : LEX_TOOLS.map((t, i, arr) => (i === arr.length - 1 ? { ...t, cache_control: { type: "ephemeral" as const } } : t));
  let calls = 0;
  const turn = async (extra: Partial<Anthropic.MessageCreateParamsNonStreaming> = {}) => {
    const stream = ai.messages.stream({ model, max_tokens: maxTokens, system: sys, tools, messages, ...extra }, { signal: ctx.signal });
    let chars = 0;
    stream.on("text", (d) => {
      chars += d.length;
      ctx.emit({ step: "Матнни ёзяпман", chars });
    });
    const res = await stream.finalMessage();
    await logUsage(kind, model, res.usage, ctx);
    return res;
  };
  for (let t = 0; t < maxTurns; t++) {
    const res = await turn();
    if (res.stop_reason !== "tool_use") return textOf(res.content);
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      calls++;
      ctx.emit({ step: TOOL_LABEL(b.name, b.input) });
      const out =
        calls > 8
          ? "Лимит запросов к lex.uz исчерпан. Заверши ответ с пометками [lex.uz да текширинг]."
          : await executeLexTool(b.name, b.input);
      results.push({ type: "tool_result", tool_use_id: b.id, content: out });
    }
    messages.push({ role: "user", content: results });
  }
  // лимит ходов: просим закончить без новых запросов
  const last = messages[messages.length - 1];
  last.content = [...(last.content as Anthropic.ToolResultBlockParam[]), { type: "text", text: "Заверши ответ сейчас, без новых запросов." }];
  ctx.emit({ step: "Якуний матнни ёзяпман" });
  return textOf((await turn({ tool_choice: { type: "none" } })).content);
}

export const MENTOR =
  "Ты — наставник и рецензент проектов приказов и нормативно-правовых актов Республики Узбекистан. " +
  "Пользователь — один человек, он сам принимает все решения. Объясняй просто и по делу, как опытный коллега: что не так, почему, как исправить. " +
  "ЯЗЫК: все твои пояснения, итоги, замечания и ответы пиши на узбекском языке кириллицей (ўзбек тили, кирилл ёзуви), простым понятным языком. " +
  "Предлагаемые формулировки для проекта пиши на языке самого проекта (обычно узбекский, кириллица). Нормы и проекты тоже на узбекском. " +
  "Опирайся ТОЛЬКО на приведённые ниже абзацы регуляторики с метками [C<id>]. Никогда не выдумывай нормы, номера пунктов и цитаты. " +
  "Если опоры в приведённых абзацах нет, прямо скажи, что это твоё мнение, а не норма. " +
  "Не используй markdown-разметку: никаких звёздочек, решёток, таблиц и горизонтальных линий.";

export type RawFinding = {
  severity: "critical" | "major" | "minor" | "advice";
  quote?: string;
  problem: string;
  explanation?: string;
  suggestion?: string;
  clause_id?: number;
  norm_quote?: string;
};

export type CheckedFinding = {
  severity: RawFinding["severity"];
  quote: string | null;
  problem: string;
  explanation: string | null;
  suggestion: string | null;
  basis: "norm" | "opinion";
  norm_clause_id: number | null;
  norm_quote: string | null;
};

/**
 * Защита от «выдуманных» ссылок: фрагмент проекта должен быть в проекте дословно,
 * цитата нормы — дословно в указанном абзаце. Иначе замечание становится «мнением».
 */
export function validateFindings(raw: RawFinding[], draft: string, clauses: Pick<ClauseRef, "id" | "text">[]): CheckedFinding[] {
  const byId = new Map(clauses.map((c) => [c.id, c.text]));
  return raw.map((f) => {
    const quote = f.quote && draft.includes(f.quote) ? f.quote : null; // только дословный фрагмент можно подсветить и заменить
    const clauseText = f.clause_id != null ? byId.get(f.clause_id) : undefined;
    const normOk = !!(clauseText && f.norm_quote && norm(clauseText).includes(norm(f.norm_quote)));
    return {
      severity: f.severity,
      quote: quote || null,
      problem: f.problem,
      explanation: f.explanation ?? null,
      suggestion: f.suggestion ?? null,
      basis: normOk ? "norm" : "opinion",
      norm_clause_id: normOk ? (f.clause_id as number) : null,
      norm_quote: normOk ? (f.norm_quote as string) : null,
    };
  });
}

function findingsTool(max: number) {
  return {
    name: "report_review",
    description: "Сообщить результат рецензии проекта",
    input_schema: {
      type: "object" as const,
      properties: {
        summary: { type: "string", description: "Муаллиф учун хулоса: 2-3 жумла, ўзбек тилида (кирилл), умумий баҳо ва асосий устувор вазифа" },
        findings: {
          type: "array",
          maxItems: max,
          items: {
            type: "object",
            properties: {
              severity: { type: "string", enum: ["critical", "major", "minor", "advice"] },
              section: { type: "string", description: "Замечание қайси бўлимга тааллуқли: ҳужжат харитасидаги [id] (масалан c5). Бўлим номаълум бўлса, бўш қолдиринг" },
              quote: { type: "string", description: "Дословный фрагмент проекта (до 300 знаков). Пусто, если речь об отсутствующем элементе" },
              problem: { type: "string", description: "Нима нотўғри: 1-2 жумла, ўзбекча (кирилл)" },
              explanation: { type: "string", description: "Нега бу муҳим: устоз айтгандек, ўзбекча (кирилл)" },
              suggestion: { type: "string", description: "Готовая формулировка вместо фрагмента (или текст для добавления, если quote пуст)" },
              clause_id: { type: "integer", description: "Число из метки [C<id>] нормы-основания; не указывай, если опоры нет" },
              norm_quote: { type: "string", description: "Дословная цитата из этого абзаца нормы" },
            },
            required: ["severity", "problem"],
          },
        },
      },
      required: ["summary", "findings"],
    },
  };
}

export type CoverageEntry = { id: string; label: string; norms: number; best: number; sources: string[] };

/**
 * Подбор норм по ВСЕМУ проекту: у каждого раздела свои ближайшие нормы (по кругу, чтобы хвост длинного документа
 * не остался без опоры). Возвращает также отчёт покрытия: для какого раздела что нашлось.
 */
export async function retrieveForSections(st: Structure, content: string, cap: number): Promise<{ clauses: ClauseRef[]; coverage: CoverageEntry[] }> {
  const index = await loadClauses();
  const units = st.sections
    .filter((sec) => sec.kind !== "chapter" || content.slice(sec.start, sec.end).trim().length > 60)
    .map((sec) => ({ sec, probe: content.slice(sec.start, sec.end).slice(0, 500).trim() }))
    .filter((u) => u.probe.length >= 15);
  if (units.length === 0) {
    const fallback = await retrieve(content.split(/\n+/).filter((x) => x.trim().length > 20).slice(0, 40), 2, cap);
    return { clauses: fallback, coverage: [] };
  }
  const ranked = units.map((u) => {
    const g = trigrams(u.probe);
    const top = index.map((c) => ({ c, sc: similarity(g, c.grams) })).sort((a, b) => b.sc - a.sc).slice(0, 4);
    return { u, top };
  });
  const chosen = new Map<number, ClauseRef>();
  const per = new Map<string, { ids: Set<number>; best: number; sources: Set<string> }>();
  for (const { u, top } of ranked) per.set(u.sec.id, { ids: new Set(), best: top[0]?.sc ?? 0, sources: new Set() });
  for (let round = 0; round < 4 && chosen.size < cap; round++) {
    for (const { u, top } of ranked) {
      const t = top[round];
      if (!t || chosen.size >= cap) continue;
      if (!chosen.has(t.c.id)) chosen.set(t.c.id, toRef(t.c));
      const e = per.get(u.sec.id)!;
      e.ids.add(t.c.id);
      e.sources.add(t.c.short_name);
    }
  }
  const coverage = ranked.map(({ u }) => {
    const e = per.get(u.sec.id)!;
    return { id: u.sec.id, label: u.sec.label, norms: e.ids.size, best: Math.round(e.best * 100) / 100, sources: [...e.sources] };
  });
  return { clauses: [...chosen.values()], coverage };
}

export async function reviewDraft(draft: { title: string; doc_type: string; content: string }, ctx: Ctx = noCtx) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  ctx.emit({ step: "Лойиҳани ўқияпман", detail: `${draft.content.length.toLocaleString("ru")} белги` });
  const st = parseStructure(draft.content);
  const nSec = st.sections.filter((x) => x.kind !== "chapter").length;
  ctx.emit({ step: "Ҳужжат харитасини тузяпман", detail: nSec ? `${nSec} та бўлим топилди (бандлар, иловалар)` : "аниқ тузилма топилмади, матн яхлит ўқилади" });

  ctx.emit({ step: "Меъёрларни эслаяпман: ҳар бир бўлим учун базадан энг яқин бандларни излаяпман" });
  // длинному документу нужно больше опор: бюджет растёт с числом разделов
  const budget = Math.min(90, Math.max(dp.cap, Math.round(dp.cap + nSec * 1.5)));
  const [{ clauses: near, coverage }, guide] = await Promise.all([retrieveForSections(st, draft.content, budget), typeGuidance(draft.doc_type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()].slice(0, budget + 8);
  ctx.emit({ step: "Меъёрлар танланди", detail: `${clauses.length} банд (${sourcesLine(clauses)})` });

  const note = isNormative(draft.doc_type)
    ? typeNote(draft.doc_type)
    : "\nВАЖНО: загруженная регуляторика описывает нормативно-правовые акты, а не этот вид документа. Для кадровых и иных приказов опоры в ней почти нет: бери basis только если норма применима по смыслу, иначе давай замечание как мнение и скажи об этом в итоге.";

  // потолок замечаний растёт с размером документа: длинный проект не должен проверяться «в пол-силы»
  const maxFindings = Math.min(20, Math.max(8, 6 + Math.ceil(nSec / 2)));
  ctx.emit({ step: `Лойиҳани меъёрлар билан солиштиряпман (${model})`, detail: "одатда 20–60 сония" });
  const out = (await callTool(
    ai,
    {
      model,
      kind: "review",
      max_tokens: Math.min(9000, 3500 + maxFindings * 350),
      system: [cached(MENTOR + note)],
      tool: findingsTool(maxFindings),
      // порядок важен для кеша: сначала справочник (стабилен между проверками), затем проект
      user: [
        cached(`=== РЕГУЛЯТОРИКА (единственная допустимая опора) ===\n${renderClauses(clauses, dp.clauseChars)}`),
        {
          type: "text",
          text:
            `Вид документа: ${docTypeLabel(draft.doc_type)}\nНазвание: ${draft.title}\n\n` +
            (nSec ? `=== КАРТА ДОКУМЕНТА (id разделов) ===\n${mapForAi(st)}\n\n` : "") +
            `=== ПРОЕКТ ===\n${draft.content}\n\n` +
            "Проверь проект как единое целое: структура и реквизиты, юридико-техническое оформление, формулировки, соответствие приведённым нормам. " +
            "ОБЯЗАТЕЛЬНО сверь разделы между собой: противоречия (сроки, суммы, ответственные органы, определения), пункты, которые ссылаются на несуществующее или не согласуются с другими, термины, которые используются по-разному. " +
            "Номера пунктов и приложений программа уже проверила сама: это повторять не нужно. " +
            `Давай только замечания, которые действительно нужны, не более ${maxFindings}, самые важные первыми; не повторяйся и не дели одну проблему на несколько замечаний. ` +
            "Для каждого замечания указывай section (id раздела из карты), если оно относится к конкретному разделу. " +
            "Пояснение (explanation) — не длиннее двух предложений. Поле suggestion заполняй только когда есть конкретная готовая формулировка; не повторяй в нём весь пункт, если меняется одна фраза. Итог (summary) — 2–3 предложения.",
        },
      ],
    },
    ctx,
    (snap, chars) => {
      const n = (snap as { findings?: unknown[] } | null)?.findings?.length ?? 0;
      ctx.emit({ step: `Лойиҳани меъёрлар билан солиштиряпман (${model})`, found: n, chars });
    },
  )) as { summary?: string; findings?: (RawFinding & { section?: string })[] };

  const raw = out.findings ?? [];
  const checked = validateFindings(raw, draft.content, clauses);
  const byId = new Map(st.sections.map((x) => [x.id, x]));
  const findings = checked.map((f, i) => {
    let label: string | null = null;
    if (f.quote) label = labelAt(st, draft.content.indexOf(f.quote));
    if (!label && raw[i].section && byId.has(raw[i].section as string)) label = byId.get(raw[i].section as string)!.label;
    return { ...f, section_label: label };
  });
  return { model, summary: out.summary ?? "", findings, coverage, structure: st };
}

/** Вопрос наставнику по текущему проекту. */
export async function askMentor(
  draft: { title: string; doc_type: string; content: string },
  question: string,
  ctx: Ctx = noCtx,
  opts: { lex?: boolean; history?: { q: string; a: string }[] } = {},
) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  ctx.emit({ step: "Саволингизга оид меъёрларни эслаяпман" });
  const [near, guide] = await Promise.all([
    retrieve([question, ...draft.content.split(/\n+/).slice(0, 6)], dp.perText + 1, Math.round(dp.cap * 0.5)),
    typeGuidance(draft.doc_type),
  ]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide.slice(0, 4), ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  ctx.emit({ step: "Меъёрлар танланди", detail: `${clauses.length} банд (${sourcesLine(clauses)})` });

  const raw = await withLexTools(
    ai,
    model,
    MENTOR +
      " Отвечай коротко и по делу: не длиннее 150 слов. Когда опираешься на норму из приведённых абзацев, ставь метку [C<id>] сразу после утверждения. Если нужной нормы среди абзацев нет, так и скажи. " +
      (opts.lex ? LEX_RULES : " Доступа к lex.uz в этом ответе нет: если для ответа нужно проверить акт, посоветуй включить переключатель «lex.uz дан излаш» и спросить ещё раз."),
    {
      cached: `Вид документа: ${docTypeLabel(draft.doc_type)}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}\n\n=== ПРОЕКТ (текущий) ===\n${draft.content.slice(0, 12000)}`,
      tail:
        (opts.history?.length
          ? "=== ПРЕДЫДУЩИЙ РАЗГОВОР (для контекста) ===\n" + opts.history.map((h) => `Вопрос: ${h.q}\nОтвет: ${h.a.slice(0, 600)}`).join("\n\n") + "\n\n"
          : "") + `=== ВОПРОС ===\n${question}`,
    },
    1200,
    "mentor",
    ctx,
    opts.lex ? 4 : 1,
  );
  const answer = stripMarkdown(raw);
  const cited = new Set([...answer.matchAll(/\[C(\d+)\]/g)].map((m) => Number(m[1])));
  const sources = clauses.filter((c) => cited.has(c.id));
  return { answer, sources };
}

/** Каркас проекта под описание ситуации. */
export async function generateSkeleton(type: string, brief: string, ctx: Ctx = noCtx, opts: { lex?: boolean } = {}) {
  const { ai, model, settings } = await client();
  const dp = depthOf(settings.depth);
  ctx.emit({ step: "Тавсифни ўқияпман", detail: `${brief.length} белги, тури: ${docTypeLabel(type)}` });
  ctx.emit({ step: "Меъёрларни эслаяпман: база бундай ҳужжат ҳақида нима дейди" });
  const [near, guide] = await Promise.all([retrieve([brief], dp.perText + 3, Math.round(dp.cap * 0.6)), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()];
  ctx.emit({ step: "Меъёрлар танланди", detail: `${clauses.length} банд (${sourcesLine(clauses)})` });
  ctx.emit({ step: `Ҳужжат шаклини тузяпман (${model})` });
  const text = await withLexTools(
    ai,
    model,
    MENTOR +
      typeNote(type) +
      " Составь каркас проекта документа на узбекском (кириллица): реквизиты, название, преамбула, нумерованные пункты. " +
      "Неизвестные данные оставляй в квадратных скобках [ ... ]. Не придумывай номера и даты актов. " +
      "Пиши обычным текстом без markdown: никаких звёздочек, решёток и таблиц. В тексте проекта не должно быть пояснений, предупреждений и сносок от тебя. Если нужно сообщить пользователю замечание (сомнение в номере акта, что проверить, какие допущения сделаны), выведи их ПОСЛЕ проекта отдельным блоком, начав его с отдельной строки «=== ИЗОҲЛАР ===»; весь блок на узбекском (кириллица), коротко." +
      (opts.lex === false ? " Инструменты lex.uz не используй: где нужна ссылка на акт, оставь пометку [lex.uz да текширинг]." : LEX_RULES),
    {
      cached: `=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses, dp.clauseChars)}`,
      tail: `Вид документа: ${docTypeLabel(type)}\nЧто нужно оформить: ${brief}`,
    },
    4000,
    "skeleton",
    ctx,
    opts.lex === false ? 1 : 4,
  );
  return splitNotes(stripMarkdown(text));
}

/** Отделяет замечания модели для пользователя от самого текста проекта: в документе им не место. */
export function splitNotes(text: string): { content: string; notes: string } {
  const m = text.match(/^\s*=+\s*ИЗОҲЛАР\s*=+\s*$/m);
  if (!m || m.index === undefined) return { content: text.trim(), notes: "" };
  return { content: text.slice(0, m.index).trim(), notes: text.slice(m.index + m[0].length).trim() };
}

/** Поле редактирования простое, поэтому разметка модели («**жирный**», «# заголовок») только мешает. */
export function stripMarkdown(t: string) {
  return t
    .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/gm, "$1$2")
    .replace(/^\s*[-–—_*=]{3,}\s*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+(?=\S)/gm, "— ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const REFS_TOOL = {
  name: "report_references",
  description: "Перечень ссылок проекта на другие нормативные акты",
  input_schema: {
    type: "object" as const,
    properties: {
      references: {
        type: "array",
        items: {
          type: "object",
          properties: {
            raw: { type: "string", description: "Ссылка дословно, как она записана в проекте (подстрока проекта)" },
            number: { type: "string", description: "Номер акта, как в проекте (например 477, ПҚ-3666). Пусто, если не указан" },
            date: { type: "string", description: "Дата принятия строго в формате ДД.ММ.ГГГГ; пусто, если в проекте её нет. Не угадывай" },
            mj_number: { type: "string", description: "Регистрационный номер Минюста, если указан («рўйхат рақами 3686»)" },
            title_hint: { type: "string", description: "Название акта из проекта, если указано" },
          },
          required: ["raw"],
        },
      },
    },
    required: ["references"],
  },
};

const REF_HINT = /№|\bN\s?\d|-сон|-son|рақам|raqam|номер|\d{1,2}[.\s]\d{1,2}[.\s]\d{4}|йил|yil|года|ПҚ|ПФ|ЎРҚ|ЎРК|ПП-|УП-/i;

/** Модель только выделяет ссылки на акты; проверку по lex.uz делает код. Работает лёгкая модель и только по абзацам, похожим на ссылки. */
export async function extractReferences(draft: string, ctx: Ctx = noCtx) {
  const { ai, settings } = await client();
  const model = settings.lightModel;
  const paras = draft.split(/\n+/).map((p) => p.trim()).filter((p) => p && REF_HINT.test(p));
  if (paras.length === 0) {
    ctx.emit({ step: "Матнда бошқа ҳужжатларга ҳаволалар кўринмади" });
    return [];
  }
  ctx.emit({ step: "Бошқа ҳужжатларга ҳаволаларни излаяпман", detail: `реквизитли ${paras.length} абзац (${model})` });
  const input = await callTool(
    ai,
    {
      model,
      kind: "refs",
      max_tokens: 3000,
      system: [
        cached(
          "Ты извлекаешь из проекта нормативного акта Республики Узбекистан ссылки на ДРУГИЕ акты (законы, указы, постановления, приказы и т. д.). " +
            "Ничего не добавляй от себя: номера и даты только те, что есть в тексте. Если даты или номера нет, оставь поле пустым. " +
            "Дату переведи в формат ДД.ММ.ГГГГ только когда она записана в проекте полностью. Одна и та же ссылка не должна повторяться.",
        ),
      ],
      tool: REFS_TOOL,
      user: [{ type: "text", text: paras.join("\n").slice(0, 30000) }],
    },
    ctx,
  );
  const refs = ((input as { references?: Record<string, string>[] }).references ?? []) as {
    raw: string; number?: string; date?: string; mj_number?: string; title_hint?: string;
  }[];
  const seen = new Set<string>();
  return refs
    .filter((r) => r.raw && draft.includes(r.raw)) // выдуманные «ссылки» отбрасываем
    .filter((r) => (seen.has(r.raw) ? false : (seen.add(r.raw), true)))
    .map((r) => ({
      raw: r.raw,
      number: r.number || undefined,
      date: r.date && /^\d{2}\.\d{2}\.\d{4}$/.test(r.date) ? r.date : undefined,
      mj_number: r.mj_number || undefined,
      title_hint: r.title_hint || undefined,
    }));
}
