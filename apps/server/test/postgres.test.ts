/**
 * Runs against a real Postgres when TEST_DATABASE_URL is set (CI provides one); skipped otherwise.
 * Checks migrations and that concurrent dispatchers never double-deliver (SKIP LOCKED + lease).
 */
import { describe, it, expect } from "vitest";
import pino from "pino";
import { randomBytes } from "node:crypto";
import { openDb, schema } from "../src/db/client.js";
import { sql } from "drizzle-orm";
import { Sealer } from "../src/lib/crypto.js";
import * as hooks from "../src/core/webhooks.js";
import { emitEvent } from "../src/core/events.js";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("real Postgres", () => {
  it("migrates and dispatches each delivery exactly once across concurrent workers", async () => {
    const h = openDb({ databaseUrl: url });
    await h.migrate();
    const sent: string[] = [];
    const ctx: any = {
      db: h.db,
      cfg: { NODE_ENV: "test", SERVICE_NAME: "x" },
      sealer: new Sealer(randomBytes(32).toString("base64")),
      log: pino({ level: "silent" }),
      now: () => new Date(),
      fetch: async (_u: string, init: RequestInit) => {
        sent.push((init.headers as Record<string, string>)["webhook-id"]!);
        await new Promise((r) => setTimeout(r, 5));
        return new Response("ok");
      },
    };
    const acct = `acct_${randomBytes(4).toString("hex")}`;
    await h.db.insert(schema.workspaces).values({ id: acct, name: "A" });
    await hooks.createEndpoint(ctx, acct, { url: "https://x.test/" });
    for (let i = 0; i < 40; i++) await emitEvent(ctx, { workspaceId: acct, type: "message.received", data: { i } });
    const counts = await Promise.all([1, 2, 3, 4].map(() => hooks.dispatchOnce(ctx, { limit: 15 })));
    let rest = 0;
    for (let n; (n = await hooks.dispatchOnce(ctx, { limit: 50 })); ) rest += n;
    expect(counts.reduce((a, b) => a + b, 0) + rest).toBe(40);
    expect(new Set(sent).size).toBe(40);
    expect(sent).toHaveLength(40);
    await h.close();
  });

  it("survives an idle connection being terminated by the server", async () => {
    const errors: Error[] = [];
    const h = openDb({ databaseUrl: url, onIdleError: (e) => errors.push(e) });
    const pid = ((await h.db.execute(sql`select pg_backend_pid() as pid`)) as unknown as { rows: { pid: number }[] }).rows[0]!.pid;
    const killer = openDb({ databaseUrl: url });
    await killer.db.execute(sql`select pg_terminate_backend(${pid})`);
    await new Promise((r) => setTimeout(r, 200));
    expect(errors.length).toBe(1);
    const again = (await h.db.execute(sql`select 1 as one`)) as unknown as { rows: { one: number }[] };
    expect(again.rows[0]!.one).toBe(1);
    await killer.close();
    await h.close();
  });
});
