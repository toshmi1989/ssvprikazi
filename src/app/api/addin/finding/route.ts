import { addinAuthorized, unauthorized } from "@/lib/addinAuth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Плагинда изоҳ қабул қилинди/рад этилди — веб-иловада ҳам шундай белгиланади. */
export async function POST(req: Request) {
  if (!(await addinAuthorized(req))) return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; status?: unknown; final_text?: unknown };
  const id = Number(b.id);
  const status = String(b.status ?? "");
  if (!Number.isInteger(id) || !["accepted", "rejected"].includes(status)) return Response.json({ error: "Нотўғри сўров" }, { status: 400 });
  await query("update findings set status=$2, final_text=$3, decided_at=now() where id=$1", [id, status, status === "accepted" ? String(b.final_text ?? "") || null : null]);
  return Response.json({ ok: true });
}
