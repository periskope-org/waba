import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { schema } from "../src/db/client.js";
import { logRequest, maskBody } from "../src/core/requestlog.js";
import { runRetention } from "../src/core/retention.js";
import { membershipsFor } from "../src/core/team.js";
import * as bc from "../src/core/broadcasts.js";
import { eq } from "drizzle-orm";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
beforeAll(async () => {
  t = await makeCtx();
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

const form = (o: Record<string, string | string[]>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
  return p.toString();
};

/** Signs in through the email-code pages; returns a cookie header and a helper for CSRF-protected posts. */
async function signIn(email: string) {
  const r1 = await fetch(base + "/login/email", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ email, next: "/app" }) });
  expect(r1.status).toBe(200);
  const page = await r1.text();
  const challenge = page.match(/name="challenge" value="([^"]+)"/)![1]!;
  const code = t.mailer.sent.at(-1)!.subject.match(/(\d{6})/)![1]!;
  const r2 = await fetch(base + "/login/code", {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({ challenge, email, code, next: "/app/team" }),
  });
  expect(r2.status).toBe(303);
  expect(r2.headers.get("location")).toBe("/app/team");
  const cookie = r2.headers.get("set-cookie")!.split(";")[0]!;
  expect(r2.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  const get = (path: string) => fetch(base + path, { headers: { cookie }, redirect: "manual" });
  const csrf = async () => (await (await get("/app/account")).text()).match(/name="_csrf" value="([^"]+)"/)![1]!;
  const post = async (path: string, body: Record<string, string | string[]> = {}) =>
    fetch(base + path, { method: "POST", redirect: "manual", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: form({ _csrf: await csrf(), ...body }) });
  return { cookie, get, post };
}

