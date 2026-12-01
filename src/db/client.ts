import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

export interface DbHandle {
  db: Db;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/** Postgres when DATABASE_URL is set; otherwise embedded PGlite (in-memory, or on disk at PGLITE_DIR). */
export function openDb(opts: { databaseUrl?: string; pgliteDir?: string }): DbHandle {
  if (opts.databaseUrl) {
    const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 10 });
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
      close: () => pool.end(),
    };
  }
  const client = new PGlite(opts.pgliteDir);
  const db = drizzlePglite(client, { schema }) as unknown as Db;
  return {
    db,
    migrate: () => migratePglite(db as never, { migrationsFolder }),
    close: () => client.close(),
  };
}
