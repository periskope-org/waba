import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { schema } from "../src/db/client.js";
import { logRequest, maskBody } from "../src/core/requestlog.js";
import { runRetention } from "../src/core/retention.js";
import { defaultWorkspaceName, hasPersonalDefaultName, membershipsFor } from "../src/core/team.js";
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

const postJson = (path: string, body: unknown, cookie?: string) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

/** Signs in with an email code through the JSON routes the website uses; returns helpers for the console API. */
async function signIn(email: string) {
  const { challenge } = await (await postJson("/login/email.json", { email })).json();
  const code = t.mailer.sent.at(-1)!.subject.match(/(\d{6})/)![1]!;
  const r = await postJson("/login/code.json", { challenge, code });
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ next: "/app" });
  expect(r.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  const cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  const get = (path: string) => fetch(`${base}/api/console${path}`, { headers: { cookie } });
  const send = (method: string, path: string, body: unknown = {}) =>
    fetch(`${base}/api/console${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { cookie, get, send };
}

describe("console sign-in", () => {
  it("signs in with an email code and creates the workspace", async () => {
    const owner = await signIn("founder@shop.test");
    const [m] = await membershipsFor(t.ctx, "founder@shop.test");
    expect(m!.m.role).toBe("owner");
    const me = await (await owner.get("/me")).json();
    expect(me.user).toMatchObject({ email: "founder@shop.test", role: "owner" });
    expect((await (await fetch(base + "/login/state.json", { headers: { cookie: owner.cookie } })).json()).signed_in).toBe(true);
    expect(me.workspace).toMatchObject({ name: "shop.test", personal: false });
  });

  it("doesn't name a personal email's workspace after the provider", async () => {
    const u = await signIn("sam.rivera+waba@gmail.com");
    const me = await (await u.get("/me")).json();
    expect(me.workspace).toMatchObject({ name: "sam.rivera's workspace", personal: true });
    expect(defaultWorkspaceName("pat@Outlook.com")).toBe("pat's workspace");
    expect(defaultWorkspaceName("ana@acme.io")).toBe("acme.io");
    // Workspaces made before this change were named "gmail.com"; a rename makes it the workspace's own name.
    expect(hasPersonalDefaultName("gmail.com", "sam@gmail.com")).toBe(true);
    expect(hasPersonalDefaultName("Sam's Bakery", "sam@gmail.com")).toBe(false);
    expect(hasPersonalDefaultName("acme.io", "ana@acme.io")).toBe(false);
  });

  it("sends Google sign-in back to /login when Google isn't configured", async () => {
    const r = await fetch(base + "/login/google?next=/app", { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/login");
    expect((await (await fetch(base + "/login/state.json")).json()).google).toBe(false);
  });

  it("moves sign-in GETs on the MCP host to the website", async () => {
    const r = await fetch(base + "/login/google?next=/app", { redirect: "manual", headers: { "x-forwarded-host": "mcp.waba.test" } });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("http://localhost:8080/login/google?next=/app");
  });

  it("signs out with POST /logout", async () => {
    const u = await signIn("bye@shop.test");
    const evil = await fetch(base + "/logout", { method: "POST", redirect: "manual", headers: { cookie: u.cookie, origin: "https://evil.test" } });
    expect(evil.status).toBe(403);
    expect((await u.get("/me")).status).toBe(200);
    const r = await fetch(base + "/logout", { method: "POST", redirect: "manual", headers: { cookie: u.cookie } });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/login");
    expect(r.headers.get("set-cookie")).toMatch(/wc_session=;/);
    expect((await u.get("/me")).status).toBe(401);
  });
});

describe("console", () => {
  it("invites a member who joins the team on sign-in; removing them ends their session", async () => {
    const owner = await signIn("boss@team.test");
    expect((await owner.send("POST", "/team/invite", { email: "dev@team.test", role: "member" })).status).toBe(201);
    expect(t.mailer.sent.at(-1)!.to).toBe("dev@team.test");

    const dev = await signIn("dev@team.test");
    const [acct] = await membershipsFor(t.ctx, "boss@team.test");
    const mine = await membershipsFor(t.ctx, "dev@team.test");
    expect(mine.map((x) => x.a.id)).toEqual([acct!.a.id]); // joined the team, no new workspace
    expect(mine[0]!.m.joinedAt).not.toBeNull();
    expect((await dev.send("POST", "/api-keys", { name: "Nope" })).status).toBe(403);

    const people = (await (await owner.get("/team")).json()).members as { id: string; email: string }[];
    const devId = people.find((p) => p.email === "dev@team.test")!.id;
    expect((await owner.send("DELETE", `/team/${devId}`)).status).toBe(200);
    expect((await dev.get("/me")).status).toBe(401);
  });

  it("masks API request bodies unless revealed, and purges them after 7 days", async () => {
    const actor = await makeWorkspace(t.ctx, "logs@shop.test");
    await logRequest(t.ctx, actor, { operation: "message_send", ok: true, durationMs: 12, request: { to: "15550001", text: "secret plan" }, response: { id: "msg_1" } });
    const row = (await t.ctx.db.select().from(schema.apiRequests).where(eq(schema.apiRequests.workspaceId, actor.workspaceId)))[0]!;
    expect(maskBody(row.request)).toEqual({ to: "15550001", text: "•••• (11 chars)" });

    const u = await signIn("logs@shop.test");
    expect(JSON.stringify(await (await u.get(`/requests/${row.id}`)).json())).not.toContain("secret plan");
    expect(JSON.stringify(await (await u.send("POST", `/requests/${row.id}/reveal`)).json())).toContain("secret plan");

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
    const list = await (await owner.get("/broadcasts")).json();
    expect(list.broadcasts.map((x: { name: string }) => x.name)).toContain("Restock alert");
    const paused = await (await owner.send("POST", `/broadcasts/${b.id}/pause`)).json();
    expect(paused.broadcast.status).toBe("paused");
  });
});
