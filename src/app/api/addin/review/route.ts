import { addinAuthorized, unauthorized } from "@/lib/addinAuth";
import { addinReviewJob } from "@/lib/jobs";
import { ndjsonJob } from "@/lib/stream";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!(await addinAuthorized(req))) return unauthorized();
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return new Response("Нотўғри сўров", { status: 400 }); }
  const id = Number(b.draft_id);
  return ndjsonJob(req, (ctx) =>
    addinReviewJob(
      { text: String(b.text ?? ""), draft_id: Number.isInteger(id) && id > 0 ? id : null, doc_type: String(b.doc_type ?? ""), title: String(b.title ?? ""), force: b.force === true },
      ctx,
    ),
  );
}
