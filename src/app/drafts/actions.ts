"use server";

import { requireAuth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { snapshot, saveDraftRow } from "@/lib/jobs";

export async function saveDraft(id: number, title: string, content: string) {
  await requireAuth();
  await saveDraftRow(id, title, content);
  return { ok: true as const };
}

export async function deleteDraft(id: number) {
  await requireAuth();
  await query("delete from drafts where id = $1", [id]);
  revalidatePath("/drafts");
  redirect("/drafts");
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

