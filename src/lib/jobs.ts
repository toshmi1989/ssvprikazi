import crypto from "node:crypto";
import { query } from "./db";
import { askMentor, extractReferences, generateSkeleton, reviewDraft, lexUrl, type Ctx, type ClauseRef } from "./ai";
import { verifyReference, type RefResult } from "./lex/verify";
import { refFindings } from "./lex/findings";
import { DOC_TYPES, staticSkeleton } from "./drafts";
import { getSettings } from "./settings";
import { structureChecks } from "./structure";
import { draftClause, makeOutline, regenSection, writeFromOutline } from "./compose";
import type { OutlineItem } from "./outline";

/** Долгие операции с ИИ. Каждая сообщает о ходе работы через ctx.emit: строка состояния в интерфейсе. */

export type Draft = { id: number; title: string; doc_type: string; content: string };

export async function getDraft(id: number) {
  const [d] = await query<Draft>("select id, title, doc_type, content from drafts where id = $1", [id]);
  if (!d) throw new Error("Лойиҳа топилмади");
  return d;
}

export async function snapshot(draftId: number, content: string, label: string) {
  const [last] = await query<{ content: string }>(
    "select content from draft_versions where draft_id = $1 order by id desc limit 1",
    [draftId],
  );
  if (last?.content === content) return; // не плодим одинаковые версии
  await query("insert into draft_versions(draft_id, content, label) values ($1,$2,$3)", [draftId, content, label]);
}

