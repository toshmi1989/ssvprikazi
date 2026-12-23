/**
 * Проверка работы с моделью без настоящего ключа: поддельный сервер Anthropic по SSE.
 * Сценарии: модель отвергает tool_choice (как в жизни) → переход в режим auto; ответ текстом → напоминание;
 * lex-инструменты при создании каркаса; кеш-метки; учёт токенов.
 */
import http from "node:http";
import assert from "node:assert/strict";

process.env.DATA_DIR = ":memory:";
process.env.SEED_ON_EMPTY = "0";

const calls: any[] = [];
let mode: "reject_force" | "text_first" | "skeleton" = "reject_force";

function sse(res: http.ServerResponse, content: any[], stop = "end_turn") {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const w = (ev: string, d: any) => res.write(`event: ${ev}\ndata: ${JSON.stringify({ type: ev, ...d })}\n\n`);
  w("message_start", { message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 800 } } });
  content.forEach((c, i) => {
    if (c.type === "text") {
      w("content_block_start", { index: i, content_block: { type: "text", text: "" } });
      w("content_block_delta", { index: i, delta: { type: "text_delta", text: c.text } });
    } else {
      w("content_block_start", { index: i, content_block: { type: "tool_use", id: "t" + i, name: c.name, input: {} } });
      const json = JSON.stringify(c.input);
      w("content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: json.slice(0, 40) } });
      w("content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: json.slice(40) } });
    }
    w("content_block_stop", { index: i });
  });
  w("message_delta", { delta: { stop_reason: stop }, usage: { output_tokens: 50 } });
  w("message_stop", {});
  res.end();
}

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    calls.push(j);
    const forced = j.tool_choice?.type === "tool" || j.tool_choice?.type === "any";
    if (mode === "reject_force" && forced) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: 'tool_choice: type "tool" and "any" are not supported for this model.' } }));
    }
    const tool = j.tools?.[0]?.name;
    if (tool === "report_review") {
      if (mode === "text_first" && j.messages.length === 1) return sse(res, [{ type: "text", text: "Вот мои замечания…" }]);
      return sse(res, [{ type: "tool_use", name: "report_review", input: { summary: "ок", findings: [{ severity: "major", problem: "p1", quote: "Нет такого", clause_id: 1 }] } }], "tool_use");
    }
    if (tool === "report_outline")
      return sse(res, [{ type: "tool_use", name: "report_outline", input: { title: "Тартибни тасдиқлаш тўғрисида", items: [
        { kind: "preamble", title: "Муқаддима", brief: "асос" }, { kind: "chapter", title: "Умумий қоидалар", brief: "" },
        { kind: "clause", title: "Мақсад", brief: "мақсад" }, { kind: "clause", title: "Талаблар", brief: "талаблар" },
        { kind: "clause", title: "Назорат", brief: "назорат 2-банд бўйича" }, { kind: "annex", title: "Низом", brief: "" }, { kind: "clause", title: "Умумий", brief: "низом" } ] } }], "tool_use");
    const bodyStr = JSON.stringify(j.messages);
    if (bodyStr.includes("ПИШИ СЕЙЧАС") || bodyStr.includes("ПЕРЕПИШИ ЭТОТ РАЗДЕЛ")) {
      const m = bodyStr.match(/Пункт (\d+): ([^\\]*)/);
      return sse(res, [{ type: "text", text: bodyStr.includes("ПЕРЕПИШИ") ? "**Қайта ёзилган** банд матни" : m ? `${m[2]} бўйича матн (1-бандга қаранг).` : "Реквизитлар ва муқаддима матни" }]);
    }
    if (tool === "report_references") return sse(res, [{ type: "tool_use", name: "report_references", input: { references: [{ raw: "приказом №31 от 03.01.2025" }] } }], "tool_use");
    // скелет: первый ход просит find_acts, второй пишет текст с markdown
    const hasResult = JSON.stringify(j.messages).includes("tool_result");
    if (!hasResult && j.tools) return sse(res, [{ type: "tool_use", name: "find_acts", input: { title: "рентген" } }], "tool_use");
    return sse(res, [{ type: "text", text: "**1-боб.** Умумий қоидалар\n# Сарлавҳа\n- банд" }]);
  });
});

