import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash, randomBytes, createHmac } from "node:crypto";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { makeCtx } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { sql } from "drizzle-orm";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;

beforeAll(async () => {
  t = await makeCtx();
  const app = buildApp(t.ctx);
  await new Promise<void>((r) => (server = app.listen(0, () => r())));
  base = `http://localhost:${(server.address() as any).port}`;
  // Config must match the real listening URL for issuer / resource checks.
  t.ctx.cfg.PUBLIC_URL = base;
  server.close();
  const app2 = buildApp(t.ctx);
  await new Promise<void>((r) => (server = app2.listen(Number(new URL(base).port), () => r())));
});
afterAll(async () => {
  server.close();
  await t.close();
});

const lastCode = () => t.mailer.sent.at(-1)!.subject.match(/(\d{6})/)![1]!;
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const post = (path: string, body: Record<string, string>) =>
  fetch(base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form(body) });

async function oauthLogin(clientId: string, redirectUri: string, email: string) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const authUrl = new URL(base + "/authorize");
  authUrl.search = form({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: base + "/mcp" });
  const a = await fetch(authUrl, { redirect: "manual" });
  expect(a.status).toBe(302);
  const req = new URL(a.headers.get("location")!, base).searchParams.get("req")!;
  const loginPage = await (await fetch(base + `/oauth/login?req=${req}`)).text();
  expect(loginPage).toContain("Sign in");
  const codePage = await (await post("/oauth/login", { req, email, name: "Acme" })).text();
  const challengeId = codePage.match(/name="challenge" value="([^"]+)"/)![1]!;
  const consent = await (await post("/oauth/verify", { req, challenge: challengeId, code: lastCode() })).text();
  expect(consent).toContain("Allow");
  const done = await post("/oauth/consent", { req, decision: "approve" });
  expect(done.status).toBe(302);
  const back = new URL(done.headers.get("location")!);
  expect(back.searchParams.get("state")).toBe("xyz");
  expect(back.searchParams.get("iss")).toBe(base); // RFC 9207
  const tok = await fetch(base + "/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({ grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri, resource: base + "/mcp" }),
  });
  expect(tok.status).toBe(200);
  return (await tok.json()) as { access_token: string; refresh_token: string; scope: string };
}

async function mcp(token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
}

