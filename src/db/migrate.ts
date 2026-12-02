/**
 * Applies pending migrations, then exits. Production runs this as the waba-migrate Cloud Run job before
 * each deploy (see .github/workflows/deploy.yml); servers there don't migrate on boot.
 * Only DATABASE_URL (or PGLITE_DIR) is needed.
 */
import { openDb } from "./client.js";

import { sql } from "drizzle-orm";

const h = openDb({ databaseUrl: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR });
try {
  const before = await h.pending();
  // The pre-launch history was squashed into 0000_baseline. A database built from the old migrations
  // (it has an `accounts` table) can't be upgraded in place: start from an empty database.
  const res = await h.db.execute<{ old: string | null }>(sql`select to_regclass('public.accounts')::text as old`);
  const old = ((res as { rows?: { old: string | null }[] }).rows ?? (res as unknown as { old: string | null }[]))[0]?.old;
  if (old && before.includes("0000_baseline")) {
    throw new Error("This database was built from the pre-launch migrations (it has an `accounts` table). The schema was reset in 0000_baseline; point DATABASE_URL at an empty database.");
  }
  await h.migrate();
  console.log(before.length ? `applied ${before.length} migration(s): ${before.join(", ")}` : "database already up to date");
} finally {
  await h.close();
}