describe("console", () => {
  it("redirects signed-out visitors to /login and shows the sign-in page", async () => {
    const r = await fetch(base + "/app/logs", { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/login?next=%2Fapp%2Flogs");
    const login = await (await fetch(base + "/login")).text();
    expect(login).toContain("Email me a code");
    expect(login).not.toContain("Continue with Google"); // no Google client configured in tests
  });

  it("signs in with an email code, creates the account and renders every screen", async () => {
    const owner = await signIn("founder@shop.test");
    const [m] = await membershipsFor(t.ctx, "founder@shop.test");
    expect(m!.m.role).toBe("owner");
    await seedNumber(t.ctx, m!.a.id, { pnId: "900", wabaId: "901" });
    for (const path of ["/app", "/app/numbers/900", "/app/logs", "/app/logs/webhooks", "/app/logs/activity", "/app/logs/requests", "/app/broadcasts", "/app/do-not-contact", "/app/webhooks", "/app/api", "/app/team", "/app/account"]) {
      const r = await owner.get(path);
      expect(r.status, path).toBe(200);
      const body = await r.text();
      expect(body, path).toContain("founder@shop.test");
    }
    const home = await (await owner.get("/app")).text();
    expect(home).toContain("Ask your agent");
    expect(home).toContain("Finish setup");
    expect(home).toContain("Continue setting up WhatsApp");
  });

  it("manages the do-not-contact list from the console; members can only look", async () => {
    const owner = await signIn("dnc@shop.test");
    const added = await (await owner.post("/app/do-not-contact", { numbers: "+1 415 555 0123\n+44 7700 900123\n12", scope: "all", reason: "imported", source: "old CRM" })).text();
    expect(added).toContain("2 added");
    expect(added).toContain("1 not valid");
    expect(added).toContain("+14155550123");
    const removed = await (await owner.post("/app/do-not-contact/remove", { wa_id: "+1 415 555 0123", reason: "re-subscribed" })).text();
    expect(removed).toContain("Removed +14155550123");
    expect((await (await owner.get("/app/do-not-contact?q=447700900123")).text())).toContain("+447700900123");

    await owner.post("/app/team", { email: "viewer@shop.test", role: "member" });
    const viewer = await signIn("viewer@shop.test");
    const page = await (await viewer.get("/app/do-not-contact")).text();
    expect(page).not.toContain("Add to list");
    expect(await (await viewer.post("/app/do-not-contact", { numbers: "+14155550000", scope: "all", reason: "manual", source: "nope" })).text()).toContain("Only owners and admins");
  });

  it("rejects posts without the CSRF token", async () => {
    const owner = await signIn("csrf@shop.test");
    const r = await fetch(base + "/app/api/keys", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/x-www-form-urlencoded" },
      body: form({ name: "x", scopes: "whatsapp.read" }),
    });
    expect(r.status).toBe(403);
  });

  it("creates an API key once, invites a member who can see but not change things", async () => {
    const owner = await signIn("boss@team.test");
    const created = await (await owner.post("/app/api/keys", { name: "Server", scopes: ["whatsapp.read", "messages.send"] })).text();
    expect(created).toMatch(/wk_live_[a-z0-9]+/);
    expect(await (await owner.get("/app/api")).text()).not.toMatch(/wk_live_[a-z0-9]{20,}/);

    const inv = await (await owner.post("/app/team", { email: "dev@team.test", role: "member" })).text();
    expect(inv).toContain("Invite sent to dev@team.test");
    expect(t.mailer.sent.at(-1)!.to).toBe("dev@team.test");

    const dev = await signIn("dev@team.test");
    const [acct] = await membershipsFor(t.ctx, "boss@team.test");
    const mine = await membershipsFor(t.ctx, "dev@team.test");
    expect(mine.map((x) => x.a.id)).toEqual([acct!.a.id]); // joined the team, no new account
    expect(mine[0]!.m.joinedAt).not.toBeNull();
    const team = await (await dev.get("/app/team")).text();
    expect(team).toContain("boss@team.test");
    expect(team).not.toContain("Send invite");
    const denied = await (await dev.post("/app/api/keys", { name: "Nope", scopes: "whatsapp.read" })).text();
    expect(denied).toContain("Only owners and admins");

    // Removing them ends their session.
    const devRow = (await t.ctx.db.select({ id: schema.workspaceMembers.id }).from(schema.workspaceMembers).innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId)).where(eq(schema.users.email, "dev@team.test")))[0]!;
    await owner.post(`/app/team/${devRow.id}/remove`);
    expect((await dev.get("/app")).status).toBe(302);
  });

  it("logs API requests with message text masked unless revealed, and purges bodies after 7 days", async () => {
    const actor = await makeWorkspace(t.ctx, "logs@shop.test");
    await logRequest(t.ctx, actor, { operation: "message_send", ok: true, durationMs: 12, request: { to: "15550001", text: "secret plan" }, response: { id: "msg_1" } });
    const row = (await t.ctx.db.select().from(schema.apiRequests).where(eq(schema.apiRequests.workspaceId, actor.workspaceId)))[0]!;
    expect(maskBody(row.request)).toEqual({ to: "15550001", text: "•••• (11 chars)" });

    const u = await signIn("logs@shop.test");
    const masked = await (await u.get(`/app/logs/requests/${row.id}`)).text();
    expect(masked).not.toContain("secret plan");
    const shown = await (await u.post(`/app/logs/requests/${row.id}/reveal`)).text();
    expect(shown).toContain("secret plan");
    const audit = await (await u.get("/app/logs/activity")).text();
    expect(audit).toContain("request.revealed");

    t.advance(8 * 86400_000);
    await runRetention(t.ctx);
    const after = (await t.ctx.db.select().from(schema.apiRequests).where(eq(schema.apiRequests.id, row.id)))[0]!;
    expect(after.request).toBeNull();
    t.advance(-8 * 86400_000);
  });

  it("shows broadcasts and lets admins pause them", async () => {
    const owner = await signIn("bcast@shop.test");
    const [m] = await membershipsFor(t.ctx, "bcast@shop.test");
    await seedNumber(t.ctx, m!.a.id, { pnId: "950", wabaId: "951" });
    t.meta.on("GET", /^\/951\/message_templates$/, () => ({ data: [{ id: "tpl1", name: "order_update", language: "en_US", category: "UTILITY", status: "APPROVED", components: [] }] }));
    const actor = { workspaceId: m!.a.id, via: "api_key" as const, credentialId: "k", scopes: ["messages.send", "whatsapp.read"] };
    const b = await bc.createBroadcast(t.ctx, actor, { name: "Restock alert", template_name: "order_update", language: "en_US", recipients: [{ wa_id: "+14155550123" }, { wa_id: "+14155550124" }] });
    await bc.startBroadcast(t.ctx, actor, b.id, { scheduled_at: new Date(t.ctx.now().getTime() + 3600_000).toISOString() });
    expect(await (await owner.get("/app/broadcasts")).text()).toContain("Restock alert");
    const detail = await (await owner.get(`/app/broadcasts/${b.id}`)).text();
    expect(detail).toContain("Scheduled");
    const paused = await (await owner.post(`/app/broadcasts/${b.id}/pause`)).text();
    expect(paused).toContain("Paused.");
    expect(paused).toContain("Resume");
  });

  it("signs out", async () => {
    const u = await signIn("bye@shop.test");
    const r = await u.post("/logout");
    expect(r.status).toBe(303);
    expect((await u.get("/app")).status).toBe(302);
  });
});
