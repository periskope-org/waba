import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { schema } from "../src/db/client.js";
import { requestConsoleLink } from "../src/core/loginlinks.js";
import type { Actor } from "../src/context.js";
import type { LogMailer } from "../src/lib/mailer.js";
import * as access from "../src/core/access.js";
import * as team from "../src/core/team.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
let actor: Actor;
let userId: string;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  userId = (await t.ctx.db.select().from(schema.users).where(eq(schema.users.email, "owner@acme.test")))[0]!.id;
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

const tokenOf = (url: string) => url.split("/login/link/")[1]!;
const useLink = (token: string) =>
  fetch(`${base}/login/link`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });

describe("console sign-in links", () => {
  it("signs the OAuth-connected person straight in, once", async () => {
    const r = (await requestConsoleLink(t.ctx, { ...actor, via: "oauth", userId }, {})) as { url: string; signs_in_as: string };
    expect(r.signs_in_as).toBe("owner@acme.test");
    expect(r.url).toMatch(/^http:\/\/localhost:8080\/login\/link\/wsl_/);
    // The page that posts the token is the website's; this server only redirects there.
    const page = await fetch(`${base}/login/link/${tokenOf(r.url)}`, { redirect: "manual" });
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe(r.url);
    const ok = await useLink(tokenOf(r.url));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/app");
    expect(ok.headers.get("set-cookie")).toMatch(/wss_/);
    const again = await useLink(tokenOf(r.url));
    expect(again.status).toBe(303);
    expect(again.headers.get("location")).toMatch(/^\/login\?error=/);
  });

  it("expires after 10 minutes", async () => {
    const r = (await requestConsoleLink(t.ctx, { ...actor, userId }, {})) as { url: string };
    t.advance(11 * 60_000);
    expect((await useLink(tokenOf(r.url))).headers.get("location")).toMatch(/^\/login\?error=/);
  });

  it("emails members when the connection is an API key, and says the same for strangers", async () => {
    await expect(requestConsoleLink(t.ctx, actor, {})).rejects.toMatchObject({ code: "email_required" });
    const mailer = t.ctx.mailer as LogMailer;
    const before = mailer.sent.length;
    const a = await requestConsoleLink(t.ctx, actor, { email: "Owner@Acme.test" });
    expect(mailer.sent.length).toBe(before + 1);
    const link = mailer.sent.at(-1)!.text.match(/http\S+\/login\/link\/\S+/)![0];
    expect((await useLink(tokenOf(link))).status).toBe(303);
    const b = await requestConsoleLink(t.ctx, actor, { email: "stranger@else.test" });
    expect(mailer.sent.length).toBe(before + 1);
    expect(Object.keys(a)).toEqual(Object.keys(b));
  });
});

describe("limits on emails a workspace can send", () => {
  const tally = async (ps: Promise<unknown>[]) => (await Promise.allSettled(ps)).map((r) => (r.status === "fulfilled" ? "ok" : (r.reason as { code: string }).code)).sort();
  const owner = { email: "owner@acme.test", role: "owner" as const };
  it("emails at most 3 sign-in links to an address per 15 minutes, and answers the same for strangers", async () => {
    const mailer = t.ctx.mailer as LogMailer;
    const before = mailer.sent.length;
    for (const email of ["owner@acme.test", "stranger@else.test"]) {
      const r = await tally(Array.from({ length: 8 }, () => requestConsoleLink(t.ctx, actor, { email })));
      expect(r).toEqual([...Array(3).fill("ok"), ...Array(5).fill("rate_limited")]);
    }
    expect(mailer.sent.length).toBe(before + 3);
    t.advance(16 * 60_000);
    await requestConsoleLink(t.ctx, actor, { email: "owner@acme.test" });
    expect(mailer.sent.length).toBe(before + 4);
  });
  it("doesn't email an address again when it's removed and re-invited, until 10 minutes pass", async () => {
    const mailer = t.ctx.mailer as LogMailer;
    const m = await team.inviteMember(t.ctx, actor.workspaceId, owner, { email: "mia@acme.test", role: "member" });
    const before = mailer.sent.length;
    await team.removeMember(t.ctx, actor.workspaceId, owner, m.id);
    await expect(team.inviteMember(t.ctx, actor.workspaceId, owner, { email: "mia@acme.test", role: "member" })).rejects.toMatchObject({ code: "rate_limited" });
    expect(mailer.sent.length).toBe(before);
    t.advance(11 * 60_000);
    const again = await team.inviteMember(t.ctx, actor.workspaceId, owner, { email: "mia@acme.test", role: "member" });
    await expect(team.resendInvite(t.ctx, actor.workspaceId, owner, again.id)).rejects.toMatchObject({ code: "rate_limited" });
    t.advance(11 * 60_000);
    await team.resendInvite(t.ctx, actor.workspaceId, owner, again.id);
    expect(mailer.sent.length).toBe(before + 2);
  });
  it("caps invite emails per workspace per day", async () => {
    await t.ctx.db.insert(schema.auditLog).values(Array.from({ length: 50 }, (_, i) => ({ workspaceId: actor.workspaceId, actor: "x", action: "team.invited", target: `${i}@else.test`, createdAt: t.ctx.now() })));
    await expect(team.inviteMember(t.ctx, actor.workspaceId, owner, { email: "one-more@else.test", role: "member" })).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("sign-in overlay endpoints", () => {
  it("refuses the form bot without sending an email", async () => {
    const mailer = t.ctx.mailer as LogMailer;
    const before = mailer.sent.length;
    const ask = (ua: string) => fetch(`${base}/login/email.json`, { method: "POST", headers: { "content-type": "application/json", "user-agent": ua }, body: JSON.stringify({ email: "owner@acme.test" }) });
    expect((await ask('"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/158.0.0.0"')).status).toBe(403);
    expect(mailer.sent.length).toBe(before);
    expect((await ask("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/158.0.0.0")).status).toBe(200);
  });
  it("the old App Review address gets an emailed random code like everyone else", async () => {
    const before = (t.ctx.mailer as LogMailer).sent.length;
    await access.startEmailChallenge(t.ctx, { email: "meta-review@waba.cloud", purpose: "login" });
    expect((t.ctx.mailer as LogMailer).sent.length).toBe(before + 1);
  });
  it("answers a mistyped email with a 400 that says so", async () => {
    const r = await fetch(`${base}/login/email.json`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "first..last@acme.test" }) });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ code: "invalid_email", message: expect.stringContaining("two dots") });
  });
  it("signs in with an email code over JSON", async () => {
    const s = await (await fetch(`${base}/login/state.json`)).json();
    expect(s.signed_in).toBe(false);
    const r1 = await fetch(`${base}/login/email.json`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@acme.test" }) });
    const { challenge } = await r1.json();
    const code = (t.ctx.mailer as LogMailer).sent.at(-1)!.subject.match(/(\d{6})/)![1];
    const bad = await fetch(`${base}/login/code.json`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challenge, code: "000000" }) });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect((await bad.json()).error.message).toBeTruthy();
    const r2 = await fetch(`${base}/login/code.json`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challenge, code }) });
    expect(r2.status).toBe(200);
    const cookie = r2.headers.get("set-cookie")!.split(";")[0]!;
    expect((await (await fetch(`${base}/login/state.json`, { headers: { cookie } })).json()).signed_in).toBe(true);
  });

  it("refuses cross-site requests", async () => {
    const r = await fetch(`${base}/login/email.json`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ email: "owner@acme.test" }) });
    expect(r.status).toBe(403);
  });
});
