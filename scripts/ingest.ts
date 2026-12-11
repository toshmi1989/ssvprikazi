/**
 * Повторная загрузка исходной регуляторики из seed/regulations (npm run ingest).
 * Остановите приложение перед запуском: база PGlite открывается одним процессом.
 */
import path from "node:path";
import { getDb, closeDb } from "../src/lib/db";
import { seedRegulations } from "../src/lib/seed";

async function main() {
  process.env.SEED_ON_EMPTY = "0";
  const db = await getDb();
  await seedRegulations(db, path.join(process.cwd(), "seed", "regulations"), console.log);
  await closeDb();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
