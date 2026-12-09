import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import * as schema from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

export interface DbHandle {
  db: Db;
  migrate(): Promise<void>;
  /** Migrations in drizzle/ not yet applied to this database. */
  pending(): Promise<string[]>;
  close(): Promise<void>;
}

/** Migration tags in the journal, in order. */
export function migrationTags(): string[] {
  const j = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8")) as { entries: Array<{ tag: string }> };
  return j.entries.map((e) => e.tag);
}

async function pendingFor(db: Db): Promise<string[]> {
  const tags = migrationTags();
  try {
    const res = await db.execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    const rows = (res as { rows?: { n: number }[] }).rows ?? (res as unknown as { n: number }[]);
    return tags.slice(Number(rows[0]?.n ?? 0));
  } catch (e) {
    // Only a missing migrations table (or schema) means "never migrated". Anything else, such as the database
    // restarting, is a real error: report it rather than claiming every migration is pending.
    const code = (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;
    if (code === "42P01" || code === "3F000") return tags;
    throw e;
  }
}

/** Postgres when DATABASE_URL is set; otherwise embedded PGlite (in-memory, or on disk at PGLITE_DIR). */
export function openDb(opts: { databaseUrl?: string; pgliteDir?: string; onIdleError?: (err: Error) => void }): DbHandle {
  if (opts.databaseUrl) {
    const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 10 });
    // An idle pooled connection that drops (Cloud SQL maintenance, network blips) is emitted on the pool. Without a
    // listener Node treats it as unhandled and the process exits; the pool already discards the client, so log it.
    pool.on("error", (err) => (opts.onIdleError ?? ((e) => console.error("postgres idle client error", e)))(err));
    const db = drizzlePg(pool, { schema }) as unknown as Db;
    return {
      db,
      // Several instances boot at once on Cloud Run: an advisory lock makes one of them migrate.
      migrate: async () => {
        const c = await pool.connect();
        try {
          await c.query("SELECT pg_advisory_lock(727001)");
          await migratePg(db as never, { migrationsFolder });
        } finally {
          await c.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
          c.release();
        }
      },
      pending: () => pendingFor(db),
      close: () => pool.end(),
    };
  }
  const client = new PGlite(opts.pgliteDir);
  const db = drizzlePglite(client, { schema }) as unknown as Db;
  return {
    db,
    migrate: () => migratePglite(db as never, { migrationsFolder }),
    pending: () => pendingFor(db),
    close: () => client.close(),
  };
}
