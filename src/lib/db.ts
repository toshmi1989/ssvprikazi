import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

/**
 * База — PGlite: настоящий PostgreSQL внутри процесса приложения, данные лежат в каталоге DATA_DIR (по умолчанию ./data).
 * Отдельного сервера БД не нужно. DATA_DIR=:memory: даёт временную базу (для тестов).
 * Один процесс — одна база: параллельно запускать второй процесс на том же каталоге нельзя.
 */
type G = { __db?: Promise<PGlite> };
const g = globalThis as unknown as G;

const dataDir = () => process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const rootDir = () => process.env.APP_ROOT ?? process.cwd();

async function open(): Promise<PGlite> {
  const dir = dataDir();
  let db: PGlite;
  if (dir === ":memory:") {
    db = new PGlite();
  } else {
    const pgdir = path.join(dir, "pg");
    fs.mkdirSync(pgdir, { recursive: true });
    db = new PGlite(pgdir);
  }
  await db.waitReady;
  await db.exec(fs.readFileSync(path.join(rootDir(), "db", "schema.sql"), "utf8"));
  // первый запуск: загрузить исходную регуляторику из seed/
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from documents");
  if (process.env.SEED_ON_EMPTY !== "0") {
    // пустая база — загружаем всё; иначе только новые документы из seed/ (обновление приложения добавляет регуляторику без ручной загрузки)
    const { seedRegulations } = await import("./seed");
    await seedRegulations(db, path.join(rootDir(), "seed", "regulations"), () => {}, { onlyMissing: rows[0].n > 0 });
  }
  return db;
}

export function getDb(): Promise<PGlite> {
  if (!g.__db) {
    g.__db = open().catch((e) => {
      console.error("не удалось открыть базу:", e);
      g.__db = undefined; // следующая попытка откроет заново
      throw e;
    });
  }
  return g.__db;
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await getDb();
  const res = await db.query<T>(sql, params);
  return res.rows;
}

export type Tx = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]> };

export async function transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
  const db = await getDb();
  return db.transaction(async (t) => fn({ query: async <T>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows }));
}

export async function closeDb() {
  if (g.__db) {
    const db = await g.__db;
    g.__db = undefined;
    await db.close();
  }
}
