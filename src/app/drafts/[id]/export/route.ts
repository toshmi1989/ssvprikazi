import { Packer } from "docx";
import { buildDocx } from "@/lib/docxExport";
import { query } from "@/lib/db";
import { requireAuth } from "@/lib/auth";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
  } catch {
    return new Response("Тизимга кирилмаган", { status: 401 });
  }
  const { id } = await ctx.params;
  const [d] = await query<{ title: string; content: string }>("select title, content from drafts where id = $1", [Number(id)]);
  if (!d) return new Response("Топилмади", { status: 404 });

  const buf = await Packer.toBuffer(buildDocx(d.title ?? "", d.content));
  const name = encodeURIComponent((d.title || "proekt").slice(0, 60)) + ".docx";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
    },
  });
}
