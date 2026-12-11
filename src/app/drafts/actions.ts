"use server";

import { requireAuth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { snapshot, saveDraftRow } from "@/lib/jobs";
import mammoth from "mammoth";
import { parseLex } from "@/lib/regulations";
import { DOC_TYPES } from "@/lib/drafts";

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
  if (!f) return { error: "Изоҳ топилмади" };
  const text = finalText.trim();
  if (!text) return { error: "Бўш матн: парчани ўчириш учун матнни қўлда таҳрирланг" };

  let next: string;
  if (!f.quote) {
    next = currentContent.replace(/\s+$/, "") + "\n\n" + text + "\n";
  } else {
    const idx = currentContent.indexOf(f.quote);
    if (idx === -1) return { error: "Бу парча матнда аллақачон ўзгарган. Жойни қўлда топиб, матнни қўйинг." };
    next = currentContent.slice(0, idx) + text + currentContent.slice(idx + f.quote.length);
  }
  await snapshot(draftId, currentContent, `Тузатишдан олдин: ${text.slice(0, 40)}`);
  await query("update drafts set content=$2, updated_at=now() where id=$1", [draftId, next]);
  await snapshot(draftId, next, "Тузатишдан кейин");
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
  if (!v) return { error: "Версия топилмади" };
  await snapshot(draftId, currentContent, "Версияни тиклашдан олдин");
  await query("update drafts set content=$2, updated_at=now() where id=$1", [draftId, v.content]);
  revalidatePath(`/drafts/${draftId}`);
  return { ok: true as const, content: v.content };
}


/** Рецензия: готовый текст (вставленный или из файла) становится проектом. */
export async function importDraft(formData: FormData): Promise<{ id: number } | { error: string }> {
  await requireAuth();
  const type = String(formData.get("doc_type") ?? "");
  if (!DOC_TYPES.some((t) => t.id === type)) return { error: "Ҳужжат турини танланг." };
  let text = String(formData.get("text") ?? "").trim();
  let name = "";
  let docx: Buffer | null = null;
  const file = formData.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > 3_000_000) return { error: "Файл жуда катта (3 МБ дан кам бўлсин)." };
    name = file.name.replace(/\.[^.]+$/, "");
    const buf = Buffer.from(await file.arrayBuffer());
    const low = file.name.toLowerCase();
    if (buf.subarray(0, 4).toString("hex") === "d0cf11e0") return { error: "Бу эски .doc формати. Уни Word да .docx қилиб сақланг ёки матнни қўйинг." };
    if (low.endsWith(".docx")) {
      text = (await mammoth.extractRawText({ buffer: buf })).value.trim();
      docx = buf; // асл файлни сақлаймиз: изоҳлар шу файлга қўшилади, жадваллар бузилмайди
    } else if (low.endsWith(".html") || low.endsWith(".htm") || /^\s*<(!doctype|html)/i.test(buf.subarray(0, 200).toString("utf8"))) {
      const html = buf.toString("utf8");
      const clauses = parseLex(html).clauses;
      text = clauses.length ? clauses.map((c) => c.text).join("\n\n") : html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    } else {
      text = buf.toString("utf8").trim();
    }
  }
  if (text.length < 30) return { error: "Матн жуда қисқа: файл танланг ёки матнни қўйинг." };
  const title = String(formData.get("title") ?? "").trim() || name || text.split(/\n/).find((l) => l.trim().length > 3)?.trim().slice(0, 80) || "Рецензия учун лойиҳа";
  const [row] = await query<{ id: number }>("insert into drafts(title, doc_type, content, source_docx) values ($1,$2,$3,$4) returning id", [title, type, text, docx]);
  await snapshot(row.id, text, "Юкланган матн");
  return { id: row.id };
}
