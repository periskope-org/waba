import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import * as sessions from "../src/core/sessions.js";
import * as team from "../src/core/team.js";
import * as requestlog from "../src/core/requestlog.js";
import type { Actor } from "../src/context.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
let actor: Actor;
let owner: string;

const cookieFor = async (email: string, workspaceId: string) => `${sessions.SESSION_COOKIE}=${await sessions.createSession(t.ctx, { email, workspaceId, via: "email" })}`;

beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  owner = await cookieFor("owner@acme.test", actor.workspaceId);
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/console`;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

const get = (path: string, cookie = owner) => fetch(base + path, { headers: { cookie } });
const send = (method: string, path: string, body: unknown = {}, cookie = owner, headers: Record<string, string> = {}) =>
  fetch(base + path, { method, headers: { cookie, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

describe("console API auth", () => {
  it("answers 401 when signed out", async () => {
    const r = await fetch(`${base}/me`);
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthenticated");
    const p = await fetch(`${base}/webhooks`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(p.status).toBe(401);
  });

  it("refuses mutations that aren't JSON", async () => {
    const r = await fetch(`${base}/webhooks`, { method: "POST", headers: { cookie: owner, "content-type": "application/x-www-form-urlencoded" }, body: "url=https://example.test/hook" });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("forbidden");
  });

  it("refuses cross-origin mutations and honours x-forwarded-host", async () => {
    const bad = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, { origin: "https://evil.test" });
    expect(bad.status).toBe(403);
    const proxied = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, { origin: "https://app.waba.test", "x-forwarded-host": "app.waba.test" });
    expect(proxied.status).toBe(201);
    const spoofed = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, { origin: `http://${new URL(base).host}`, "x-forwarded-host": "app.waba.test" });
    expect(spoofed.status).toBe(403);
  });

  it("validates bodies with zod", async () => {
    const r = await send("POST", "/api-keys", { name: "" });
    expect(r.status).toBe(400);
    const j = await r.json();
    expect(j.error.code).toBe("invalid_request");
    expect(j.error.details.issues[0].path).toBe("name");
  });
});

describe("console API reads", () => {
  it("GET /me", async () => {
    const r = await get("/me");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.user).toEqual({ email: "owner@acme.test", name: null, role: "owner" });
    expect(j.workspace.id).toBe(actor.workspaceId);
    expect(j.workspaces).toEqual([{ id: actor.workspaceId, name: j.workspace.name, role: "owner" }]);
    expect(j.mcp_url).toBe("http://localhost:8080/mcp");
    expect(j.site_origin).toBe("http://localhost:8080");
  });

  it("GET /home", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    const j = await (await get("/home")).json();
    expect(Object.keys(j).sort()).toEqual(["numbers", "restrictions", "setup", "suggestions", "totals_24h", "warnings", "webhooks", "workspace"]);
    expect(j.numbers).toHaveLength(1);
    expect(j.numbers[0]).toMatchObject({ phone_number_id: "222", display_phone_number: "+1 555-010-0000", mode: "cloud_api", sent_24h: 0 });
    expect(j.totals_24h).toEqual({ sent: 0, received: 0, failed: 0 });
    expect(j.webhooks).toEqual({ total: 0, healthy: 0, failing: [] });
    expect(Array.isArray(j.setup.steps)).toBe(true);
    expect(j.setup.progress).toMatch(/^\d+\/\d+$/);

    const n = await (await get("/numbers/222")).json();
    expect(n.number.phone_number_id).toBe("222");
    expect(n.safety.limits.messages_per_minute).toBeGreaterThan(0);
    expect(n.recent_messages).toEqual([]);
    expect((await get("/numbers/999")).status).toBe(404);
  });

  it("serves every list page", async () => {
    for (const p of ["/messages", "/deliveries", "/activity", "/requests", "/broadcasts", "/suppressions", "/webhooks", "/api-access", "/team", "/account"]) {
      const r = await get(p);
      expect(r.status, p).toBe(200);
    }
    const acct = await (await get("/account")).json();
    expect(acct.sessions).toEqual([expect.objectContaining({ current: true })]);
    const people = await (await get("/team")).json();
    expect(people.members).toEqual([expect.objectContaining({ email: "owner@acme.test", role: "owner", you: true, can_remove: false })]);
    expect((await get("/messages?before=yesterday")).status).toBe(400);
    expect((await get("/broadcasts/bc_nope")).status).toBe(404);
  });

  it("adds and lifts do-not-contact entries", async () => {
    const add = await (await send("POST", "/suppressions", { numbers: "+91 98765 43210\n+1 415 555 0123", reason: "imported", source: "Old list" })).json();
    expect(add.added).toBe(2);
    const list = await (await get("/suppressions?reason=imported")).json();
    expect(list.entries).toHaveLength(2);
    expect(list.counts.imported).toBe(2);
    expect(list.total).toBe(2);
    const lift = await send("POST", "/suppressions/lift", { wa_id: "+1 415 555 0123", reason: "re-subscribed" });
    expect(lift.status).toBe(200);
    expect((await (await get("/suppressions")).json()).total).toBe(1);
  });

  it("lists API requests with a filter and a cursor, masks bodies and audits reveals", async () => {
    const a = { workspaceId: actor.workspaceId, via: "api_key", credentialId: "key_x" } as const;
    for (let i = 0; i < 55; i++) await requestlog.logRequest(t.ctx, a, { operation: "message_send", ok: true, durationMs: 5, request: { text: "secret hello" }, response: { id: i } });
    for (let i = 0; i < 3; i++) await requestlog.logRequest(t.ctx, a, { operation: "template_create", ok: false, errorCode: "invalid", durationMs: 5 });
    const p1 = await (await get("/requests?ok=true")).json();
    expect(p1.requests).toHaveLength(50);
    expect(p1.requests.every((x: { ok: boolean }) => x.ok)).toBe(true);
    expect(typeof p1.next_before).toBe("number");
    const p2 = await (await get(`/requests?ok=true&before=${p1.next_before}`)).json();
    expect(p2.requests).toHaveLength(5);
    expect(p2.next_before).toBeNull();
    const errs = await (await get("/requests?ok=false")).json();
    expect(errs.requests.map((x: { error_code: string }) => x.error_code)).toEqual(["invalid", "invalid", "invalid"]);

    const id = p2.requests[0].id;
    const masked = await (await get(`/requests/${id}`)).json();
    expect(masked.request.request.text).toMatch(/^••••/);
    const shown = await (await send("POST", `/requests/${id}/reveal`)).json();
    expect(shown.request.request.text).toBe("secret hello");
    const act = await (await get("/activity")).json();
    expect(act.entries[0]).toMatchObject({ action: "request.revealed", actor: "web:owner@acme.test", actor_label: "owner@acme.test" });
  });
});

