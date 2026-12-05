import pino from "pino";
import { randomBytes } from "node:crypto";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db/client.js";
import { Graph } from "../src/meta/graph.js";
import { Sealer } from "../src/lib/crypto.js";
import { LogMailer } from "../src/lib/mailer.js";
import type { Ctx, Actor } from "../src/context.js";
import * as access from "../src/core/access.js";

export type Route = (req: { method: string; path: string; query: URLSearchParams; body: any }) => { status?: number; json: any } | undefined;

/** A programmable fake of graph.facebook.com that records every call. */
export class FakeMeta {
  calls: { method: string; path: string; query: URLSearchParams; body: any }[] = [];
  routes: Route[] = [];
  on(method: string, pathRe: RegExp, reply: (req: { method: string; path: string; query: URLSearchParams; body: any }) => any, status = 200) {
    // A reply can pick its own status per request with { $status, ...json }.
    this.routes.unshift((r) => {
      if (r.method !== method || !pathRe.test(r.path)) return undefined;
      const out = reply(r);
      if (out && typeof out === "object" && "$status" in out) {
        const { $status, ...json } = out;
        return { status: $status, json };
      }
      return { status, json: out };
    });
    return this;
  }
  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v\d+\.\d+/, "");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const req = { method: init?.method ?? "GET", path, query: url.searchParams, body };
    this.calls.push(req);
    for (const r of this.routes) {
      const hit = r(req);
      if (hit) return new Response(JSON.stringify(hit.json), { status: hit.status ?? 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: { message: `no fake for ${req.method} ${path}`, code: 100 } }), { status: 400 });
  };
  called(method: string, pathRe: RegExp) {
    return this.calls.filter((c) => c.method === method && pathRe.test(c.path));
  }
}

export async function makeCtx(over: Partial<Record<string, string>> = {}) {
  const cfg = loadConfig({
    NODE_ENV: "test",
    ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    META_APP_ID: "app123",
    META_APP_SECRET: "appsecret",
    META_ES_CONFIG_ID: "cfg1",
    META_ES_COEX_CONFIG_ID: "cfg2",
    META_COEX_ENABLED: "true",
    META_WEBHOOK_VERIFY_TOKEN: "verify-me",
    PUBLIC_URL: "http://localhost:8080",
    ...over,
  } as NodeJS.ProcessEnv);
  const handle = openDb({});
  await handle.migrate();
  const meta = new FakeMeta();
  const mailer = new LogMailer(() => {});
  // Start at real time: the MCP SDK checks token expiry against the real clock.
  let now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const outbound: { url: string; init: RequestInit }[] = [];
  let outboundHandler: (url: string, init: RequestInit) => Response | Promise<Response> = () => new Response("ok");
  const ctx: Ctx = {
    cfg,
    db: handle.db,
    graph: new Graph({ appId: cfg.META_APP_ID, appSecret: cfg.META_APP_SECRET, version: cfg.META_GRAPH_VERSION, fetch: meta.fetch, retries: 0 }),
    sealer: new Sealer(cfg.ENCRYPTION_KEY),
    mailer,
    log: pino({ level: "silent" }),
    now: () => now,
    fetch: (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("graph.facebook.com") || u.includes("lookaside")) return meta.fetch(url, init);
      outbound.push({ url: u, init: init ?? {} });
      return outboundHandler(u, init ?? {});
    }) as typeof fetch,
  };
  return {
    ctx,
    meta,
    mailer,
    outbound,
    setReceiver: (h: typeof outboundHandler) => (outboundHandler = h),
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    close: handle.close,
  };
}

/** Sign up through the real email-code flow: creates the user, the workspace and its owner membership. */
export async function makeWorkspace(ctx: Ctx, email = "owner@acme.test"): Promise<Actor> {
  const ch = await access.startEmailChallenge(ctx, { email, purpose: "signup", name: "Acme" });
  const mail = (ctx.mailer as LogMailer).sent.at(-1)!;
  const code = mail.subject.match(/(\d{6})/)![1]!;
  const ws = await access.verifyEmailChallenge(ctx, { challengeId: ch.challengeId, code });
  return { workspaceId: ws.id, via: "api_key", credentialId: "test", scopes: [...access.ALL_SCOPES] };
}

/**
 * Seed a connected WABA + number directly (skipping Embedded Signup). Returns Meta's ids (what tools take)
 * and our row ids (what messages, chats and broadcasts reference).
 */
export async function seedNumber(ctx: Ctx, workspaceId: string, opts: { wabaId?: string; pnId?: string; businessId?: string; mode?: "cloud_api" | "coexistence" } = {}) {
  const { schema } = await import("../src/db/client.js");
  const wabaId = opts.wabaId ?? "111";
  const phoneNumberId = opts.pnId ?? "222";
  const whatsappAccountId = `wab_${workspaceId.slice(-6)}${wabaId}`;
  const pnRowId = `pn_${workspaceId.slice(-6)}${phoneNumberId}`;
  await ctx.db.insert(schema.whatsappAccounts).values({
    id: whatsappAccountId,
    workspaceId,
    metaWabaId: wabaId,
    metaBusinessId: opts.businessId ?? null,
    accessTokenSealed: ctx.sealer.seal("biz-token"),
    name: "Acme WABA",
  });
  await ctx.db.insert(schema.phoneNumbers).values({
    id: pnRowId,
    workspaceId,
    whatsappAccountId,
    metaPhoneNumberId: phoneNumberId,
    displayPhoneNumber: "+1 555-010-0000",
    mode: opts.mode ?? "cloud_api",
    pinSealed: ctx.sealer.seal("123456"),
  });
  return { wabaId, phoneNumberId, whatsappAccountId, pnRowId };
}
