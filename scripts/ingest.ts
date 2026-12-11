/**
 * Загрузка регуляторики в базу: node scripts/ingest.ts (через `npm run ingest`).
 * .html/.doc — выгрузки lex.uz (каждый абзац — div с class и id-якорем).
 * .docx — методическое пособие/шаблон.
 */
import fs from "node:fs";
import path from "node:path";
import { parse, HTMLElement } from "node-html-parser";
import mammoth from "mammoth";
import { Pool } from "pg";

const DIR = path.join(process.cwd(), "data", "regulations");

type Meta = {
  slug: string;
  file: string;
  short_name: string;
  title: string;
  kind: "regulation" | "template";
  edition_note: string;
};

const DOCS: Meta[] = [
  {
    slug: "zrq-682-2021",
    file: "zrq-682-2021.html",
    short_name: "ЎРҚ-682",
    title: "«Норматив-ҳуқуқий ҳужжатлар тўғрисида»ги Қонун",
    kind: "regulation",
    edition_note: "ЎРҚ-682, 20.04.2021 (выгрузка lex.uz)",
  },
  {
    slug: "adliya-3686-2025",
    file: "adliya-3686-2025.html",
    short_name: "Адлия буйруғи № 3686",
    title: "Идоравий НҲҲни тайёрлаш, қабул қилиш, ҳуқуқий экспертиза ва давлат рўйхатидан ўтказиш қоидалари",
    kind: "regulation",
    edition_note: "Рег. № 3686, 09.10.2025",
  },
  {
    slug: "adliya-2352-2012",
    file: "adliya-2352-2012.html",
    short_name: "Адлия буйруғи № 2352",
    title: "Вазирлар Маҳкамасига киритиладиган НҲҲ лойиҳаларини тайёрлаш ва юридик-техник расмийлаштириш бўйича услубий кўрсатмалар",
    kind: "regulation",
    edition_note: "Рег. № 2352, 09.04.2012; в редакции 2026 (рег. № 3916, 04.08.2026)",
  },
  {
    slug: "vm-140-1999",
    file: "vm-140-1999.html",
    short_name: "ВМ қарори № 140",
    title: "Давлат ҳокимияти ва бошқарув органларида иш юритиш ва ижро назоратини ташкил этиш бўйича норматив ҳужжатлар",
    kind: "regulation",
    edition_note: "ВМ қарори № 140, 29.03.1999. Диққат: 1-илова матни берилмаган (* 1-илова берилмайди)",
  },
  {
    slug: "nhh-shablon",
    file: "nhh-shablon.docx",
    short_name: "НҲҲ қўлланма",
    title: "НҲҲ лойиҳаларини тузиш бўйича амалий қўлланма (ишчи-методик материал)",
    kind: "template",
    edition_note: "Методическое пособие, не обязательная универсальная схема",
  },
];

const HEADING_CLASSES = new Set(["TEXT_HEADER_DEFAULT", "CLAUSE_DEFAULT", "APPL_BANNER_LANDSCAPE_TITLE", "ACT_TITLE_APPL"]);

type Clause = {
  anchor_id: string | null;
  css_class: string | null;
  heading_path: string;
  number: string | null;
  text: string;
  is_note: boolean;
};

const NUM_RE = /^(\d+(?:-\d+)?-(?:модда|боб|банд|қисм|илова)|\d+(?:\.\d+)*[.)]|[а-яўқғҳa-z]\))/i;

function numberOf(text: string): string | null {
  const m = NUM_RE.exec(text.trim());
  return m ? m[1] : null;
}

function clean(s: string) {
  return s.replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

function parseLex(html: string): { clauses: Clause[]; lexDocId: string | null } {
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

async function parseDocx(file: string): Promise<Clause[]> {
  const { value } = await mammoth.extractRawText({ path: file });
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

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL ?? "postgres://ssv:ssv@localhost:5432/ssvprikazi",
  });
  await pool.query(fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"));

  for (const meta of DOCS) {
    const file = path.join(DIR, meta.file);
    if (!fs.existsSync(file)) {
      console.warn("нет файла:", meta.file);
      continue;
    }
    let clauses: Clause[];
    let lexDocId: string | null = null;
    if (meta.file.endsWith(".docx")) {
      clauses = await parseDocx(file);
    } else {
      const r = parseLex(fs.readFileSync(file, "utf8"));
      clauses = r.clauses;
      lexDocId = r.lexDocId;
    }

    const client = await pool.connect();
    try {
      await client.query("begin");
      const d = await client.query(
        `insert into documents(slug, short_name, title, kind, edition_note, lex_doc_id, source_file)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (slug) do update set short_name=excluded.short_name, title=excluded.title,
           kind=excluded.kind, edition_note=excluded.edition_note, lex_doc_id=excluded.lex_doc_id,
           source_file=excluded.source_file
         returning id`,
        [meta.slug, meta.short_name, meta.title, meta.kind, meta.edition_note, lexDocId, meta.file],
      );
      const id = d.rows[0].id as number;
      await client.query("delete from clauses where document_id = $1", [id]);
      let seq = 0;
      for (const c of clauses) {
        await client.query(
          `insert into clauses(document_id, seq, anchor_id, css_class, heading_path, number, text, is_note)
           values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [id, seq++, c.anchor_id, c.css_class, c.heading_path, c.number, c.text, c.is_note],
        );
      }
      await client.query("commit");
      console.log(`${meta.short_name}: ${clauses.length} абзацев, lex id ${lexDocId ?? "—"}`);
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