describe("discovery", () => {
  it("401s with a resource_metadata pointer, and serves PRM + AS metadata", async () => {
    const r = await fetch(base + "/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toMatch(/resource_metadata=".*oauth-protected-resource\/mcp"/);
    const prm = await (await fetch(base + "/.well-known/oauth-protected-resource/mcp")).json();
    expect(prm).toMatchObject({ resource: base + "/mcp", authorization_servers: [base] });
    const as = await (await fetch(base + "/.well-known/oauth-authorization-server")).json();
    expect(as).toMatchObject({ client_id_metadata_document_supported: true, code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true });
    expect(as.registration_endpoint).toBe(base + "/register");
  });
});

describe("OAuth + MCP", () => {
  let tokens: { access_token: string; refresh_token: string };

  it("DCR client signs up via email code and gets tokens", async () => {
    const reg = await fetch(base + "/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }),
    });
    expect(reg.status).toBe(201);
    const { client_id } = await reg.json();
    tokens = await oauthLogin(client_id, "https://claude.ai/api/mcp/auth_callback", "founder@shop.test");
    expect(tokens.access_token).toMatch(/^wat_/);
  });

  it("lists tools with annotations and calls workspace_get", async () => {
    const client = await mcp(tokens.access_token);
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(expect.arrayContaining(["waba://cookbook/campaigns", "waba://cookbook/number-health"]));
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(expect.arrayContaining(["cookbook_campaigns", "cookbook_re_engagement"]));
    const pr = await client.getPrompt({ name: "cookbook_campaigns", arguments: { details: "Diwali offer to repeat buyers" } });
    expect((pr.messages[0]!.content as { text: string }).text).toContain("Diwali offer to repeat buyers");
    const names = tools.map((x) => x.name);
    for (const n of ["onboarding_start", "message_send", "template_create", "webhook_create", "webhook_replay", "events_poll"]) expect(names).toContain(n);
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), openWorldHint: expect.any(Boolean) });
      expect(tool.title ?? tool.annotations?.title, tool.name).toBeTruthy();
    }
    expect(tools.find((x) => x.name === "message_send")!.annotations!.destructiveHint).toBe(true);
    const r = await client.callTool({ name: "workspace_get", arguments: {} });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as any).credential.signed_in_as).toBe("founder@shop.test");
    expect((r.structuredContent as any).next).toMatch(/setup_profile_set/);
    await client.close();
  });

  it("returns agent-readable errors with hints", async () => {
    const client = await mcp(tokens.access_token);
    const r = await client.callTool({ name: "message_send", arguments: { to: "+14155550123", message: { type: "text", text: "hi" } } });
    expect(r.isError).toBe(true);
    expect((r.structuredContent as any).error).toMatchObject({ code: "no_numbers", hint: expect.stringMatching(/onboarding_start/) });
    await client.close();
  });

  it("limits a grant to the person's current role", async () => {
    const setRole = (role: "owner" | "member") => t.ctx.db.execute(sql`update workspace_members set role = ${role} where user_id = (select id from users where email = 'founder@shop.test')`);
    await setRole("member");
    try {
      const client = await mcp(tokens.access_token);
      expect((await client.callTool({ name: "workspace_get", arguments: {} })).isError).toBeFalsy();
      const w = await client.callTool({ name: "webhook_create", arguments: { url: "https://example.test/hook" } });
      expect(w.isError).toBe(true);
      expect(JSON.stringify(w.structuredContent)).toMatch(/scope/i);
      await client.close();
    } finally {
      await setRole("owner");
    }
  });

  it("creates an onboarding link that renders the Embedded Signup page", async () => {
    const client = await mcp(tokens.access_token);
    const r = await client.callTool({ name: "onboarding_start", arguments: { mode: "coexistence" } });
    const url = (r.structuredContent as any).url as string;
    const page = await (await fetch(url)).text();
    expect(page).toContain("connect.facebook.net");
    expect(page).toContain("whatsapp_business_app_onboarding");
    expect(page).toContain('"cfg2"'); // coexistence config id
    await client.close();
  });

  it("rotates refresh tokens and detects reuse", async () => {
    const regRes = await fetch(base + "/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Codex", redirect_uris: ["http://127.0.0.1:4567/callback"], token_endpoint_auth_method: "none" }),
    });
    const { client_id } = await regRes.json();
    const tk = await oauthLogin(client_id, "http://127.0.0.1:4567/callback", "founder@shop.test");
    const refresh = (rt: string) =>
      fetch(base + "/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ grant_type: "refresh_token", refresh_token: rt, client_id }) });
    const r1 = await refresh(tk.refresh_token);
    expect(r1.status).toBe(200);
    const t1 = await r1.json();
    const reuse = await refresh(tk.refresh_token);
    expect(reuse.status).toBe(400);
    expect((await reuse.json()).error).toBe("invalid_grant");
    // Reuse revoked the whole family, including the newest token.
    expect((await refresh(t1.refresh_token)).status).toBe(400);
  });

  it("accepts CIMD clients (client_id is a metadata URL)", async () => {
    const cid = "https://client.example/oauth/client.json";
    t.setReceiver((url) =>
      url === cid ? Response.json({ client_id: cid, client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"] }) : new Response("ok"),
    );
    const tk = await oauthLogin(cid, "https://chatgpt.com/connector_platform_oauth_redirect", "second@shop.test");
    const client = await mcp(tk.access_token);
    const r = await client.callTool({ name: "workspace_get", arguments: {} });
    expect((r.structuredContent as any).credential.signed_in_as).toBe("second@shop.test");
    await client.close();
  });
});

describe("headless signup + API keys", () => {
  it("an agent signs up over the public signup MCP and uses the API key", async () => {
    const pub = new Client({ name: "agent", version: "1" });
    await pub.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp/signup")));
    const s = await pub.callTool({ name: "signup_start", arguments: { email: "bot@agency.test", company_name: "Agency" } });
    const challenge_id = (s.structuredContent as any).challenge_id;
    const v = await pub.callTool({ name: "signup_verify", arguments: { challenge_id, code: lastCode() } });
    const key = (v.structuredContent as any).api_key as string;
    expect(key).toMatch(/^wk_live_/);
    await pub.close();

    const client = await mcp(key);
    const r = await client.callTool({ name: "webhook_create", arguments: { url: "https://hooks.agency.test/wa", event_types: ["message.*"] } });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as any).secret).toMatch(/^whsec_/);
    await client.close();

    const bad = await mcp("wk_live_nope").catch((e) => e);
    expect(bad).toBeInstanceOf(Error);
  });
});

describe("Meta webhook endpoint", () => {
  it("answers the verification challenge and rejects bad signatures", async () => {
    const ok = await fetch(base + "/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42");
    expect(await ok.text()).toBe("42");
    expect((await fetch(base + "/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42")).status).toBe(403);
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const bad = await fetch(base + "/webhooks/meta", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=00" }, body });
    expect(bad.status).toBe(401);
    const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
    const good = await fetch(base + "/webhooks/meta", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body });
    expect(good.status).toBe(200);
  });
});
