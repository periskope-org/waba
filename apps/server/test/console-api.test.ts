import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "../src/context.js";
import { chatFor, resolveCustomer } from "../src/core/customers.js";
import * as notices from "../src/core/notices.js";
import * as requestlog from "../src/core/requestlog.js";
import * as sessions from "../src/core/sessions.js";
import * as team from "../src/core/team.js";
import { schema } from "../src/db/client.js";
import { buildApp } from "../src/http/app.js";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
let actor: Actor;
let owner: string;

const cookieFor = async (email: string, workspaceId: string) =>
  `${sessions.SESSION_COOKIE}=${await sessions.createSession(t.ctx, { email, workspaceId, via: "email" })}`;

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
    const r = await fetch(`${base}/webhooks`, {
      method: "POST",
      headers: { cookie: owner, "content-type": "application/x-www-form-urlencoded" },
      body: "url=https://example.test/hook",
    });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("forbidden");
  });

  it("refuses cross-origin mutations and honours x-forwarded-host", async () => {
    const bad = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, { origin: "https://evil.test" });
    expect(bad.status).toBe(403);
    const proxied = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, {
      origin: "https://app.waba.test",
      "x-forwarded-host": "app.waba.test",
    });
    expect(proxied.status).toBe(201);
    const spoofed = await send("POST", "/webhooks", { url: "https://example.test/hook" }, owner, {
      origin: `http://${new URL(base).host}`,
      "x-forwarded-host": "app.waba.test",
    });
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

