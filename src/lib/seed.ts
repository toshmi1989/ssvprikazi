import fs from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { parseDocx, parseLex, saveDocumentIn, type DocMeta } from "./regulations";

/** Исходная регуляторика: файлы лежат в seed/regulations. */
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


/** Загружает исходные документы напрямую в открытую базу (без обращения к общему пулу). */
export async function seedRegulations(db: PGlite, dir: string, log: (s: string) => void = () => {}) {
  for (const meta of DOCS) {
    const file = path.join(dir, meta.file);
    if (!fs.existsSync(file)) {
      log(`нет файла: ${meta.file}`);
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
    const doc: DocMeta = { ...rest, source_file };
    const r = await db.transaction((t) =>
      saveDocumentIn({ query: async <T>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows }, doc, clauses, lexDocId),
    );
    log(`${meta.short_name}: ${r.count} абзацев, lex id ${lexDocId ?? "—"}`);
  }
}
