import Anthropic from "@anthropic-ai/sdk";
import { query } from "./db";
import { getSettings } from "./settings";
import { docTypeLabel, docTypeUz, isNormative } from "./drafts";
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

async function client() {
  const s = await getSettings();
  if (!s.apiKey) throw new AiNotConfigured();
  return { ai: new Anthropic({ apiKey: s.apiKey }), model: s.model };
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function lexUrl(c: Pick<ClauseRef, "lex_doc_id" | "anchor_id">) {
  return c.lex_doc_id && c.anchor_id ? `https://lex.uz/docs/${c.lex_doc_id}#${c.anchor_id}` : null;
}

/** Подбор самых близких абзацев регуляторики по тексту (триграммное сходство). */
export async function retrieve(texts: string[], perText = 3, cap = 70): Promise<ClauseRef[]> {
  const seen = new Map<number, ClauseRef>();
  for (const t of texts) {
    const probe = t.slice(0, 400).trim();
    if (probe.length < 15) continue;
    const rows = await query<ClauseRef>(
      `select c.id, d.short_name, c.heading_path, c.number, c.text, c.anchor_id, d.lex_doc_id, d.edition_note
       from clauses c join documents d on d.id = c.document_id
       where d.is_active and not c.is_note and length(c.text) > 25
       order by similarity(c.text, $1) desc limit $2`,
      [probe, perText],
    );
    for (const r of rows) if (!seen.has(r.id)) seen.set(r.id, r);
    if (seen.size >= cap) break;
  }
  return [...seen.values()].slice(0, cap);
}

async function typeGuidance(type: string): Promise<ClauseRef[]> {
  const kw = docTypeUz(type);
  if (!kw) return [];
  return query<ClauseRef>(
    `select c.id, d.short_name, c.heading_path, c.number, c.text, c.anchor_id, d.lex_doc_id, d.edition_note
     from clauses c join documents d on d.id = c.document_id
     where d.is_active and not c.is_note and length(c.text) > 25
     order by similarity(c.text, $1) desc limit 8`,
    [kw],
  );
}

function renderClauses(cl: ClauseRef[]) {
  return cl
    .map((c) => `[C${c.id}] ${c.short_name}${c.heading_path ? " › " + c.heading_path : ""}\n${c.text.slice(0, 1200)}`)
    .join("\n\n");
}


const LEX_RULES =
  " Если нужно сослаться на другой акт или проверить, действует ли он, используй инструменты find_acts и get_act (живой поиск на lex.uz). " +
  "Ссылайся на акт только после get_act и бери номер, дату и статус оттуда, а не из памяти. Утративший силу акт в проект не предлагай. " +
  "Если инструменты вернули ошибку или ничего не нашли, так и скажи, а в тексте оставь пометку [проверить на lex.uz].";

/** Цикл «модель просит инструмент — код выполняет — модель продолжает». Число запросов к lex.uz ограничено. */
async function withLexTools(
  ai: Anthropic,
  model: string,
  system: string,
  user: string,
  maxTokens: number,
  maxTurns = 6,
): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  const textOf = (c: Anthropic.ContentBlock[]) => c.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  let calls = 0;
  for (let turn = 0; turn < maxTurns; turn++) {
    const res = await ai.messages.create({ model, max_tokens: maxTokens, system, tools: LEX_TOOLS, messages });
    if (res.stop_reason !== "tool_use") return textOf(res.content);
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      calls++;
      const out = calls > 12 ? "Лимит запросов к lex.uz исчерпан. Заверши ответ с пометками [проверить на lex.uz]." : await executeLexTool(b.name, b.input);
      results.push({ type: "tool_result", tool_use_id: b.id, content: out });
    }
    messages.push({ role: "user", content: results });
  }
  // лимит ходов: просим закончить без новых запросов
  const last = messages[messages.length - 1];
  last.content = [...(last.content as Anthropic.ToolResultBlockParam[]), { type: "text", text: "Заверши ответ сейчас, без новых запросов." }];
  const res = await ai.messages.create({ model, max_tokens: maxTokens, system, tools: LEX_TOOLS, tool_choice: { type: "none" }, messages });
  return textOf(res.content);
}

const MENTOR =
  "Ты — наставник и рецензент проектов приказов и нормативно-правовых актов Республики Узбекистан. " +
  "Пользователь — один человек, он сам принимает все решения. Объясняй просто и по делу, как опытный коллега: что не так, почему, как исправить. " +
  "Тексты норм и проектов — на узбекском (кириллица); свои пояснения пиши по-русски, а предлагаемые формулировки — на языке проекта. " +
  "Опирайся ТОЛЬКО на приведённые ниже абзацы регуляторики с метками [C<id>]. Никогда не выдумывай нормы, номера пунктов и цитаты. " +
  "Если опоры в приведённых абзацах нет, прямо скажи, что это твоё мнение, а не норма.";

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