describe("registering a number with its existing PIN", () => {
  it("POST /numbers/:id/register takes a 6-digit PIN and flips registered", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    // As if it came from another app: we don't hold its PIN.
    const { schema } = await import("../src/db/client.js");
    await t.ctx.db.update(schema.phoneNumbers).set({ pinSealed: null });
    t.meta.on("POST", /^\/222\/register$/, (r) => (r.body.pin === "135790" ? { success: true } : { $status: 400, error: { message: "Two step verification PIN Mismatch", code: 133005 } }));
    const num = async () => (await (await get("/numbers/222")).json()).number;
    expect(await num()).toMatchObject({ registered: false });
    expect((await send("POST", "/numbers/222/register", { pin: "12ab" })).status).toBe(400);
    const wrong = await send("POST", "/numbers/222/register", { pin: "111111" });
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.code).toBe("pin_mismatch");
    expect((await send("POST", "/numbers/222/register", { pin: "135790" })).status).toBe(200);
    expect(await num()).toMatchObject({ registered: true });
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
    expect(Object.keys(j).sort()).toEqual(["can_connect", "connect", "notices", "number_allowance", "numbers", "restrictions", "setup", "suggestions", "totals_24h", "warnings", "webhooks", "workspace"]);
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

  it("shows notices on Home, lets a person dismiss one, and starts a signup to connect a number", async () => {
    const posted = await notices.postFromAgent(t.ctx, actor, { title: "Add a payment method", prompt: "Walk me through adding a payment method." });
    let j = await (await get("/home")).json();
    expect(j.can_connect).toBe(true);
    expect(j.notices).toEqual([expect.objectContaining({ id: posted.notice.id, title: "Add a payment method", prompt: "Walk me through adding a payment method." })]);
    expect((await send("POST", `/notices/${posted.notice.id}/dismiss`)).status).toBe(200);
    j = await (await get("/home")).json();
    expect(j.notices).toEqual([]);

    const r = await send("POST", "/onboarding", { mode: "coexistence" });
    expect(r.status).toBe(201);
    const s = await r.json();
    expect(s).toMatchObject({ mode: "coexistence", url: expect.stringContaining("/onboard/") });
    expect(await (await get(`/onboarding/${s.onboarding_id}`)).json()).toMatchObject({ status: "pending" });
    expect(j.connect).toMatchObject({ app_id: "app123", config_id: "cfg1", coex_config_id: "cfg2" });
    // The console's own Embedded Signup finishes or cancels by the token it got back; others' tokens are refused.
    expect((await send("POST", "/onboarding/complete", { token: "onb_nope", code: "c", event: "FINISH", waba_id: "1", phone_number_id: "2" })).status).toBe(404);
    expect((await send("POST", "/onboarding/cancel", { token: s.token, current_step: "PHONE_NUMBER_SETUP" })).status).toBe(200);
    expect(await (await get(`/onboarding/${s.onboarding_id}`)).json()).toMatchObject({ status: "cancelled" });
    // Meta refusing a number inside its window is kept, with Meta's code.
    const s2 = await (await send("POST", "/onboarding", { mode: "cloud_api" })).json();
    await send("POST", "/onboarding/cancel", { token: s2.token, current_step: "PHONE_NUMBER_SETUP", error: "This number is already in use on WhatsApp", error_code: "3441070" });
    expect(await (await get(`/onboarding/${s2.onboarding_id}`)).json()).toMatchObject({ status: "failed", error: "Meta error 3441070: This number is already in use on WhatsApp" });

    await team.inviteMember(t.ctx, actor.workspaceId, { email: "owner@acme.test", role: "owner" }, { email: "member@acme.test", role: "member" });
    const member = await cookieFor("member@acme.test", actor.workspaceId);
    expect((await send("POST", "/onboarding", {}, member)).status).toBe(403);
    expect((await (await get("/home", member)).json()).can_connect).toBe(false);
  });

  it("lists chats newest first with the last message, the 24h window and a search", async () => {
    const { pnRowId } = await seedNumber(t.ctx, actor.workspaceId);
    const now = t.ctx.now().getTime();
    const mk = async (phone: string, name: string, lastInboundHoursAgo: number | null, body: string, minutesAgo: number) => {
      const c = await resolveCustomer(t.ctx, actor.workspaceId, { phone });
      await t.ctx.db.update(schema.customers).set({ profileName: name }).where(eq(schema.customers.id, c.id));
      const chat = await chatFor(t.ctx, actor.workspaceId, pnRowId, c.id);
      const at = new Date(now - minutesAgo * 60_000);
      await t.ctx.db.insert(schema.messages).values([
        { id: `msg_${phone}_old`, workspaceId: actor.workspaceId, phoneNumberId: pnRowId, chatId: chat.id, customerId: c.id, address: phone, direction: "in", type: "text", payload: { text: { body: "older" } }, status: "received", createdAt: new Date(at.getTime() - 60_000) },
        { id: `msg_${phone}_new`, workspaceId: actor.workspaceId, phoneNumberId: pnRowId, chatId: chat.id, customerId: c.id, address: phone, direction: "out", type: "text", payload: { text: { body } }, status: "delivered", createdAt: at },
      ]);
      await t.ctx.db
        .update(schema.chats)
        .set({ lastMessageAt: at, lastInboundAt: lastInboundHoursAgo === null ? null : new Date(now - lastInboundHoursAgo * 3600_000) })
        .where(eq(schema.chats.id, chat.id));
    };
    await mk("14155550100", "Asha Rao", 2, "Your order shipped", 30);
    await mk("14155550101", "Ben Ito", 30, "Thanks!", 5);

    const j = await (await get("/chats")).json();
    expect(j.chats.map((c: { name: string }) => c.name)).toEqual(["Ben Ito", "Asha Rao"]);
    expect(j.chats[1]).toMatchObject({
      contact: "+14155550100",
      wa_id: "14155550100",
      window_open: true,
      last_message: { direction: "out", preview: "Your order shipped" },
      number: { phone_number_id: "222" },
    });
    expect(j.chats[0]).toMatchObject({ window_open: false, window_closes_at: null });

    expect((await (await get("/chats?q=asha")).json()).chats.map((c: { name: string }) => c.name)).toEqual(["Asha Rao"]);
    expect((await (await get("/chats?q=0101")).json()).chats.map((c: { name: string }) => c.name)).toEqual(["Ben Ito"]);
    expect((await (await get(`/chats?before=${encodeURIComponent(j.chats[0].last_activity_at)}`)).json()).chats).toHaveLength(1);
    expect((await (await get("/chats?q=nobody")).json()).chats).toEqual([]);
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
    for (let i = 0; i < 55; i++)
      await requestlog.logRequest(t.ctx, a, { operation: "message_send", ok: true, durationMs: 5, request: { text: "secret hello" }, response: { id: i } });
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

    // The row menu's direct actions. A test reaches the endpoint even though it only subscribes to message.received;
    // while paused it is held (a result, not an error). Rotating shows a new secret once.
    const t = await (await send("POST", `/webhooks/${made.endpoint.id}/test`)).json();
    expect(t).toMatchObject({ ok: false, error: "endpoint paused" });
    const rot = await send("POST", `/webhooks/${made.endpoint.id}/rotate-secret`);
    expect(rot.status).toBe(200);
    const rotated = await rot.json();
    expect(rotated.secret).toMatch(/^whsec_/);
    expect(rotated.secret).not.toBe(made.secret);
    expect(rotated.previous_secret_valid_until).toBeTruthy();

    const d = await send("DELETE", `/webhooks/${made.endpoint.id}`);
    expect(d.status).toBe(200);
    expect((await (await get("/webhooks")).json()).endpoints).toEqual([]);
    const actions = (await (await get("/activity")).json()).entries.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["webhook.created", "webhook.paused", "webhook.secret_rotated", "webhook.deleted"]));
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

describe("console API templates and analytics", () => {
  const META_TEMPLATES = [
    {
      id: "tpl_order",
      name: "order_update",
      language: "en_US",
      category: "UTILITY",
      status: "APPROVED",
      rejected_reason: "NONE",
      quality_score: { score: "GREEN" },
      components: [{ type: "BODY", text: "Hi {{1}}, your order shipped." }],
    },
    {
      id: "tpl_promo",
      name: "spring_sale",
      language: "en_US",
      category: "MARKETING",
      status: "REJECTED",
      rejected_reason: "PROMOTIONAL",
      components: [{ type: "BODY", text: "20% off" }],
    },
  ];

  it("lists templates across the workspace's WABAs, with filters, and reads one", async () => {
    expect(await (await get("/templates")).json()).toEqual({ templates: [], total: 0, wabas: [], unavailable: [] });

    await seedNumber(t.ctx, actor.workspaceId);
    t.meta.on("GET", /^\/111\/message_templates$/, () => ({ data: META_TEMPLATES }));
    const j = await (await get("/templates")).json();
    expect(j.total).toBe(2);
    expect(j.templates.map((x: { name: string }) => x.name)).toEqual(["order_update", "spring_sale"]);
    expect(j.templates[0]).toMatchObject({
      id: "tpl_order",
      category: "UTILITY",
      status: "APPROVED",
      quality_score: "GREEN",
      waba: { id: "111", name: "Acme WABA" },
      numbers: [{ phone_number_id: "222", display_phone_number: "+1 555-010-0000" }],
    });
    expect(j.templates[1].rejected_reason).toBe("PROMOTIONAL");
    expect(j.templates[0].rejected_reason).toBeNull(); // Meta says "NONE" for approved ones
    expect((await (await get("/templates?status=approved")).json()).templates).toHaveLength(1);
    expect((await (await get("/templates?category=marketing&q=SALE")).json()).templates.map((x: { id: string }) => x.id)).toEqual(["tpl_promo"]);

    t.meta.on("GET", /^\/tpl_order$/, () => ({ ...META_TEMPLATES[0], status: "PAUSED" }));
    const one = await (await get("/templates/tpl_order")).json();
    expect(one.template).toMatchObject({ id: "tpl_order", status: "PAUSED", waba: { id: "111" } });
    expect((await get("/templates/tpl_nope")).status).toBe(404);
  });

  it("keeps listing when Meta fails for a WABA, from the last-known copy", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    t.meta.on("GET", /^\/111\/message_templates$/, () => ({ error: { message: "Invalid OAuth access token", code: 190 } }), 400);
    const r = await get("/templates");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.templates).toEqual([]);
    expect(j.unavailable).toEqual([expect.objectContaining({ waba_id: "111" })]);

    t.meta.on("GET", /^\/111\/message_templates$/, () => ({ data: META_TEMPLATES }));
    await get("/templates");
    t.meta.on("GET", /^\/111\/message_templates$/, () => ({ error: { message: "Service unavailable", code: 2 } }), 503);
    const stale = await (await get("/templates")).json();
    expect(stale.unavailable).toHaveLength(1);
    expect(stale.templates.map((x: { id: string; status: string; quality_score: string }) => [x.id, x.status, x.quality_score])).toEqual([
      ["tpl_order", "APPROVED", "GREEN"],
      ["tpl_promo", "REJECTED", null],
    ]);
  });

  it("doesn't show another workspace's template", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    t.meta.on("GET", /^\/111\/message_templates$/, () => ({ data: META_TEMPLATES }));
    await get("/templates");
    const other = await makeWorkspace(t.ctx, "someone@else.test");
    const cookie = await cookieFor("someone@else.test", other.workspaceId);
    expect((await get("/templates/tpl_order", cookie)).status).toBe(404);
  });

  it("serves analytics with a gap-free daily series, even when empty", async () => {
    const empty = await (await get("/analytics")).json();
    expect(empty.window_days).toBe(30);
    expect(empty.daily).toHaveLength(30);
    expect(empty.daily.every((d: { sent: number }) => d.sent === 0)).toBe(true);
    expect(empty.totals).toMatchObject({ sent: 0, delivered: 0, read: 0, failed: 0, received: 0, replied: 0, opted_out: 0 });
    expect(empty.numbers).toEqual([]);
    expect(empty.templates).toEqual([]);
    expect((await get("/analytics?days=12")).status).toBe(400);

    const { pnRowId } = await seedNumber(t.ctx, actor.workspaceId);
    const c = await resolveCustomer(t.ctx, actor.workspaceId, { phone: "14155550100" });
    const chat = await chatFor(t.ctx, actor.workspaceId, pnRowId, c.id);
    const msg = (i: number, o: { direction: "in" | "out"; status: string; template?: string; daysAgo: number }) => ({
      id: `msg_a${i}`,
      workspaceId: actor.workspaceId,
      phoneNumberId: pnRowId,
      chatId: chat.id,
      customerId: c.id,
      address: "14155550100",
      direction: o.direction,
      type: o.template ? "template" : "text",
      payload: o.template ? { template: { name: o.template, language: { code: "en_US" } } } : { text: { body: "hi" } },
      status: o.status,
      createdAt: new Date(t.ctx.now().getTime() - o.daysAgo * 86400_000 - 3600_000),
    });
    await t.ctx.db
      .insert(schema.messages)
      .values([
        msg(1, { direction: "out", status: "read", template: "order_update", daysAgo: 2 }),
        msg(2, { direction: "out", status: "delivered", template: "order_update", daysAgo: 2 }),
        msg(3, { direction: "out", status: "failed", template: "spring_sale", daysAgo: 1 }),
        msg(4, { direction: "in", status: "received", daysAgo: 1 }),
        msg(5, { direction: "out", status: "read", template: "order_update", daysAgo: 40 }),
      ]);

    const week = await (await get("/analytics?days=7")).json();
    expect(week.daily).toHaveLength(7);
    expect(week.totals).toMatchObject({ sent: 3, delivered: 2, read: 1, failed: 1, received: 1 });
    expect(week.totals.rates.delivery).toBeCloseTo(0.667, 3);
    expect(week.numbers).toEqual([expect.objectContaining({ phone_number_id: "222", totals: expect.objectContaining({ sent: 3 }) })]);
    expect(week.templates.map((x: { template: string; sent: number }) => [x.template, x.sent])).toEqual([
      ["order_update", 2],
      ["spring_sale", 1],
    ]);
    const quarter = await (await get("/analytics?days=90")).json();
    expect(quarter.daily).toHaveLength(90);
    expect(quarter.totals.sent).toBe(4);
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
