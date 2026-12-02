// `bun run stats`: prints the PRD's bet, exactly two lines. It prints the same format whether or not
// any data exists yet (0/7 on a fresh clone, without creating the database). The morning rule lives in
// morningsOpened; the stale-review number stays n/a until Phase 3.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { morningsOpened, openDb } from "../src/server/db";

const path = join(process.env.DATA_DIR ?? "data", "app.db");
let mornings = 0;
if (existsSync(path)) {
  const db = openDb(path);
  mornings = morningsOpened(db);
  db.close();
}
console.log(`mornings_opened_last_7_days: ${mornings}/7`);
console.log("stale_reviews_over_24h: n/a");
