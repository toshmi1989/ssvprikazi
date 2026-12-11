import { AlignmentType, CommentRangeEnd, CommentRangeStart, CommentReference, Document, Footer, PageNumber, Paragraph, TextRun, type ParagraphChild } from "docx";
import { parseStructure } from "./structure";

const FONT = "Times New Roman";
const SIZE = 28; // 14 pt — расмий ҳужжатлар учун одатий ўлчам
const cm = (n: number) => Math.round(n * 567);

/** Word изоҳи: матндаги цитатага (quote) боғланади; цитата топилмаса, ҳужжат сарлавҳасига. */
export type ExportComment = { quote: string | null; lines: string[] };
export type CommentStats = { anchored: number; floating: number };

type Placed = { id: number; lines: string[]; start: number; end: number; floating: boolean };

/** Цитата матнда қаерда турганини топади: аввал аниқ, кейин бўш жойларни тенглаштириб. Бир абзацдан ташқарига чиқмайди. */
function place(content: string, items: ExportComment[]): Placed[] {
  return items.map((it, id) => {
    const q = (it.quote ?? "").trim();
    if (q) {
      let i = content.indexOf(q);
      let len = q.length;
      if (i < 0) {
        const head = q.slice(0, 60);
        i = head.length >= 12 ? content.indexOf(head) : -1;
        len = head.length;
      }
      if (i >= 0) {
        const nl = content.indexOf("\n", i);
        const lineEnd = nl < 0 ? content.length : nl;
        return { id, lines: it.lines, start: i, end: Math.min(i + len, lineEnd), floating: false };
      }
    }
    return { id, lines: it.lines, start: -1, end: -1, floating: true };
  });
}

function runs(text: string, base: { bold?: boolean; size: number }, marks: { id: number; s: number; e: number }[]): ParagraphChild[] {
  const mk = (t: string) => new TextRun({ text: t, font: FONT, size: base.size, bold: base.bold });
  if (marks.length === 0) return [mk(text)];
  const pts = new Set<number>([0, text.length]);
  for (const m of marks) { pts.add(m.s); pts.add(m.e); }
  const sorted = [...pts].sort((a, b) => a - b);
  const out: ParagraphChild[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const p = sorted[k];
    for (const m of marks) if (m.e === p && m.s < p) { out.push(new CommentRangeEnd(m.id)); out.push(new TextRun({ children: [new CommentReference(m.id)], font: FONT, size: base.size })); }
    for (const m of marks) if (m.s === p) out.push(new CommentRangeStart(m.id));
    const next = sorted[k + 1];
    if (next !== undefined && next > p) out.push(mk(text.slice(p, next)));
  }
  return out;
}

/** Матнни расмий кўринишдаги Word-ҳужжатга айлантиради: сарлавҳа, боб ва иловалар ажратилади, саҳифалар рақамланади. Изоҳлар берилса, ҳақиқий Word изоҳлари бўлиб тушади. */
export function buildDocx(title: string, content: string, comments: ExportComment[] = [], author = "Маслаҳатчи"): { doc: Document; stats: CommentStats } {
  const st = parseStructure(content);
  const heads = new Map<number, "chapter" | "annex">();
  for (const s of st.sections) {
    if (s.kind === "chapter" || s.kind === "annex") heads.set(s.start, s.kind);
  }
  const placed = place(content, comments);
  const floating = placed.filter((p) => p.floating);

  const paras: Paragraph[] = [];
  const t = title.trim();
  if (t) {
    paras.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        children: runs(t.toUpperCase(), { bold: true, size: SIZE }, floating.map((f) => ({ id: f.id, s: 0, e: t.length }))),
      }),
    );
  }

  let pos = 0;
  let firstAnnex = true;
  let floatDone = !!t || floating.length === 0;
  for (const raw of content.split("\n")) {
    const lead = pos + (raw.length - raw.trimStart().length);
    pos += raw.length + 1;
    const line = raw.trim();
    if (!line) continue;
    const marks = placed
      .filter((p) => !p.floating && p.start >= lead && p.start < lead + line.length)
      .map((p) => ({ id: p.id, s: p.start - lead, e: Math.min(line.length, p.end - lead) }));
    if (!floatDone) {
      for (const f of floating) marks.push({ id: f.id, s: 0, e: line.length });
      floatDone = true;
    }
    const kind = heads.get(lead);
    if (kind) {
      const pageBreak = kind === "annex" && !(firstAnnex && paras.length === 0);
      if (kind === "annex") firstAnnex = false;
      paras.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          pageBreakBefore: pageBreak,
          keepNext: true,
          spacing: { before: 240, after: 160 },
          children: runs(line, { bold: true, size: SIZE }, marks),
        }),
      );
      continue;
    }
    paras.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { after: 120, line: 360 },
        indent: { firstLine: 709 },
        children: runs(line, { size: SIZE }, marks),
      }),
    );
  }

  const doc = new Document({
    creator: "Буйруқ",
    title: t || "Лойиҳа",
    comments: {
      children: placed.map((p) => ({
        id: p.id,
        author,
        initials: "МС",
        date: new Date(),
        children: p.lines.map((l) => new Paragraph({ children: [new TextRun({ text: l, size: 20 })] })),
      })),
    },
    sections: [
      {
        properties: { page: { size: { width: cm(21), height: cm(29.7) }, margin: { top: cm(2), bottom: cm(2), left: cm(3), right: cm(1.5) } } },
        footers: {
          default: new Footer({
            children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 22 })] })],
          }),
        },
        children: paras,
      },
    ],
  });
  return { doc, stats: { anchored: placed.length - floating.length, floating: floating.length } };
}