describe("console API changes", () => {
  it("creates and deletes a webhook endpoint, showing the secret once", async () => {
    const c = await send("POST", "/webhooks", { url: "https://example.test/hook", description: "Prod", event_types: ["message.received"] });
    expect(c.status).toBe(201);
    const made = await c.json();
    expect(made.secret).toMatch(/^whsec_/);
    expect(made.endpoint).toMatchObject({ url: "https://example.test/hook", description: "Prod", event_types: ["message.received"], health: "healthy" });
    const list = await (await get("/webhooks")).json();
    expect(list.endpoints).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(made.secret);
    expect(list.event_types.some((e: { type: string }) => e.type === "message.received")).toBe(true);
    expect(list.can_manage).toBe(true);

    const paused = await (await send("PATCH", `/webhooks/${made.endpoint.id}`, { status: "paused" })).json();
    expect(paused.endpoint.health).toBe("paused");

    const d = await send("DELETE", `/webhooks/${made.endpoint.id}`);
    expect(d.status).toBe(200);
    expect((await (await get("/webhooks")).json()).endpoints).toEqual([]);
    const actions = (await (await get("/activity")).json()).entries.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["webhook.created", "webhook.paused", "webhook.deleted"]));
  });

  it("keeps settings admin-only: a member is refused", async () => {
    await team.inviteMember(t.ctx, actor.workspaceId, { email: "owner@acme.test", role: "owner" }, { email: "member@acme.test", role: "member" });
    const member = await cookieFor("member@acme.test", actor.workspaceId);
    expect((await (await get("/me", member)).json()).user.role).toBe("member");
    const r = await send("POST", "/webhooks", { url: "https://example.test/hook" }, member);
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("forbidden");
    expect((await send("POST", "/api-keys", { name: "x" }, member)).status).toBe(403);
    expect((await (await get("/webhooks", member)).json()).can_manage).toBe(false);
  });

  it("creates an API key and returns the full key only once", async () => {
    const r = await send("POST", "/api-keys", { name: "Server", scopes: ["messages.send"] });
    expect(r.status).toBe(201);
    const j = await r.json();
    expect(j.api_key).toMatch(/^wk_live_/);
    const list = await (await get("/api-access")).json();
    expect(list.keys).toEqual([expect.objectContaining({ name: "Server", scopes: ["messages.send"], full_access: false })]);
    expect(JSON.stringify(list)).not.toContain(j.api_key);
    expect((await send("POST", `/api-keys/${j.key.id}/revoke`)).status).toBe(200);
    expect((await (await get("/api-access")).json()).keys).toEqual([]);
  });

  it("logs out", async () => {
    const r = await send("POST", "/logout");
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toMatch(/wc_session=;/);
    expect((await get("/me")).status).toBe(401);
  });
});

describe("console API team invites", () => {
  it("resends a pending invite, at most every 10 minutes", async () => {
    const inv = await send("POST", "/team/invite", { email: "jane@acme.test", role: "member" });
    expect(inv.status).toBe(201);
    const { member } = await inv.json();
    const soon = await send("POST", `/team/${member.id}/resend`);
    expect(soon.status).toBe(429);
    t.advance(11 * 60_000);
    const ok = await send("POST", `/team/${member.id}/resend`);
    expect(await ok.json()).toEqual({ resent: member.id, email: "jane@acme.test" });
    expect(t.mailer.sent.filter((m) => m.to === "jane@acme.test")).toHaveLength(2);
  });
});