const FINDINGS_TOOL = {
  name: "report_review",
  description: "Сообщить результат рецензии проекта",
  input_schema: {
    type: "object" as const,
    properties: {
      summary: { type: "string", description: "Итог для автора: 2-4 предложения, по-русски, с оценкой и главным приоритетом" },
      findings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            severity: { type: "string", enum: ["critical", "major", "minor", "advice"] },
            quote: { type: "string", description: "Дословный фрагмент проекта (до 300 знаков). Пусто, если речь об отсутствующем элементе" },
            problem: { type: "string", description: "Что не так, одним-двумя предложениями" },
            explanation: { type: "string", description: "Почему это важно, как сказал бы наставник" },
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

export async function reviewDraft(draft: { title: string; doc_type: string; content: string }) {
  const { ai, model } = await client();
  const paragraphs = draft.content.split(/\n+/).map((p) => p.trim()).filter((p) => p.length > 20).slice(0, 40);
  const [near, guide] = await Promise.all([retrieve(paragraphs), typeGuidance(draft.doc_type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()];

  const note = isNormative(draft.doc_type)
    ? ""
    : "\nВАЖНО: загруженная регуляторика описывает нормативно-правовые акты, а не этот вид документа. Для кадровых и иных приказов опоры в ней почти нет: бери basis только если норма применима по смыслу, иначе давай замечание как мнение и скажи об этом в итоге.";

  const res = await ai.messages.create({
    model,
    max_tokens: 8000,
    system: MENTOR + note,
    tools: [FINDINGS_TOOL],
    tool_choice: { type: "tool", name: FINDINGS_TOOL.name },
    messages: [
      {
        role: "user",
        content:
          `Вид документа: ${docTypeLabel(draft.doc_type)}\nНазвание: ${draft.title}\n\n` +
          `=== ПРОЕКТ ===\n${draft.content}\n\n=== РЕГУЛЯТОРИКА (единственная допустимая опора) ===\n${renderClauses(clauses)}\n\n` +
          "Проверь проект: структура и реквизиты, юридико-техническое оформление, формулировки, соответствие приведённым нормам. " +
          "Давай только замечания, которые действительно нужны; не повторяйся. Сначала самые важные.",
      },
    ],
  });

  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("Модель не вернула результат рецензии");
  const out = block.input as { summary?: string; findings?: RawFinding[] };
  return {
    model,
    summary: out.summary ?? "",
    findings: validateFindings(out.findings ?? [], draft.content, clauses),
  };
}

/** Вопрос наставнику по текущему проекту. */
export async function askMentor(draft: { title: string; doc_type: string; content: string }, question: string) {
  const { ai, model } = await client();
  const [near, guide] = await Promise.all([retrieve([question, ...draft.content.split(/\n+/).slice(0, 6)], 4, 30), typeGuidance(draft.doc_type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  const clauses = [...map.values()];

  const answer = await withLexTools(
    ai,
    model,
    MENTOR +
      " Отвечай коротко. Когда опираешься на норму из приведённых абзацев, ставь метку [C<id>] сразу после утверждения. Если нужной нормы среди абзацев нет, так и скажи." +
      LEX_RULES,
    `Вид документа: ${docTypeLabel(draft.doc_type)}\n\n=== ПРОЕКТ (текущий) ===\n${draft.content.slice(0, 12000)}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses(clauses)}\n\n=== ВОПРОС ===\n${question}`,
    2500,
  );
  const cited = new Set([...answer.matchAll(/\[C(\d+)\]/g)].map((m) => Number(m[1])));
  const sources = clauses.filter((c) => cited.has(c.id));
  return { answer, sources };
}

/** Каркас проекта под описание ситуации. */
export async function generateSkeleton(type: string, brief: string) {
  const { ai, model } = await client();
  const [near, guide] = await Promise.all([retrieve([brief], 6, 30), typeGuidance(type)]);
  const map = new Map<number, ClauseRef>();
  for (const c of [...guide, ...near]) map.set(c.id, c);
  return withLexTools(
    ai,
    model,
    MENTOR +
      " Составь каркас проекта документа на узбекском (кириллица): реквизиты, название, преамбула, нумерованные пункты. " +
      "Неизвестные данные оставляй в квадратных скобках [ ... ]. Не придумывай номера и даты актов: на другие акты ссылайся только по данным lex.uz. " +
      "Выведи только текст проекта, без пояснений." +
      LEX_RULES,
    `Вид документа: ${docTypeLabel(type)}\nЧто нужно оформить: ${brief}\n\n=== РЕГУЛЯТОРИКА ===\n${renderClauses([...map.values()])}`,
    4000,
  );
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

/** Модель только выделяет ссылки на акты; проверку по lex.uz делает код. */
export async function extractReferences(draft: string) {
  const { ai, model } = await client();
  const res = await ai.messages.create({
    model,
    max_tokens: 4000,
    system:
      "Ты извлекаешь из проекта нормативного акта Республики Узбекистан ссылки на ДРУГИЕ акты (законы, указы, постановления, приказы и т. д.). " +
      "Ничего не добавляй от себя: номера и даты только те, что есть в тексте. Если даты или номера нет, оставь поле пустым. " +
      "Дату переведи в формат ДД.ММ.ГГГГ только когда она записана в проекте полностью. Одна и та же ссылка не должна повторяться.",
    tools: [REFS_TOOL],
    tool_choice: { type: "tool", name: REFS_TOOL.name },
    messages: [{ role: "user", content: draft.slice(0, 40000) }],
  });
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") return [];
  const refs = ((block.input as { references?: Record<string, string>[] }).references ?? []) as {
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
