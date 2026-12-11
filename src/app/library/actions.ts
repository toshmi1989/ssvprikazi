"use server";

import { requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { invalidateClauseIndex } from "@/lib/clauseIndex";
import { parseDocx, parseLex, saveDocument } from "@/lib/regulations";

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9а-яёўқғҳ]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "doc";

export async function uploadRegulation(formData: FormData): Promise<void> {
  await requireAuth();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return;
  const name = String(formData.get("short_name") ?? "").trim() || file.name.replace(/\.[^.]+$/, "");
  const title = String(formData.get("title") ?? "").trim() || name;
  const edition = String(formData.get("edition_note") ?? "").trim();
  const buf = Buffer.from(await file.arrayBuffer());
  const isDocx = file.name.toLowerCase().endsWith(".docx");

  const parsed = isDocx ? { clauses: await parseDocx(buf), lexDocId: null } : parseLex(buf.toString("utf8"));
  if (parsed.clauses.length === 0) return;
  await saveDocument(
    {
      slug: slugify(name),
      short_name: name,
      title,
      kind: isDocx ? "template" : "regulation",
      edition_note: edition,
      source_file: file.name,
    },
    parsed.clauses,
    parsed.lexDocId,
  );
  invalidateClauseIndex();
  revalidatePath("/library");
  revalidatePath("/");
}

export async function toggleDocument(id: number, active: boolean) {
  await requireAuth();
  await query("update documents set is_active = $2 where id = $1", [id, active]);
  invalidateClauseIndex();
  revalidatePath("/library");
}
