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
  // The pre-launch history was squashed into 0000_baseline. A database built from older migrations
  // can't be upgraded in place: if the baseline is still pending, the database must be empty.
  if (before.includes("0000_baseline")) {
    const res = await h.db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p')`,
    );
    const n = ((res as { rows?: { n: number }[] }).rows ?? (res as unknown as { n: number }[]))[0]?.n ?? 0;
    if (n > 0) {
      throw new Error(`0000_baseline is pending but the database already has ${n} table(s), so it was built from the pre-launch migrations. The schema was reset in 0000_baseline; point DATABASE_URL at an empty database.`);
    }
  }
  await h.migrate();
  console.log(before.length ? `applied ${before.length} migration(s): ${before.join(", ")}` : "database already up to date");
} finally {
  await h.close();
}
