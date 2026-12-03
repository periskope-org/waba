import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";
import { makeCtx } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { probeAll, recordProbe, statusSummary, createIncident, updateIncident, pruneStatus, HISTORY_DAYS } from "../src/core/status.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
beforeEach(async () => {
  t = await makeCtx();
});
afterEach(async () => t.close());

const DAY = 86400_000;
/** Answers the probes like a healthy deployment: /healthz ok, /mcp 401 without a key, /login 200, /webhooks/meta 403. */
const healthy = (url: string) => {
  const p = new URL(url).pathname;
  if (p === "/healthz") return new Response('{"ok":true}');
  if (p === "/mcp") return new Response("{}", { status: 401 });
  if (p === "/webhooks/meta") return new Response("forbidden", { status: 403 });
  if (p === "/login") return new Response("<html>");
  return new Response("not found", { status: 404 });
};

describe("status probes", () => {
  it("records each component and counts the day", async () => {
    t.setReceiver(healthy);
    const r = await probeAll(t.ctx);
    expect(Object.values(r).map((p) => p.state)).toEqual(["operational", "operational", "operational"]);
    const s = await statusSummary(t.ctx);
    expect(s.headline).toBe("All systems operational");
    expect(s.components.map((c) => c.id)).toEqual(["overall", "api", "webhooks", "console"]);
    const today = s.components[1]!.days.at(-1)!;
    expect(today).toMatchObject({ checks: 1, uptime: 1, level: "ok" });
    expect(s.components[1]!.days).toHaveLength(HISTORY_DAYS);
    // Days before checks began have no data: nothing is made up.
    expect(s.components[1]!.days[0]!.level).toBe("none");
    expect(s.components[1]!.days[0]!.uptime).toBeNull();
  });

  it("marks a component down when its endpoint fails, and the overall status follows", async () => {
    t.setReceiver((url) => (new URL(url).pathname === "/login" ? new Response("err", { status: 502 }) : healthy(url)));
    const r = await probeAll(t.ctx);
    expect(r.console.state).toBe("down");
    expect(r.console.detail).toMatch(/502/);
    const s = await statusSummary(t.ctx);
    expect(s.state).toBe("down");
    expect(s.components.find((c) => c.id === "console")!.days.at(-1)!.level).toBe("major");
    expect(s.components.find((c) => c.id === "api")!.state).toBe("operational");
  });

  it("calls the API down if /mcp stops answering 401", async () => {
    t.setReceiver((url) => (new URL(url).pathname === "/mcp" ? new Response("oops", { status: 500 }) : healthy(url)));
    expect((await probeAll(t.ctx)).api.state).toBe("down");
  });

  it("computes uptime from the probe counts", async () => {
    const at = t.ctx.now();
    for (let i = 0; i < 99; i++) await recordProbe(t.ctx, "api", { state: "operational", latencyMs: 50, detail: null }, at);
    await recordProbe(t.ctx, "api", { state: "down", latencyMs: null, detail: "x" }, at);
    const api = (await statusSummary(t.ctx)).components.find((c) => c.id === "api")!;
    expect(api.uptime).toBeCloseTo(0.99);
    expect(api.days.at(-1)!.level).toBe("minor");
  });

  it("shows stale components as unknown", async () => {
    t.setReceiver(healthy);
    await probeAll(t.ctx);
    t.advance(10 * 60_000);
    const s = await statusSummary(t.ctx);
    expect(s.components[1]!.state).toBe("unknown");
  });

  it("forgets daily counts past the window", async () => {
    await recordProbe(t.ctx, "api", { state: "operational", latencyMs: 1, detail: null }, new Date(t.ctx.now().getTime() - 200 * DAY));
    expect(await pruneStatus(t.ctx)).toBe(1);
  });
});

describe("incidents", () => {
  it("affect component state and the day's colour until resolved", async () => {
    t.setReceiver(healthy);
    await probeAll(t.ctx);
    const inc = await createIncident(t.ctx, { title: "Webhook deliveries delayed", impact: "minor", components: ["webhooks"], body: "We're looking into it." });
    let s = await statusSummary(t.ctx);
    expect(s.components.find((c) => c.id === "webhooks")!.state).toBe("degraded");
    expect(s.headline).toBe("Some systems degraded");
    expect(s.incidents[0]!.status).toBe("investigating");
    await updateIncident(t.ctx, inc.id, { status: "resolved", body: "Deliveries caught up." });
    s = await statusSummary(t.ctx);
    expect(s.components.find((c) => c.id === "webhooks")!.state).toBe("operational");
    expect(s.incidents[0]!.resolved_at).not.toBeNull();
    expect(s.incidents[0]!.updates[0]!.body).toBe("Deliveries caught up.");
    expect(s.components.find((c) => c.id === "webhooks")!.days.at(-1)!).toMatchObject({ level: "minor", incidents: ["Webhook deliveries delayed"] });
  });
});

describe("status page", () => {
  let server: Server;
  let base: string;
  beforeEach(async () => {
    await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterEach(async () => new Promise<void>((r) => server.close(() => r())));

  it("serves JSON and markdown, and sends browsers to the website", async () => {
    t.setReceiver(healthy);
    await probeAll(t.ctx);
    const j = await (await fetch(`${base}/status.json`)).json();
    expect(j.components).toHaveLength(4);
    for (const r of [await fetch(`${base}/status`, { headers: { accept: "text/markdown" } }), await fetch(`${base}/status.md`)]) {
      expect(r.headers.get("content-type")).toMatch(/text\/markdown/);
      const md = await r.text();
      expect(md).toContain("All systems operational");
      expect(md).toContain("| Webhooks | Operational |");
      expect(md).toContain("No incidents in the last 90 days.");
    }
    const html = await fetch(`${base}/status`, { headers: { accept: "text/html" }, redirect: "manual" });
    expect(html.status).toBe(302);
    expect(html.headers.get("location")).toBe("http://localhost:8080/status");
  });
});
