import { Packer } from "docx";
import { query } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { buildDocx, type ExportComment } from "@/lib/docxExport";
import { annotateDocx } from "@/lib/docxAnnotate";
import { SEVERITY, stripClauseIds } from "@/lib/drafts";

type Row = {
  severity: string; quote: string | null; problem: string; suggestion: string | null; explanation: string | null; basis: string; norm_quote: string | null;
  section_label: string | null; short_name: string | null; heading_path: string | null; source_label: string | null; source_url: string | null;
};

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
  } catch {
    return new Response("Тизимга кирилмаган", { status: 401 });
  }
  const { id } = await ctx.params;
  const [d] = await query<{ title: string; content: string; source_docx: Uint8Array | null }>("select title, content, source_docx from drafts where id = $1", [Number(id)]);
  if (!d) return new Response("Топилмади", { status: 404 });

  const withComments = new URL(req.url).searchParams.get("comments") === "1";
  const comments: ExportComment[] = [];
  if (withComments) {
    const [rev] = await query<{ id: number }>("select id from reviews where draft_id=$1 order by id desc limit 1", [Number(id)]);
    const rows = rev
      ? await query<Row>(
          `select f.severity, f.quote, f.problem, f.suggestion, f.explanation, f.basis, f.norm_quote, f.section_label,
                  d.short_name, c.heading_path, f.source_label, f.source_url
           from findings f
           left join clauses c on c.id = f.norm_clause_id
           left join documents d on d.id = c.document_id
           where f.review_id = $1 and f.status = 'pending'
           order by array_position(array['critical','major','minor','advice'], f.severity), f.id`,
          [rev.id],
        )
      : [];
    for (const r of rows) {
      const sev = SEVERITY[r.severity as keyof typeof SEVERITY]?.label ?? r.severity;
      const lines = [`[${sev}]${r.section_label ? " " + r.section_label : ""}`, r.problem];
      if (r.explanation) lines.push(stripClauseIds(r.explanation) ?? "");
      if (r.suggestion) lines.push(`Таклиф: ${r.suggestion}`);
      const src = r.short_name ? `${r.short_name}${r.heading_path ? " › " + r.heading_path : ""}` : r.source_label;
      if (src) lines.push(`Асос: ${src}${r.norm_quote ? ` — «${r.norm_quote}»` : ""}`);
      if (r.basis === "opinion") lines.push("(Бу фикр, меъёр эмас.)");
      comments.push({ quote: r.quote, lines });
    }
  }

  const original = new URL(req.url).searchParams.get("original") === "1" && !!d.source_docx;
  let buf: Buffer;
  let stats: { anchored: number; floating: number };
  if (original) {
    // асл файл: жадваллар ва форматлаш тегилмайди, фақат изоҳлар қўшилади
    const r = await annotateDocx(Buffer.from(d.source_docx!), comments);
    buf = r.buf;
    stats = r.stats;
  } else {
    const r = buildDocx(d.title ?? "", d.content, comments);
    buf = Buffer.from(await Packer.toBuffer(r.doc));
    stats = r.stats;
  }
  const name = encodeURIComponent((d.title || "proekt").slice(0, 60) + (withComments ? " (изоҳлар билан)" : "")) + ".docx";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
      "X-Comments": `${stats.anchored}/${stats.floating}`,
    },
  });
}
