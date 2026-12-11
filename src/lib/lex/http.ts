import { query } from "../db";

/** База сайта; в тестах подменяется на локальный сервер. */
export const lexBase = () => process.env.LEX_BASE ?? "https://lex.uz";

const MIN_INTERVAL_MS = Number(process.env.LEX_MIN_INTERVAL_MS ?? 1200);
const TIMEOUT_MS = 45_000;
// Только ASCII: кириллица в User-Agent ломала клиента в старом проекте
const UA = "ssvprikazi-personal-tool/1.0 (+personal use; polite, 1 request per 1.2s)";

let chain: Promise<unknown> = Promise.resolve();
let last = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = last + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await fn();
    } finally {
      last = Date.now();
    }
  });
  chain = run.catch(() => undefined);
  return run;
}

export type LexResponse = { status: number; body: string; cached: boolean };

/**
 * GET с кешем в базе, паузой между запросами и повторами на 429/5xx/сетевые ошибки.
 * 4xx (в т.ч. 404) не повторяются и возвращаются как есть: 404 — это «документа нет».
 */
export async function lexGet(path: string, opts: { ttlHours?: number; fresh?: boolean } = {}): Promise<LexResponse> {
  const ttl = opts.ttlHours ?? 12;
  const noCache = !!process.env.LEX_NO_CACHE; // зонд работает без базы
  if (!opts.fresh && !noCache) {
    const [hit] = await query<{ status: number; body: string }>(
      "select status, body from lex_cache where path = $1 and fetched_at > now() - ($2 || ' hours')::interval",
      [path, String(ttl)],
    );
    if (hit) return { ...hit, cached: true };
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await throttled(() =>
        fetch(lexBase() + path, {
          headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "follow",
        }),
      );
      const body = await res.text();
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!noCache) await query(
        `insert into lex_cache(path, status, body) values ($1,$2,$3)
         on conflict (path) do update set status=excluded.status, body=excluded.body, fetched_at=now()`,
        [path, res.status, body],
      );
      return { status: res.status, body, cached: false };
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  throw new Error(`lex.uz недоступен: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}
