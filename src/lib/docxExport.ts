import { AlignmentType, Document, Footer, PageNumber, Paragraph, TextRun } from "docx";
import { parseStructure } from "./structure";

const FONT = "Times New Roman";
const SIZE = 28; // 14 pt — расмий ҳужжатлар учун одатий ўлчам
const cm = (n: number) => Math.round(n * 567);

/** Матнни расмий кўринишдаги Word-ҳужжатга айлантиради: сарлавҳа, боб ва иловалар ажратилади, саҳифалар рақамланади. */
export function buildDocx(title: string, content: string): Document {
  const st = parseStructure(content);
  const heads = new Map<number, "chapter" | "annex">();
  for (const s of st.sections) {
    if (s.kind === "chapter" || s.kind === "annex") heads.set(s.start, s.kind);
  }

  const paras: Paragraph[] = [];
  const t = title.trim();
  if (t) {
    paras.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        children: [new TextRun({ text: t.toUpperCase(), font: FONT, size: SIZE, bold: true })],
      }),
    );
  }

  let pos = 0;
  let firstAnnex = true;
  for (const raw of content.split("\n")) {
    const lead = pos + (raw.length - raw.trimStart().length);
    pos += raw.length + 1;
    const line = raw.trim();
    if (!line) continue;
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
          children: [new TextRun({ text: line, font: FONT, size: SIZE, bold: true })],
        }),
      );
      continue;
    }
    paras.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { after: 120, line: 360 },
        indent: { firstLine: 709 },
        children: [new TextRun({ text: line, font: FONT, size: SIZE })],
      }),
    );
  }

  return new Document({
    creator: "Буйруқ",
    title: t || "Лойиҳа",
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
}