async function main() {
  await new Promise<void>((r) => server.listen(3998, r));
  process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:3998";
  process.env.ANTHROPIC_API_KEY = "sk-test";
  process.env.LEX_BASE = "http://127.0.0.1:1"; // lex.uz недоступен: инструмент вернёт ошибку, цикл должен продолжиться
  process.env.LEX_MIN_INTERVAL_MS = "0";
  const { stripClauseIds } = await import("../src/lib/drafts");
  assert.equal(stripClauseIds("Келишилади (C958, C960). Намунада (C1208, C1235) бор [C12]."), "Келишилади. Намунада бор.");
  assert.equal(stripClauseIds("Матн C958, C960. Бошқа."), "Матн. Бошқа.");
  const { reviewDraft, generateSkeleton, extractReferences, stripMarkdown, splitNotes, fixToolInput } = await import("../src/lib/ai");
  const { query, closeDb } = await import("../src/lib/db");

  // 1. модель не принимает принудительный tool_choice
  const steps: string[] = [];
  const r = await reviewDraft({ title: "t", doc_type: "other", content: "Сарлавҳа\n\nБиринчи банд матни етарлича узун ёзилган." }, { emit: (e) => steps.push(e.step) });
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].basis, "opinion"); // цитаты нет в проекте — проверка кода сработала
  assert.equal(r.findings[0].quote, null);
  assert.ok(calls.some((c) => c.tool_choice?.type === "tool"), "сначала пробуем принудительный режим");
  assert.ok(calls.some((c) => c.tool_choice?.type === "auto"), "после 400 переходим на auto");
  assert.ok(steps.some((s) => s.startsWith("Лойиҳани меъёрлар билан")), "есть сообщения о ходе работы");
  // повторный вызов уже не пробует принудительный режим
  calls.length = 0;
  await reviewDraft({ title: "t", doc_type: "other", content: "Сарлавҳа\n\nБиринчи банд матни етарлича узун ёзилган." });
  assert.ok(!calls.some((c) => c.tool_choice?.type === "tool"), "запомнили, что модель не принимает force");

  // 2. кеш-метки: справочник и системный промпт
  const c0 = calls[0];
  assert.ok(c0.system.some((b: any) => b.cache_control), "system с cache_control");
  assert.ok(JSON.stringify(c0.messages).includes("cache_control"), "справочный блок с cache_control");

  // 3. модель ответила текстом → один раз напоминаем
  mode = "text_first";
  calls.length = 0;
  const r2 = await reviewDraft({ title: "t", doc_type: "other", content: "Сарлавҳа\n\nБиринчи банд матни етарлича узун ёзилган." });
  assert.equal(r2.findings.length, 1);
  assert.equal(calls.filter((c) => c.tools?.[0]?.name === "report_review").length, 2);

  // 4. ссылки: лёгкая модель, только абзацы с реквизитами
  mode = "reject_force";
  calls.length = 0;
  const refs = await extractReferences("Преамбула без ссылок.\nВ соответствии с приказом №31 от 03.01.2025 г. утвердить.");
  assert.equal(refs.length, 1);
  assert.equal(calls[0].model, "claude-haiku-5-5");
  assert.ok(!JSON.stringify(calls[0].messages).includes("Преамбула без ссылок"), "лишние абзацы не отправляются");
  calls.length = 0;
  assert.deepEqual(await extractReferences("Просто текст без реквизитов, длинный абзац."), []);
  assert.equal(calls.length, 0, "без ссылок вызова модели нет");

  // 5. каркас с инструментом lex: ход цикла, прогресс, очистка markdown
  mode = "skeleton";
  const st: string[] = [];
  const { content: sk } = await generateSkeleton("minister_order", "рентген кабинет тартиби", { emit: (e) => st.push(e.step) });
  assert.ok(st.some((s) => s.startsWith("lex.uz дан излаяпман")), "видно, что ищем на lex.uz: " + st.join(" | "));
  assert.ok(!sk.includes("**") && !sk.includes("#"), "markdown убран: " + sk);
  assert.ok(sk.includes("— банд"));
  assert.equal(stripMarkdown("Матн\n---\n*[Эслатма]* охири *курсив* бор"), "Матн\n\n[Эслатма] охири курсив бор");
  assert.deepEqual(splitNotes("1. Банд.\n\n=== ИЗОҲЛАР ===\nЎРҚ-789 текширинг."), { content: "1. Банд.", notes: "ЎРҚ-789 текширинг." });
  assert.deepEqual(splitNotes("1. Банд."), { content: "1. Банд.", notes: "" });
  calls.length = 0;
  await generateSkeleton("minister_order", "рентген", undefined, { lex: false });
  assert.ok(!calls[0].tools, "без lex инструменты не передаются");
  assert.equal(calls.length, 1, "без lex — один вызов");

  // 5b. создание по плану: план → разделы → нумерация программой
  mode = "reject_force";
  const { makeOutline, writeFromOutline, regenSection } = await import("../src/lib/compose");
  const { parseStructure } = await import("../src/lib/structure");
  const ol = await makeOutline("minister_order", "рентген кабинетлари тартиби");
  assert.equal(ol.items[0].kind, "preamble");
  assert.equal(ol.items.length, 7);
  calls.length = 0;
  const stepsW: string[] = [];
  const doc = await writeFromOutline("minister_order", "рентген", ol.title, ol.items, { emit: (e) => stepsW.push(e.step) });
  assert.ok(doc.includes("1-боб. Умумий қоидалар"), doc);
  assert.ok(doc.includes("1. Мақсад бўйича матн"), "номер проставляет программа: " + doc);
  assert.ok(doc.includes("3. Назорат бўйича матн"));
  assert.ok(doc.includes("1-илова\nНизом") && doc.includes("1. Умумий бўйича матн"), "в приложении нумерация заново");
  assert.equal(parseStructure(doc).sections.filter((x) => x.kind === "clause").length, 4);
  assert.equal(calls.length, 5, "один вызов на preamble и каждый пункт; главы и приложения без модели");
  assert.ok(JSON.stringify(calls[0].messages).includes("ПЛАН ДОКУМЕНТА"));
  assert.ok(JSON.stringify(calls[3].messages).includes("УЖЕ НАПИСАНО") && JSON.stringify(calls[3].messages).includes("Мақсад бўйича матн"), "следующий раздел видит предыдущие");
  assert.ok(calls.every((c) => c.system.some((b: any) => b.cache_control)), "кеш у всех вызовов");
  assert.ok(stepsW.some((x) => x.startsWith("Бўлим 2/5")), stepsW.join(" | "));
  const rg = await regenSection("minister_order", doc, "main-c2", "қисқароқ", { emit: () => {} });
  assert.ok(rg.content.includes("2. Қайта ёзилган банд матни"), rg.content);
  assert.ok(rg.content.includes("1. Мақсад бўйича матн") && rg.content.includes("3. Назорат бўйича матн"), "соседние разделы не тронуты");

  // 6. учёт токенов
  const [u] = await query<{ n: string; cr: string }>("select count(*) n, sum(cache_read) cr from usage_log");
  assert.ok(Number(u.n) >= 5 && Number(u.cr) > 0);

  // стоимость: 1000 вход + 800 из кеша + 50 выход при цене 3/15 за млн
  const { costUsd } = await import("../src/lib/cost");
  const c = costUsd({ input: 1000, output: 50, cacheRead: 800, cacheWrite: 0 }, { in: 3, out: 15 })!;
  assert.ok(Math.abs(c - (1000 * 3 + 800 * 0.3 + 50 * 15) / 1e6) < 1e-12);
  assert.equal(costUsd({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, undefined), null);
  const seen: any[] = [];
  mode = "reject_force";
  await extractReferences("В соответствии с приказом №31 от 03.01.2025 г.", { emit: () => {}, onUsage: (u) => seen.push(u) });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].model, "claude-haiku-5-5");
  assert.equal(seen[0].cacheRead, 800);

  assert.equal(stripMarkdown("**а** б"), "а б");

  // массив пришёл строкой / объектом / null — не должно быть «x.map is not a function»
  const sch = { properties: { summary: { type: "string" }, findings: { type: "array" } } };
  assert.deepEqual((fixToolInput({ summary: "s", findings: '[{"a":1}]' }, sch) as any).findings, [{ a: 1 }]);
  assert.deepEqual((fixToolInput({ findings: { a: 1 } }, sch) as any).findings, [{ a: 1 }]);
  assert.deepEqual((fixToolInput({ findings: { "0": { a: 1 } } }, sch) as any).findings, [{ a: 1 }]);
  assert.deepEqual((fixToolInput({ findings: "не json" }, sch) as any).findings, []);
  assert.deepEqual((fixToolInput({ findings: null }, sch) as any).findings, []);
  assert.deepEqual((fixToolInput({ findings: [1] }, sch) as any).findings, [1]);
  console.log("fixToolInput: ok");
  console.log("ИИ: все проверки пройдены");
  await closeDb();
  server.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
