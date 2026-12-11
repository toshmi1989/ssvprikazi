import JSZip from "jszip";
import type { ExportComment, CommentStats } from "./docxExport";

/**
 * Изоҳларни АСЛ Word-файлга қўшади: файлнинг қолган қисми (жадваллар, форматлаш, расмлар, колонтитуллар) тегилмайди.
 * Ҳужжат қайта тикланмайди: фақат изоҳ белгилари қўйилади ва comments.xml қўшилади.
 */

const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const P_RE = /<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>/g;
const R_RE = /<w:r(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:r>/g;

type Para = { index: number; length: number; xml: string; text: string };

/** Абзацдаги «оддий» югуришлар (rPr + w:t) матнини ўқийди; бошқалари (табуляция, расм, майдон) матнга кирмайди. */
function readRun(runXml: string): { text: string | null; rPr: string; open: string } {
  const open = runXml.match(/^<w:r(?:\s[^>]*[^/>])?>/)![0];
  const inner = runXml.slice(open.length, runXml.length - "</w:r>".length);
  const rPr = inner.match(/^\s*<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const rest = inner.slice(rPr.length);
  const ts = [...rest.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
  const stripped = rest.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, "");
  if (ts.length > 0 && stripped.trim() === "") return { text: ts.map((m) => unesc(m[1])).join(""), rPr, open };
  return { text: null, rPr, open };
}

const norm = (s: string) => {
  const map: number[] = [];
  let out = "";
  let lastSpace = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const sp = /\s/.test(ch) || ch === " ";
    if (sp) {
      if (lastSpace) continue;
      out += " ";
      lastSpace = true;
    } else {
      out += ch;
      lastSpace = false;
    }
    map.push(i);
  }
  return { out, map };
};

function findQuote(paras: Para[], quote: string): { p: number; s: number; e: number } | null {
  const q = quote.trim();
  if (!q) return null;
  const tryFind = (needle: string) => {
    for (let i = 0; i < paras.length; i++) {
      const at = paras[i].text.indexOf(needle);
      if (at >= 0) return { p: i, s: at, e: at + needle.length };
    }
    const nn = norm(needle).out.trim();
    if (nn.length < 6) return null;
    for (let i = 0; i < paras.length; i++) {
      const n = norm(paras[i].text);
      const at = n.out.indexOf(nn);
      if (at >= 0) return { p: i, s: n.map[at], e: n.map[at + nn.length - 1] + 1 };
    }
    return null;
  };
  const first = q.split("\n")[0].trim(); // цитата абзацдан ошса, биринчи қисмига боғланади
  return tryFind(first) ?? (first.length > 60 ? tryFind(first.slice(0, 60)) : null);
}

type Mark = { id: number; s: number; e: number };

function rewriteParagraph(p: Para, marks: Mark[]): string | null {
  const runs = [...p.xml.matchAll(R_RE)];
  if (runs.length === 0) return null;
  let prevEnd = 0;
  const pieces: { kind: "raw" | "run"; xml: string; text: string | null; rPr: string; open: string }[] = [];
  for (const m of runs) {
    const idx = m.index ?? 0;
    if (idx > prevEnd) pieces.push({ kind: "raw", xml: p.xml.slice(prevEnd, idx), text: null, rPr: "", open: "" });
    const r = readRun(m[0]);
    pieces.push({ kind: "run", xml: m[0], ...r });
    prevEnd = idx + m[0].length;
  }
  const tail = p.xml.slice(prevEnd);

  const points = new Set<number>();
  for (const m of marks) { points.add(m.s); points.add(m.e); }

  const startTok = (m: Mark) => `<w:commentRangeStart w:id="${m.id}"/>`;
  const endTok = (m: Mark) => `<w:commentRangeEnd w:id="${m.id}"/><w:r><w:commentReference w:id="${m.id}"/></w:r>`;
  const emitted = new Set<string>();
  const eventsAt = (o: number) => {
    let s = "";
    for (const m of marks) if (m.e === o && !emitted.has("e" + m.id)) { emitted.add("e" + m.id); s += endTok(m); }
    for (const m of marks) if (m.s === o && !emitted.has("s" + m.id)) { emitted.add("s" + m.id); s += startTok(m); }
    return s;
  };

  let out = "";
  let pos = 0;
  for (const pc of pieces) {
    if (pc.kind === "raw") { out += pc.xml; continue; }
    if (pc.text === null) { out += eventsAt(pos) + pc.xml; continue; }
    const t = pc.text;
    const cuts = [...points].filter((o) => o > pos && o < pos + t.length).sort((a, b) => a - b);
    const bounds = [pos, ...cuts, pos + t.length];
    for (let k = 0; k < bounds.length - 1; k++) {
      const part = t.slice(bounds[k] - pos, bounds[k + 1] - pos);
      if (part === "") continue;
      out += eventsAt(bounds[k]);
      out += `${pc.open}${pc.rPr}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>`;
    }
    pos += t.length;
  }
  out += eventsAt(pos);
  // қолган (топилмаган) белгилар охирида ёпилади
  for (const m of marks) {
    if (!emitted.has("s" + m.id)) { emitted.add("s" + m.id); out += startTok(m); }
    if (!emitted.has("e" + m.id)) { emitted.add("e" + m.id); out += endTok(m); }
  }
  // «tail» — охирги югуришдан кейинги қисм (масалан, </w:p> олдидан); у p.xml нинг охирида: ёпувчи тегни сақлаймиз
  return out + tail;
}

const CT_COMMENTS = "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml";
const REL_COMMENTS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments";

export async function annotateDocx(buf: Buffer, comments: ExportComment[], author = "Маслаҳатчи"): Promise<{ buf: Buffer; stats: CommentStats }> {
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw new Error("Бу Word файли эмас (word/document.xml йўқ).");
  const doc = await docFile.async("string");

  // Мавжуд изоҳлар (агар бор бўлса): id такрорланмаслиги керак
  const existing = (await zip.file("word/comments.xml")?.async("string")) ?? null;
  const baseId = existing ? Math.max(-1, ...[...existing.matchAll(/<w:comment\s[^>]*w:id="(\d+)"/g)].map((m) => Number(m[1]))) + 1 : 0;

  // Абзацлар
  const paras: Para[] = [];
  for (const m of doc.matchAll(P_RE)) {
    if (m[0].includes("<w:txbxContent")) continue; // матн қутилари: тегмаймиз
    const text = [...m[0].matchAll(R_RE)].map((r) => readRun(r[0]).text ?? "").join("");
    paras.push({ index: m.index ?? 0, length: m[0].length, xml: m[0], text });
  }
  const firstNonEmpty = paras.findIndex((p) => p.text.trim().length > 0);

  const perPara = new Map<number, Mark[]>();
  let anchored = 0;
  let floating = 0;
  comments.forEach((c, i) => {
    const id = baseId + i;
    const hit = c.quote ? findQuote(paras, c.quote) : null;
    if (hit) {
      anchored++;
      (perPara.get(hit.p) ?? perPara.set(hit.p, []).get(hit.p)!).push({ id, s: hit.s, e: hit.e });
    } else if (firstNonEmpty >= 0) {
      floating++;
      const p = paras[firstNonEmpty];
      (perPara.get(firstNonEmpty) ?? perPara.set(firstNonEmpty, []).get(firstNonEmpty)!).push({ id, s: 0, e: p.text.length });
    } else floating++;
  });

  // Охиридан бошига қараб ёзамиз (индекслар сурилмасин)
  let out = doc;
  for (const [pi, marks] of [...perPara.entries()].sort((a, b) => b[0] - a[0])) {
    const p = paras[pi];
    const rewritten = rewriteParagraph(p, marks);
    if (rewritten === null) { floating += marks.length; anchored -= marks.length; continue; }
    out = out.slice(0, p.index) + rewritten + out.slice(p.index + p.length);
  }

  const date = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const commentXml = comments
    .map((c, i) => {
      const ps = c.lines.map((l) => `<w:p><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join("");
      return `<w:comment w:id="${baseId + i}" w:author="${esc(author)}" w:date="${date}" w:initials="МС">${ps}</w:comment>`;
    })
    .join("");
  if (existing) {
    zip.file("word/comments.xml", existing.replace(/<\/w:comments>\s*$/, commentXml + "</w:comments>"));
  } else {
    zip.file("word/comments.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${commentXml}</w:comments>`);
    const ct = await zip.file("[Content_Types].xml")!.async("string");
    zip.file("[Content_Types].xml", ct.replace("</Types>", `<Override PartName="/word/comments.xml" ContentType="${CT_COMMENTS}"/></Types>`));
    const relsPath = "word/_rels/document.xml.rels";
    const rels = await zip.file(relsPath)!.async("string");
    let n = 1;
    while (rels.includes(`Id="rId${n}"`)) n++;
    zip.file(relsPath, rels.replace("</Relationships>", `<Relationship Id="rId${n}" Type="${REL_COMMENTS}" Target="comments.xml"/></Relationships>`));
  }
  zip.file("word/document.xml", out);
  const result = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buf: result, stats: { anchored, floating } };
}
