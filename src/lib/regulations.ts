import { parse, HTMLElement } from "node-html-parser";
import mammoth from "mammoth";
import { transaction } from "./db";

export type Clause = {
  anchor_id: string | null;
  css_class: string | null;
  heading_path: string;
  number: string | null;
  text: string;
  is_note: boolean;
};

const HEADING_CLASSES = new Set(["TEXT_HEADER_DEFAULT", "CLAUSE_DEFAULT", "APPL_BANNER_LANDSCAPE_TITLE", "ACT_TITLE_APPL"]);


const NUM_RE = /^(\d+(?:-\d+)?-(?:модда|боб|банд|қисм|илова)|\d+(?:\.\d+)*[.)]|[а-яўқғҳa-z]\))/i;

function numberOf(text: string): string | null {
  const m = NUM_RE.exec(text.trim());
  return m ? m[1] : null;
}

function clean(s: string) {
  return s.replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

export function parseLex(html: string): { clauses: Clause[]; lexDocId: string | null } {
  const root = parse(html);
  const cont = root.querySelector("#divCont") ?? root;

  // id документа на lex.uz: берём ссылки docs/<id>#<anchor>, где anchor есть среди собственных абзацев файла
  const own = new Set([...html.matchAll(/<div name="(\d+)" id="\1"/g)].map((m) => m[1]));
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/lex\.uz\/docs\/(\d+)#(\d+)/g)) {
    if (own.has(m[2])) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  const lexDocId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const clauses: Clause[] = [];
  let appendix = "";
  let header = "";
  let article = "";

  for (const el of cont.childNodes) {
    if (!(el instanceof HTMLElement)) continue;
    const cls = el.getAttribute("class") ?? "";
    const inner = el.querySelector("div[id]");
    const anchor = inner?.getAttribute("id") ?? null;
    const text = clean(el.text);
    if (!text) continue;

    if (cls === "APPL_BANNER_LANDSCAPE_TITLE" || cls === "ACT_TITLE_APPL") {
      appendix = text;
      header = "";
      article = "";
    } else if (cls === "TEXT_HEADER_DEFAULT") {
      header = text;
      article = "";
    } else if (cls === "CLAUSE_DEFAULT") {
      article = text;
    }

    const path = [appendix, header, HEADING_CLASSES.has(cls) && cls === "CLAUSE_DEFAULT" ? "" : article]
      .filter(Boolean)
      .map((s) => (s.length > 90 ? s.slice(0, 87) + "…" : s))
      .join(" › ");

    clauses.push({
      anchor_id: anchor,
      css_class: cls,
      heading_path: path,
      number: numberOf(text),
      text,
      is_note: cls === "CHANGES_ORIGINS",
    });
  }
  return { clauses, lexDocId };
}

export async function parseDocx(input: string | Buffer): Promise<Clause[]> {
  const { value } = await mammoth.extractRawText(typeof input === "string" ? { path: input } : { buffer: input });
  const clauses: Clause[] = [];
  let header = "";
  for (const raw of value.split(/\n+/)) {
    const text = clean(raw);
    if (!text) continue;
    const isHeader = /^\d+\.\s+\S/.test(text) && text.length < 120 && !/[;:]$/.test(text);
    if (isHeader) header = text;
    clauses.push({
      anchor_id: null,
      css_class: isHeader ? "HEADER" : "TEXT",
      heading_path: header,
      number: numberOf(text),
      text,
      is_note: false,
    });
  }
  return clauses;
}


export type DocMeta = {
  slug: string;
  short_name: string;
  title: string;
  kind: "regulation" | "template";
  edition_note: string;
  source_file: string;
};

type Runner = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]> };

/** Сохраняет документ и его абзацы внутри уже открытой транзакции. */
export async function saveDocumentIn(tx: Runner, meta: DocMeta, clauses: Clause[], lexDocId: string | null) {
  const [d] = await tx.query<{ id: number }>(
    `insert into documents(slug, short_name, title, kind, edition_note, lex_doc_id, source_file)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (slug) do update set short_name=excluded.short_name, title=excluded.title,
       kind=excluded.kind, edition_note=excluded.edition_note, lex_doc_id=excluded.lex_doc_id,
       source_file=excluded.source_file, is_active=true
     returning id`,
    [meta.slug, meta.short_name, meta.title, meta.kind, meta.edition_note, lexDocId, meta.source_file],
  );
  await tx.query("delete from clauses where document_id = $1", [d.id]);
  let seq = 0;
  for (const c of clauses) {
    await tx.query(
      `insert into clauses(document_id, seq, anchor_id, css_class, heading_path, number, text, is_note)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [d.id, seq++, c.anchor_id, c.css_class, c.heading_path, c.number, c.text, c.is_note],
    );
  }
  return { id: d.id, count: clauses.length };
}

/** Сохраняет документ (перезаписывает документ с тем же slug) в отдельной транзакции. */
export function saveDocument(meta: DocMeta, clauses: Clause[], lexDocId: string | null) {
  return transaction((tx) => saveDocumentIn(tx, meta, clauses, lexDocId));
}
