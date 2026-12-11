/**
 * Загрузка регуляторики в базу: node scripts/ingest.ts (через `npm run ingest`).
 * .html/.doc — выгрузки lex.uz (каждый абзац — div с class и id-якорем).
 * .docx — методическое пособие/шаблон.
 */
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { parseLex, parseDocx, saveDocument } from "../src/lib/regulations";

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
    let clauses;
    let lexDocId: string | null = null;
    if (meta.file.endsWith(".docx")) {
      clauses = await parseDocx(file);
    } else {
      const r = parseLex(fs.readFileSync(file, "utf8"));
      clauses = r.clauses;
      lexDocId = r.lexDocId;
    }
    const { file: source_file, ...rest } = meta;
    const r = await saveDocument(pool, { ...rest, source_file }, clauses, lexDocId);
    console.log(`${meta.short_name}: ${r.count} абзацев, lex id ${lexDocId ?? "—"}`);
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
