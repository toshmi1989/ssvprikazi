import { Document, Packer, Paragraph, TextRun, AlignmentType } from "docx";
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

  const FONT = "Times New Roman";
  const paras = d.content.split("\n").map((line) => {
    const t = line.trimEnd();
    const isCaps = t.length > 0 && t.length < 60 && t === t.toUpperCase() && /\p{L}/u.test(t);
    return new Paragraph({
      alignment: isCaps ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
      spacing: { after: 120, line: 360 },
      indent: isCaps || !t ? undefined : { firstLine: 709 },
      children: [new TextRun({ text: t, font: FONT, size: 28, bold: isCaps })],
    });
  });
  const buf = await Packer.toBuffer(new Document({ sections: [{ children: paras }] }));
  const name = encodeURIComponent((d.title || "proekt").slice(0, 60)) + ".docx";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
    },
  });
}
