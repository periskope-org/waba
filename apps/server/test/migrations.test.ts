import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { ID_PREFIXES } from "../src/lib/ids.js";
import { openDb, migrationTags } from "../src/db/client.js";
import { bootstrap } from "../src/bootstrap.js";
import { loadConfig } from "../src/config.js";
import { randomBytes } from "node:crypto";

describe("migrations", () => {
  it("are named NNNN_verb_object and match the journal", () => {
    const files = readdirSync(new URL("../drizzle", import.meta.url)).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, -4));
    expect(files).toEqual(migrationTags());
    for (const f of files) expect(f).toMatch(/^\d{4}_[a-z]+(_[a-z0-9]+)*$/);
  });

  it("apply to an empty database, report nothing pending, and re-run as a no-op", async () => {
    const h = openDb({});
    expect((await h.pending()).length).toBe(migrationTags().length);
    await h.migrate();
    expect(await h.pending()).toEqual([]);
    await h.migrate();
    await h.close();
  });

  it("report a database that can't be reached as an error, not as every migration pending", async () => {
    const h = openDb({ databaseUrl: "postgres://u:p@127.0.0.1:1/none" });
    const err = await h.pending().then(() => null, (e: { cause?: { code?: string } }) => e);
    expect(err?.cause?.code).toBe("ECONNREFUSED");
    await h.close();
  });

  it("production servers refuse to start against a database that is behind", async () => {
    const cfg = loadConfig({ NODE_ENV: "test", ENCRYPTION_KEY: randomBytes(32).toString("base64"), MIGRATE_ON_BOOT: "false" } as NodeJS.ProcessEnv);
    await expect(bootstrap(cfg)).rejects.toThrow(/behind by \d+ migration/);
  });

  it("every id prefix in use is registered, and none is used twice", () => {
    const used = new Set(execSync("grep -rhoE 'newId\\(\"[a-z]+\"\\)' src", { encoding: "utf8" }).match(/"([a-z]+)"/g)!.map((x) => x.slice(1, -1)));
    for (const p of used) expect(Object.keys(ID_PREFIXES)).toContain(p);
    for (const p of Object.keys(ID_PREFIXES)) expect(used.has(p), `${p} registered but unused`).toBe(true);
  });
});
