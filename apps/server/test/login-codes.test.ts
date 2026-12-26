/** Limits on emailed sign-in codes, including requests sent at the same moment. Uses Postgres when TEST_DATABASE_URL is set. */
import { afterEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { openDb, schema } from "../src/db/client.js";
import type { LogMailer } from "../src/lib/mailer.js";
import * as access from "../src/core/access.js";
import { makeCtx } from "./helpers.js";

const url = process.env.TEST_DATABASE_URL;
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as { code?: string }).code ?? String(e));
const tally = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

describe.each(url ? ["pglite", "postgres"] : ["pglite"])("sign-in code limits (%s)", (kind) => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });
  async function setup(over: Record<string, string> = {}) {
    const t = await makeCtx(over);
    closers.push(t.close);
    if (kind === "postgres") {
      const h = openDb({ databaseUrl: url });
      await h.migrate();
      t.ctx.db = h.db;
      closers.push(h.close);
    }
    const email = `p${randomBytes(5).toString("hex")}@acme.test`;
    const sent = () => (t.ctx.mailer as LogMailer).sent.filter((m) => m.to === email);
    const start = (ip?: string) => access.startEmailChallenge(t.ctx, { email, purpose: "login", ip });
    return { ...t, email, sent, start };
  }

  it("sends at most 5 codes to an address when 30 are requested at once", async () => {
    const t = await setup();
    const r = await Promise.all(Array.from({ length: 30 }, () => outcome(t.start())));
    expect(tally(r)).toEqual({ ok: 5, rate_limited: 25 });
    expect(t.sent()).toHaveLength(5);
  });

  it("holds the per-IP limit when requests for different addresses arrive at once", async () => {
    const t = await setup({ LIMIT_SIGNUPS_PER_IP_PER_HOUR: "3" });
    const ip = `test-${randomBytes(5).toString("hex")}`;
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => outcome(access.startEmailChallenge(t.ctx, { email: `${i}-${t.email}`, purpose: "login", ip }))));
    expect(tally(r)).toEqual({ ok: 3, rate_limited: 17 });
  });

  it("caps codes per address per day, then allows them again", async () => {
    const t = await setup({ LIMIT_LOGIN_CODES_PER_EMAIL_PER_DAY: "7" });
    for (let i = 0; i < 7; i++) {
      expect(await outcome(t.start())).toBe("ok");
      t.advance(16 * 60_000);
    }
    expect(await outcome(t.start())).toBe("rate_limited");
    t.advance(24 * 3600_000);
    expect(await outcome(t.start())).toBe("ok");
  });

  it("compares at most 5 guesses per code when 30 arrive at once, then refuses the right one", async () => {
    const t = await setup();
    const ch = await t.start();
    const code = t.sent()[0]!.subject.match(/(\d{6})/)![1]!;
    const guess = (c: string) => outcome(access.verifyEmailChallenge(t.ctx, { challengeId: ch.challengeId, code: c }));
    const r = await Promise.all(Array.from({ length: 30 }, () => guess(wrong(code))));
    expect(tally(r)).toEqual({ code_invalid: 5, too_many_attempts: 25 });
    expect(await guess(code)).toBe("too_many_attempts");
  });

  it("accepts the right code on the fifth try, once", async () => {
    const t = await setup();
    const ch = await t.start();
    const code = t.sent()[0]!.subject.match(/(\d{6})/)![1]!;
    const guess = (c: string) => outcome(access.verifyEmailChallenge(t.ctx, { challengeId: ch.challengeId, code: c }));
    for (let i = 0; i < 4; i++) expect(await guess(wrong(code))).toBe("code_invalid");
    expect(await guess(code)).toBe("ok");
    expect(await guess(code)).toBe("code_expired");
    const [row] = await t.ctx.db.select().from(schema.loginCodes).where(eq(schema.loginCodes.id, ch.challengeId));
    expect(row!.consumedAt).not.toBeNull();
  });

  it("won't create an account for a Guerrilla Mail address", async () => {
    const t = await setup();
    expect(await outcome(access.startEmailChallenge(t.ctx, { email: "someone@guerrillamailblock.com", purpose: "signup" }))).toBe("email_not_allowed");
  });
});
