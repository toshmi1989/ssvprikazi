import { query } from "./db";

/**
 * Поиск по регуляторике считается в приложении, а не в PostgreSQL: триграммы и регистронезависимый поиск
 * в базе зависят от локали (с локалью «C» кириллица не работала), а для ~2,5 тыс. абзацев памяти хватает с запасом.
 */
export type IndexedClause = {
  id: number;
  short_name: string;
  heading_path: string | null;
  number: string | null;
  text: string;
  anchor_id: string | null;
  lex_doc_id: string | null;
  edition_note: string | null;
  scope: string;
  lower: string;
  grams: Set<string>;
};

/** Триграммы как в pg_trgm: слова из букв и цифр, дополненные пробелами. */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w) continue;
    const p = `  ${w} `;
    for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  }
  return out;
}

export function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  for (const g of s) if (l.has(g)) inter++;
  return inter / (a.size + b.size - inter);
}

let cache: { at: number; rows: IndexedClause[] } | null = null;
const TTL_MS = 60_000;

export function invalidateClauseIndex() {
  cache = null;
}

export async function loadClauses(): Promise<IndexedClause[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  const rows = await query<Omit<IndexedClause, "lower" | "grams">>(
    `select c.id, d.short_name, c.heading_path, c.number, c.text, c.anchor_id, d.lex_doc_id, d.edition_note, d.scope
     from clauses c join documents d on d.id = c.document_id
     where d.is_active and not c.is_note and length(c.text) > 25
     order by c.id`,
  );
  const indexed = rows.map((r) => ({ ...r, lower: r.text.toLowerCase(), grams: trigrams(r.text) }));
  cache = { at: Date.now(), rows: indexed };
  return indexed;
}

/** Ближайшие абзацы к тексту. */
export async function nearest(probe: string, k: number, scope: "all" | "law" = "all"): Promise<IndexedClause[]> {
  const g = trigrams(probe);
  // обычные проверки не видят документов только для законопроектов; запрос scope="law" ищет именно среди них
  return (await loadClauses())
    .filter((c) => (scope === "law" ? c.scope === "law" : c.scope !== "law"))
    .map((c) => ({ c, s: similarity(g, c.grams) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.c);
}

/** Поиск подстроки без учёта регистра; результаты упорядочены по близости к запросу. */
export async function textSearch(q: string, limit: number): Promise<IndexedClause[]> {
  const needle = q.toLowerCase();
  const g = trigrams(q);
  return (await loadClauses())
    .filter((c) => c.lower.includes(needle))
    .map((c) => ({ c, s: similarity(g, c.grams) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.c);
}