export async function saveDraftRow(id: number, title: string, content: string) {
  await query("update drafts set title = $2, content = $3, updated_at = now() where id = $1", [id, title || "Без названия", content]);
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Неизвестная ошибка");

const aborted = (ctx: Ctx) => {
  if (ctx.signal?.aborted) throw new Error("Тўхтатилди");
};

/** Выделить ссылки на акты, проверить по lex.uz и сохранить результат. */
export async function checkRefs(draftId: number, content: string, ctx: Ctx): Promise<RefResult[]> {
  const refs = await extractReferences(content, ctx);
  await query("delete from ref_checks where draft_id = $1", [draftId]);
  const results: RefResult[] = [];
  for (const [i, ref] of refs.entries()) {
    aborted(ctx);
    ctx.emit({ step: `lex.uz да текширяпман (${i + 1}/${refs.length})`, detail: ref.raw.slice(0, 90) });
    const r = await verifyReference(ref);
    results.push(r);
    await query(
      "insert into ref_checks(draft_id, raw, verdict, lex_id, title, url, detail) values ($1,$2,$3,$4,$5,$6,$7)",
      [draftId, r.raw, r.verdict, r.lex_id, r.title, r.url, r.detail],
    );
  }
  return results;
}

export async function outlineJob(input: { doc_type: string; brief: string }, ctx: Ctx) {
  if (!DOC_TYPES.some((t) => t.id === input.doc_type)) throw new Error("Ҳужжат турини танланг");
  if (input.brief.length < 10) throw new Error("Ҳужжат нимага доирлигини ёзинг (камида бир жумла).");
  return makeOutline(input.doc_type, input.brief, ctx);
}

export async function createDraftJob(
  input: { doc_type: string; brief: string; title: string; lex: boolean; blank: boolean; outline?: { title: string; items: OutlineItem[] } },
  ctx: Ctx,
) {
  const { doc_type: type, brief } = input;
  if (!DOC_TYPES.some((t) => t.id === type)) throw new Error("Ҳужжат турини танланг");
  let content = staticSkeleton(type);
  let notes = "";
  const { apiKey } = await getSettings();
  if (input.outline && apiKey && !input.blank) {
    content = await writeFromOutline(type, brief, input.outline.title, input.outline.items, ctx, { lex: input.lex });
  } else if (brief && apiKey && !input.blank) {
    const sk = await generateSkeleton(type, brief, ctx, { lex: input.lex }); // ошибка ИИ показывается пользователю: он выберет заготовку сам
    content = sk.content;
    notes = sk.notes;
  } else {
    ctx.emit({ step: "Оддий шаклни оляпман" });
  }
  ctx.emit({ step: "Лойиҳани сақлаяпман" });
  const title = input.title || input.outline?.title?.slice(0, 80) || (brief ? brief.slice(0, 80) : "Янги лойиҳа");
  const [row] = await query<{ id: number }>("insert into drafts(title, doc_type, content) values ($1,$2,$3) returning id", [title, type, content]);
  await snapshot(row.id, content, "Бошланғич шакл");
  if (input.outline || notes) {
    // сразу показываем структурные проверки программы: нумерация, ссылки, незаполненные места; замечания модели — отдельно от текста
    const found = input.outline ? structureChecks(content) : [];
    if (found.length || notes) {
      const [rev] = await query<{ id: number }>(
        "insert into reviews(draft_id, version_id, model, summary) values ($1, (select max(id) from draft_versions where draft_id=$1), 'дастур', $2) returning id",
        [row.id, (notes ? `Маслаҳатчи изоҳлари (улар лойиҳа матнига киритилмаган):\n${notes}\n\n` : "") + (found.length ? "Дастур тузилмани текширди. ИИ рецензияси учун «Лойиҳани текшириш» тугмасини босинг." : "")],
      );
      for (const f of found) {
        await query(
          "insert into findings(review_id, severity, quote, problem, explanation, basis, section_label) values ($1,$2,$3,$4,$5,'code',$6)",
          [rev.id, f.severity, f.quote, f.problem, f.explanation, f.section_label],
        );
      }
    }
  }
  return { id: row.id };
}

export async function reviewJob(input: { id: number; title: string; content: string; force: boolean }, ctx: Ctx) {
  const { id, title, content } = input;
  await saveDraftRow(id, title, content);
  await snapshot(id, content, "Текширувдан олдин");
  const d = await getDraft(id);
  if (d.content.trim().length < 30) throw new Error("Лойиҳа текшириш учун ҳали жуда қисқа.");

  const s = await getSettings();
  const hash = crypto.createHash("sha256").update([d.doc_type, d.title, d.content, s.model, s.depth].join("\u0001")).digest("hex");
  if (!input.force) {
    const [same] = await query<{ id: number }>("select id from reviews where draft_id=$1 and content_hash=$2 limit 1", [id, hash]);
    if (same) {
      ctx.emit({ step: "Лойиҳа ўтган текширувдан бери ўзгармаган", detail: "аввалги натижа кўрсатилди, токен сарфланмади" });
      return { reused: true as const };
    }
  }

  const r = await reviewDraft(d, ctx);
  aborted(ctx);
  ctx.emit({ step: "Иқтибосларни текширяпман: ҳар бири лойиҳада ва меъёрда сўзма-сўз бўлиши шарт" });
  const [rev] = await query<{ id: number }>(
    `insert into reviews(draft_id, version_id, model, summary, content_hash, coverage)
     values ($1, (select max(id) from draft_versions where draft_id=$1), $2, $3, $4, $5) returning id`,
    [id, r.model, r.summary, hash, JSON.stringify(r.coverage)],
  );
  for (const f of r.findings) {
    await query(
      `insert into findings(review_id, severity, quote, problem, suggestion, explanation, basis, norm_clause_id, norm_quote, section_label)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [rev.id, f.severity, f.quote, f.problem, f.suggestion, f.explanation, f.basis, f.norm_clause_id, f.norm_quote, f.section_label],
    );
  }
  // Структурные проверки выполняет программа: они точные и бесплатные
  ctx.emit({ step: "Дастур тузилмани текширяпти: рақамлаш, бандларга ва иловаларга ҳаволалар" });
  const codeFindings = structureChecks(d.content, r.structure);
  for (const f of codeFindings) {
    await query(
      `insert into findings(review_id, severity, quote, problem, explanation, basis, section_label)
       values ($1,$2,$3,$4,$5,'code',$6)`,
      [rev.id, f.severity, f.quote, f.problem, f.explanation, f.section_label],
    );
  }
  // Проверка ссылок на lex.uz. Её сбой не должен ломать рецензию: сообщаем о нём отдельным замечанием.
  let refNote: string | null = null;
  try {
    const results = await checkRefs(id, d.content, ctx);
    for (const f of refFindings(results)) {
      await query(
        `insert into findings(review_id, severity, quote, problem, explanation, basis, source_label, source_url)
         values ($1,$2,$3,$4,$5,'lex',$6,$7)`,
        [rev.id, f.severity, f.quote, f.problem, f.explanation, f.label, f.url],
      );
    }
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    refNote = errMsg(e);
  }
  if (refNote) {
    await query(
      `insert into findings(review_id, severity, problem, explanation, basis) values ($1,'advice',$2,$3,'opinion')`,
      [rev.id, "Бошқа ҳужжатларга ҳаволалар lex.uz да текширилмади", refNote],
    );
  }
  return { reused: false as const, count: r.findings.length + codeFindings.length };
}

export async function mentorJob(input: { id: number; content: string; question: string; lex: boolean; history: { q: string; a: string }[] }, ctx: Ctx) {
  const d = await getDraft(input.id);
  const r = await askMentor({ ...d, content: input.content }, input.question, ctx, { lex: input.lex, history: input.history });
  return {
    answer: r.answer,
    sources: r.sources.map((c: ClauseRef) => ({
      id: c.id,
      label: `${c.short_name}${c.heading_path ? " › " + c.heading_path : ""}`,
      text: c.text,
      url: lexUrl(c),
    })),
  };
}

export async function refsJob(input: { id: number; title: string; content: string }, ctx: Ctx) {
  await saveDraftRow(input.id, input.title, input.content);
  const results = await checkRefs(input.id, input.content, ctx);
  return { count: results.length };
}

export async function regenJob(input: { id: number; title: string; content: string; section_id: string; note: string }, ctx: Ctx) {
  const d = await getDraft(input.id);
  await saveDraftRow(input.id, input.title, input.content);
  await snapshot(input.id, input.content, "Бўлимни қайта ёзишдан олдин");
  const r = await regenSection(d.doc_type, input.content, input.section_id, input.note, ctx);
  await saveDraftRow(input.id, input.title, r.content);
  await snapshot(input.id, r.content, `Қайта ёзилди: ${r.label}`);
  return { content: r.content, label: r.label };
}

export async function addSectionJob(input: { id: number; after_id: string | null; content: string; note: string }, ctx: Ctx) {
  const d = await getDraft(input.id);
  return draftClause(d.doc_type, input.content, input.after_id, input.note, ctx);
}

export type AddinFinding = {
  id: number; severity: string; quote: string | null; problem: string; explanation: string | null; suggestion: string | null;
  basis: string; section_label: string | null; norm: string | null; norm_url: string | null; norm_quote: string | null;
};

export async function pendingFindings(draftId: number): Promise<{ summary: string | null; findings: AddinFinding[] }> {
  const [rev] = await query<{ id: number; summary: string | null }>("select id, summary from reviews where draft_id=$1 order by id desc limit 1", [draftId]);
  if (!rev) return { summary: null, findings: [] };
  const rows = await query<{
    id: number; severity: string; quote: string | null; problem: string; explanation: string | null; suggestion: string | null; basis: string; section_label: string | null;
    norm_quote: string | null; short_name: string | null; heading_path: string | null; anchor_id: string | null; lex_doc_id: string | null; source_label: string | null; source_url: string | null;
  }>(
    `select f.id, f.severity, f.quote, f.problem, f.explanation, f.suggestion, f.basis, f.section_label, f.norm_quote,
            d.short_name, c.heading_path, c.anchor_id, d.lex_doc_id, f.source_label, f.source_url
     from findings f left join clauses c on c.id = f.norm_clause_id left join documents d on d.id = c.document_id
     where f.review_id = $1 and f.status = 'pending'
     order by array_position(array['critical','major','minor','advice'], f.severity), f.id`,
    [rev.id],
  );
  const { stripClauseIds } = await import("./drafts");
  return {
    summary: rev.summary,
    findings: rows.map((r) => ({
      id: r.id, severity: r.severity, quote: r.quote, problem: r.problem, explanation: stripClauseIds(r.explanation), suggestion: r.suggestion, basis: r.basis,
      section_label: r.section_label, norm_quote: r.norm_quote,
      norm: r.short_name ? `${r.short_name}${r.heading_path ? " › " + r.heading_path : ""}` : r.source_label,
      norm_url: r.short_name ? lexUrl({ lex_doc_id: r.lex_doc_id, anchor_id: r.anchor_id }) : r.source_url,
    })),
  };
}

/** Word плагини: ҳужжат матни лойиҳа сифатида сақланади (веб-иловада ҳам кўринади), рецензия ўтказилади, очиқ изоҳлар қайтарилади. */
export async function addinReviewJob(input: { text: string; draft_id: number | null; doc_type: string; title: string; force: boolean }, ctx: Ctx) {
  const text = input.text.replace(/\r\n?/g, "\n").trim();
  if (text.length < 30) throw new Error("Ҳужжат матни жуда қисқа.");
  if (text.length > 400_000) throw new Error("Ҳужжат жуда катта (400 минг белгидан кам бўлсин).");
  if (!DOC_TYPES.some((t) => t.id === input.doc_type)) throw new Error("Ҳужжат турини танланг.");
  let id = input.draft_id;
  if (id) {
    const [e] = await query<{ id: number }>("select id from drafts where id=$1", [id]);
    if (!e) id = null;
  }
  const title = input.title.trim().slice(0, 120) || text.split("\n").find((l) => l.trim().length > 3)?.trim().slice(0, 80) || "Word ҳужжати";
  ctx.emit({ step: "Ҳужжат матнини қабул қилдим", detail: `${text.length} белги` });
  if (!id) {
    const [row] = await query<{ id: number }>("insert into drafts(title, doc_type, content) values ($1,$2,$3) returning id", [title, input.doc_type, text]);
    id = row.id;
    await snapshot(id, text, "Word дан юборилди");
  } else {
    await query("update drafts set doc_type=$2 where id=$1", [id, input.doc_type]);
    await snapshot(id, text, "Word дан юборилди");
  }
  const r = await reviewJob({ id, title, content: text, force: input.force }, ctx);
  const f = await pendingFindings(id);
  return { draft_id: id, reused: r.reused, ...f };
}
