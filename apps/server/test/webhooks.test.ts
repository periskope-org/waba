import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { makeCtx, makeWorkspace } from "./helpers.js";
import * as hooks from "../src/core/webhooks.js";
import { emitEvent, pollEvents, typeMatches } from "../src/core/events.js";

/** Reference Standard Webhooks verifier, written independently of the signer. */
function verifyStandardWebhook(secret: string, headers: Record<string, string>, body: string) {
  const key = Buffer.from(secret.split("_")[1]!, "base64");
  const expected = createHmac("sha256", key).update(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`).digest("base64");
  return headers["webhook-signature"]!.split(" ").some((s) => s === `v1,${expected}`);
}

let t: Awaited<ReturnType<typeof makeCtx>>;
let workspaceId: string;
beforeEach(async () => {
  t = await makeCtx();
  workspaceId = (await makeWorkspace(t.ctx)).workspaceId;
});
afterEach(() => t.close());

describe("event matching", () => {
  it("supports exact, wildcard and catch-all filters", () => {
    expect(typeMatches([], "message.received")).toBe(true);
    expect(typeMatches(["message.*"], "message.read")).toBe(true);
    expect(typeMatches(["message.*"], "template.status_updated")).toBe(false);
    expect(typeMatches(["template.status_updated"], "template.status_updated")).toBe(true);
  });
});

describe("webhook endpoints", () => {
  it("stores events, delivers them signed, and marks success", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://example.test/hook" });
    expect(ep.secret).toMatch(/^whsec_/);
    const ev = await emitEvent(t.ctx, { workspaceId, type: "message.received", data: { hello: "world" }, metaPhoneNumberId: "222" });
    expect(await hooks.dispatchOnce(t.ctx)).toBe(1);

    expect(t.outbound).toHaveLength(1);
    const { init } = t.outbound[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers["webhook-id"]).toBe(ev!.id);
    expect(verifyStandardWebhook(ep.secret, headers, String(init.body))).toBe(true);
    expect(JSON.parse(String(init.body))).toMatchObject({ id: ev!.id, type: "message.received", data: { hello: "world" } });

    const [d] = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(d).toMatchObject({ status: "succeeded", attempts: 1, last_status_code: 200 });
  });

  it("only delivers matching event types and phone numbers", async () => {
    const a = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://a.test/", eventTypes: ["template.*"] });
    const b = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://b.test/", phoneNumberIds: ["999"] });
    await emitEvent(t.ctx, { workspaceId, type: "message.received", data: {}, metaPhoneNumberId: "222" });
    await emitEvent(t.ctx, { workspaceId, type: "template.status_updated", data: {} });
    await hooks.dispatchOnce(t.ctx);
    const urls = t.outbound.map((o) => o.url);
    expect(urls).toEqual(["https://a.test/"]);
    expect(await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: b.id })).toHaveLength(0);
    expect(a.event_types).toEqual(["template.*"]);
  });

  it("dedupes events with the same dedupe key (Meta retries)", async () => {
    await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://example.test/hook" });
    const first = await emitEvent(t.ctx, { workspaceId, type: "message.read", data: {}, dedupeKey: "st:wamid1:read" });
    const second = await emitEvent(t.ctx, { workspaceId, type: "message.read", data: {}, dedupeKey: "st:wamid1:read" });
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(await hooks.dispatchOnce(t.ctx)).toBe(1);
  });

  it("retries with backoff, then fails after the schedule is exhausted", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://down.test/" });
    t.setReceiver(() => new Response("nope", { status: 503 }));
    await emitEvent(t.ctx, { workspaceId, type: "message.received", data: {} });
    await hooks.dispatchOnce(t.ctx);
    let [d] = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(d).toMatchObject({ status: "pending", attempts: 1, last_status_code: 503 });
    expect(await hooks.dispatchOnce(t.ctx)).toBe(0); // not due yet

    for (let i = 0; i < hooks.RETRY_SCHEDULE_S.length; i++) {
      t.advance(25 * 3600_000);
      await hooks.dispatchOnce(t.ctx);
    }
    [d] = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(d).toMatchObject({ status: "failed", attempts: hooks.RETRY_SCHEDULE_S.length + 1 });
    const attempts = await hooks.getDeliveryAttempts(t.ctx, workspaceId, d!.id);
    expect(attempts).toHaveLength(hooks.RETRY_SCHEDULE_S.length + 1);
    expect(attempts[0]).toMatchObject({ status_code: 503, response_snippet: "nope" });
  });

  it("replays failed deliveries once the receiver is fixed", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://flaky.test/" });
    t.setReceiver(() => new Response("", { status: 500 }));
    await emitEvent(t.ctx, { workspaceId, type: "message.received", data: { n: 1 } });
    for (let i = 0; i <= hooks.RETRY_SCHEDULE_S.length; i++) {
      await hooks.dispatchOnce(t.ctx);
      t.advance(25 * 3600_000);
    }
    t.setReceiver(() => new Response("ok"));
    const r = await hooks.replay(t.ctx, workspaceId, { endpointId: ep.id, since: "2026-01-01T00:00:00Z" });
    expect(r.queued).toBe(1);
    await hooks.dispatchOnce(t.ctx);
    const ds = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(ds.find((d) => d.is_replay)).toMatchObject({ status: "succeeded" });
  });

  it("holds deliveries while paused without burning retries", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://p.test/" });
    await hooks.updateEndpoint(t.ctx, workspaceId, ep.id, { status: "paused" });
    await emitEvent(t.ctx, { workspaceId, type: "message.received", data: {} });
    await hooks.dispatchOnce(t.ctx);
    expect(t.outbound).toHaveLength(0);
    let [d] = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(d).toMatchObject({ status: "pending", attempts: 0 });
    await hooks.updateEndpoint(t.ctx, workspaceId, ep.id, { status: "active" });
    t.advance(6 * 60_000);
    await hooks.dispatchOnce(t.ctx);
    [d] = await hooks.listDeliveries(t.ctx, workspaceId, { endpointId: ep.id });
    expect(d).toMatchObject({ status: "succeeded" });
  });

  it("signs with both secrets during rotation", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://r.test/" });
    const rotated = await hooks.rotateSecret(t.ctx, workspaceId, ep.id);
    await emitEvent(t.ctx, { workspaceId, type: "message.received", data: {} });
    await hooks.dispatchOnce(t.ctx);
    const { init } = t.outbound[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers["webhook-signature"]!.split(" ")).toHaveLength(2);
    expect(verifyStandardWebhook(ep.secret, headers, String(init.body))).toBe(true);
    expect(verifyStandardWebhook(rotated.secret, headers, String(init.body))).toBe(true);
  });

  it("auto-disables an endpoint that keeps failing for days", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://dead.test/" });
    t.setReceiver(() => new Response("", { status: 500 }));
    for (let i = 0; i < hooks.DISABLE_AFTER_FAILURES; i++) await emitEvent(t.ctx, { workspaceId, type: "message.received", data: { i } });
    t.advance((hooks.DISABLE_AFTER_DAYS + 1) * 86400_000);
    await hooks.dispatchOnce(t.ctx, { limit: 100 });
    const got = await hooks.getEndpoint(t.ctx, workspaceId, ep.id);
    expect(got.status).toBe("disabled");
    expect(got.disabled_reason).toMatch(/consecutive failures/);
  });

  it("webhook_test delivers immediately to just that endpoint", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://t.test/" });
    await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://other.test/" });
    const r = await hooks.testEndpoint(t.ctx, workspaceId, ep.id);
    expect(r).toMatchObject({ ok: true, status_code: 200 });
    expect(t.outbound.map((o) => o.url)).toEqual(["https://t.test/"]);
  });

  it("webhook_test and the delivery worker running at once send the event once", async () => {
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://t.test/" });
    t.setReceiver(async () => (await new Promise((r) => setTimeout(r, 50)), new Response("", { status: 200 })));
    const [r] = await Promise.all([hooks.testEndpoint(t.ctx, workspaceId, ep.id), (async () => { for (let i = 0; i < 10; i++) { await hooks.dispatchOnce(t.ctx, { limit: 100 }); await new Promise((r) => setTimeout(r, 5)); } })()]);
    expect(r).toMatchObject({ ok: true, status_code: 200 });
    expect(t.outbound.length).toBe(1);
  });

  it("rejects unsafe URLs in production", async () => {
    t.ctx.cfg.NODE_ENV = "production";
    await expect(hooks.createEndpoint(t.ctx, workspaceId, { url: "http://example.com/" })).rejects.toThrow(/https/);
    await expect(hooks.createEndpoint(t.ctx, workspaceId, { url: "https://127.0.0.1/" })).rejects.toThrow(/public address/);
    await expect(hooks.createEndpoint(t.ctx, workspaceId, { url: "https://169.254.169.254/latest" })).rejects.toThrow(/public address/);
  });

  it("isolates accounts", async () => {
    const other = await makeWorkspace(t.ctx, "other@corp.test");
    const ep = await hooks.createEndpoint(t.ctx, workspaceId, { url: "https://mine.test/" });
    await expect(hooks.getEndpoint(t.ctx, other.workspaceId, ep.id)).rejects.toThrow(/not found/);
    await emitEvent(t.ctx, { workspaceId: other.workspaceId, type: "message.received", data: {} });
    expect(await hooks.dispatchOnce(t.ctx)).toBe(0);
  });
});

describe("events_poll", () => {
  it("pages with a cursor and filters by type", async () => {
    for (let i = 0; i < 5; i++) await emitEvent(t.ctx, { workspaceId, type: i % 2 ? "message.read" : "message.received", data: { i } });
    const p1 = await pollEvents(t.ctx, workspaceId, { limit: 2 });
    expect(p1.events.map((e) => e.data.i)).toEqual([0, 1]);
    const p2 = await pollEvents(t.ctx, workspaceId, { after: p1.next_cursor, limit: 10 });
    expect(p2.events.map((e) => e.data.i)).toEqual([2, 3, 4]);
    const only = await pollEvents(t.ctx, workspaceId, { types: ["message.received"] });
    expect(only.events.map((e) => e.data.i)).toEqual([0, 2, 4]);
    const empty = await pollEvents(t.ctx, workspaceId, { after: p2.next_cursor });
    expect(empty.events).toHaveLength(0);
  });
});
