"use server";

import { requireAuth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { askMentor, extractReferences, generateSkeleton, reviewDraft, lexUrl, type ClauseRef } from "@/lib/ai";
import { verifyReference, type RefResult } from "@/lib/lex/verify";
import { refFindings } from "@/lib/lex/findings";
import { DOC_TYPES, staticSkeleton } from "@/lib/drafts";
import { getSettings } from "@/lib/settings";

type Draft = { id: number; title: string; doc_type: string; content: string };

async function getDraft(id: number) {
  const [d] = await query<Draft>("select id, title, doc_type, content from drafts where id = $1", [id]);
  if (!d) throw new Error("Проект не найден");
  return d;
}

async function snapshot(draftId: number, content: string, label: string) {
  const [last] = await query<{ content: string }>(
    "select content from draft_versions where draft_id = $1 order by id desc limit 1",
    [draftId],
  );
  if (last?.content === content) return; // не плодим одинаковые версии
  await query("insert into draft_versions(draft_id, content, label) values ($1,$2,$3)", [draftId, content, label]);
}


/** Выделить ссылки на акты, проверить по lex.uz и сохранить результат. */
async function checkRefs(draftId: number, content: string): Promise<RefResult[]> {
  const refs = await extractReferences(content);
  await query("delete from ref_checks where draft_id = $1", [draftId]);
  const results: RefResult[] = [];
  for (const ref of refs) {
    const r = await verifyReference(ref);
    results.push(r);
    await query(
      "insert into ref_checks(draft_id, raw, verdict, lex_id, title, url, detail) values ($1,$2,$3,$4,$5,$6,$7)",
      [draftId, r.raw, r.verdict, r.lex_id, r.title, r.url, r.detail],
    );
  }
  return results;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : "Неизвестная ошибка");

export async function createDraft(formData: FormData) {
  await requireAuth();
  const type = String(formData.get("doc_type") ?? "");
  const brief = String(formData.get("brief") ?? "").trim();
  let title = String(formData.get("title") ?? "").trim();
  if (!DOC_TYPES.some((t) => t.id === type)) throw new Error("Выберите вид документа");

  let content = staticSkeleton(type);
  const { apiKey } = await getSettings();
  if (brief && apiKey) {
    try {
      content = await generateSkeleton(type, brief);
    } catch {
      // остаётся статичный каркас: ИИ — помощь, а не условие
    }
  }
  if (!title) title = brief ? brief.slice(0, 80) : "Новый проект";
  const [row] = await query<{ id: number }>(
    "insert into drafts(title, doc_type, content) values ($1,$2,$3) returning id",
    [title, type, content],
  );
  await snapshot(row.id, content, "Исходный каркас");
  redirect(`/drafts/${row.id}`);
}

export async function saveDraft(id: number, title: string, content: string) {
  await requireAuth();
  await query("update drafts set title = $2, content = $3, updated_at = now() where id = $1", [id, title || "Без названия", content]);
  return { ok: true as const };
}

export async function deleteDraft(id: number) {
  await requireAuth();
  await query("delete from drafts where id = $1", [id]);
  revalidatePath("/drafts");
  redirect("/drafts");
}

export async function runReview(id: number, title: string, content: string) {
  await requireAuth();
  try {
    await saveDraft(id, title, content);
    await snapshot(id, content, "Перед проверкой");
    const d = await getDraft(id);
    if (d.content.trim().length < 30) return { error: "Проект пока слишком короткий для проверки." };
    const r = await reviewDraft(d);
    const [rev] = await query<{ id: number }>(
      `insert into reviews(draft_id, version_id, model, summary)
       values ($1, (select max(id) from draft_versions where draft_id=$1), $2, $3) returning id`,
      [id, r.model, r.summary],
    );
    for (const f of r.findings) {
      await query(
        `insert into findings(review_id, severity, quote, problem, suggestion, explanation, basis, norm_clause_id, norm_quote)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [rev.id, f.severity, f.quote, f.problem, f.suggestion, f.explanation, f.basis, f.norm_clause_id, f.norm_quote],
      );
    }
    // Проверка ссылок на lex.uz. Её сбой не должен ломать рецензию: сообщаем о нём отдельным замечанием.
    let refNote: string | null = null;
    try {
      const results = await checkRefs(id, d.content);
      for (const f of refFindings(results)) {
        await query(
          `insert into findings(review_id, severity, quote, problem, explanation, basis, source_label, source_url)
           values ($1,$2,$3,$4,$5,'lex',$6,$7)`,
          [rev.id, f.severity, f.quote, f.problem, f.explanation, f.label, f.url],
        );
      }
    } catch (e) {
      refNote = msg(e);
    }
    if (refNote) {
      await query(
        `insert into findings(review_id, severity, problem, explanation, basis) values ($1,'advice',$2,$3,'opinion')`,
        [rev.id, "Ссылки на другие акты не проверены по lex.uz", refNote],
      );
    }
    revalidatePath(`/drafts/${id}`);
    return { ok: true as const };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Принять замечание: заменить фрагмент на итоговую формулировку (предложенную или вашу). */
export async function applyFinding(draftId: number, findingId: number, currentContent: string, finalText: string) {
  await requireAuth();
  const [f] = await query<{ id: number; quote: string | null; suggestion: string | null }>(
    "select f.id, f.quote, f.suggestion from findings f join reviews r on r.id=f.review_id where f.id=$1 and r.draft_id=$2",
    [findingId, draftId],
  );
  if (!f) return { error: "Замечание не найдено" };
  const text = finalText.trim();
  if (!text) return { error: "Пустая формулировка: чтобы удалить фрагмент, правьте текст вручную" };

  let next: string;
  if (!f.quote) {
    next = currentContent.replace(/\s+$/, "") + "\n\n" + text + "\n";
  } else {
    const idx = currentContent.indexOf(f.quote);
    if (idx === -1) return { error: "Фрагмент в тексте уже изменён. Найдите место вручную и вставьте формулировку." };
    next = currentContent.slice(0, idx) + text + currentContent.slice(idx + f.quote.length);
  }
  await snapshot(draftId, currentContent, `До правки: ${text.slice(0, 40)}`);
  await query("update drafts set content=$2, updated_at=now() where id=$1", [draftId, next]);
  await snapshot(draftId, next, "После правки");
  await query(
    "update findings set status=$2, final_text=$3, decided_at=now() where id=$1",
    [findingId, text === (f.suggestion ?? "").trim() ? "accepted" : "edited", text],
  );
  revalidatePath(`/drafts/${draftId}`);
  return { ok: true as const, content: next };
}

export async function rejectFinding(draftId: number, findingId: number) {
  await requireAuth();
  await query(
    `update findings set status='rejected', decided_at=now()
     where id=$1 and review_id in (select id from reviews where draft_id=$2)`,
    [findingId, draftId],
  );
  revalidatePath(`/drafts/${draftId}`);
  return { ok: true as const };
}

export async function restoreVersion(draftId: number, versionId: number, currentContent: string) {
  await requireAuth();
  const [v] = await query<{ content: string }>("select content from draft_versions where id=$1 and draft_id=$2", [versionId, draftId]);
  if (!v) return { error: "Версия не найдена" };
  await snapshot(draftId, currentContent, "До восстановления версии");
  await query("update drafts set content=$2, updated_at=now() where id=$1", [draftId, v.content]);
  revalidatePath(`/drafts/${draftId}`);
  return { ok: true as const, content: v.content };
}

export async function askMentorAction(draftId: number, content: string, question: string) {
  await requireAuth();
  try {
    const d = await getDraft(draftId);
    const r = await askMentor({ ...d, content }, question);
    return {
      answer: r.answer,
      sources: r.sources.map((c: ClauseRef) => ({
        id: c.id,
        label: `${c.short_name}${c.heading_path ? " › " + c.heading_path : ""}`,
        text: c.text,
        url: lexUrl(c),
      })),
    };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Проверка ссылок проекта на другие акты по lex.uz: наличие, статус, реквизиты. */
export async function runRefChecks(draftId: number, title: string, content: string) {
  await requireAuth();
  try {
    await saveDraft(draftId, title, content);
    const results = await checkRefs(draftId, content);
    revalidatePath(`/drafts/${draftId}`);
    return { ok: true as const, count: results.length };
  } catch (e) {
    return { error: msg(e) };
  }
}
