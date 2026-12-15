/**
 * Two hosts, one server: PUBLIC_API_URL is the canonical origin for MCP, OAuth and the HTTP API (waba.cloud), and
 * PUBLIC_URL stays an alias (mcp.waba.cloud). Here localhost plays waba.cloud and 127.0.0.1 plays mcp.waba.cloud.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { sql } from "drizzle-orm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { makeCtx, makeWorkspace } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import * as access from "../src/core/access.js";
import { apiOrigins, mcpUrl, requestApiOrigin } from "../src/config.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let canonical: string; // "waba.cloud"
let alias: string; // "mcp.waba.cloud"

beforeAll(async () => {
  t = await makeCtx();
  let app: ReturnType<typeof buildApp> | undefined;
  server = createServer((req, res) => app!(req, res));
  await new Promise<void>((r) => server.listen(0, () => r()));
  const port = (server.address() as { port: number }).port;
  canonical = `http://localhost:${port}`;
  alias = `http://127.0.0.1:${port}`;
  t.ctx.cfg.PUBLIC_API_URL = canonical;
  t.ctx.cfg.PUBLIC_URL = alias;
  app = buildApp(t.ctx);
});
afterAll(async () => {
  server.close();
  await t.close();
});

const lastCode = () => t.mailer.sent.at(-1)!.subject.match(/(\d{6})/)![1]!;
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

/** The whole OAuth flow on one host, as an MCP client that discovered that host would run it. */
async function oauthOn(base: string, email: string) {
  const as = await (await fetch(base + "/.well-known/oauth-authorization-server")).json();
  const reg = await fetch(as.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }),
  });
  expect(reg.status).toBe(201);
  const { client_id } = await reg.json();
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const verifier = randomBytes(32).toString("base64url");
  const authUrl = new URL(as.authorization_endpoint);
  authUrl.search = form({
    response_type: "code",
    client_id,
    redirect_uri: redirectUri,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "s1",
    resource: base + "/mcp",
  });
  const a = await fetch(authUrl, { redirect: "manual" });
  expect(a.status).toBe(302);
  const loginUrl = new URL(a.headers.get("location")!, authUrl);
  expect(loginUrl.origin).toBe(base);
  const req = loginUrl.searchParams.get("req")!;
  const post = (path: string, body: Record<string, string>) =>
    fetch(base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form(body) });
  const codePage = await (await post("/oauth/login", { req, email, name: "Acme" })).text();
  const challenge = codePage.match(/name="challenge" value="([^"]+)"/)![1]!;
  await post("/oauth/verify", { req, challenge, code: lastCode() });
  const done = await post("/oauth/consent", { req, decision: "approve" });
  const back = new URL(done.headers.get("location")!);
  expect(back.searchParams.get("iss")).toBe(base); // RFC 9207: the issuer this client discovered
  const tok = await fetch(as.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({ grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: verifier, client_id, redirect_uri: redirectUri, resource: base + "/mcp" }),
  });
  expect(tok.status).toBe(200);
  return { client_id, ...((await tok.json()) as { access_token: string; refresh_token: string }) };
}

async function whoami(base: string, token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const r = await client.callTool({ name: "workspace_get", arguments: {} });
  await client.close();
  expect(r.isError).toBeFalsy();
  return (r.structuredContent as any).credential.signed_in_as as string;
}

describe("config", () => {
  it("matches a request's host to one of the API origins, else the canonical one", () => {
    const cfg = { ...t.ctx.cfg, PUBLIC_API_URL: "https://waba.cloud", PUBLIC_URL: "https://mcp.waba.cloud" };
    expect(apiOrigins(cfg)).toEqual(["https://waba.cloud", "https://mcp.waba.cloud"]);
    expect(mcpUrl(cfg)).toBe("https://waba.cloud/mcp");
    expect(requestApiOrigin(cfg, "mcp.waba.cloud")).toBe("https://mcp.waba.cloud");
    expect(requestApiOrigin(cfg, "WABA.cloud")).toBe("https://waba.cloud");
    expect(requestApiOrigin(cfg, "evil.example")).toBe("https://waba.cloud");
    expect(requestApiOrigin(cfg, undefined)).toBe("https://waba.cloud");
    // Without PUBLIC_API_URL, PUBLIC_URL is the only origin (self-hosting, development).
    expect(apiOrigins({ ...cfg, PUBLIC_API_URL: undefined })).toEqual(["https://mcp.waba.cloud"]);
  });
});

describe("discovery on both hosts", () => {
  for (const which of ["canonical", "alias"] as const) {
    it(`advertises the ${which} host on the ${which} host`, async () => {
      const base = which === "canonical" ? canonical : alias;
      const r = await fetch(base + "/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toContain(`resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);
      for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]) {
        expect(await (await fetch(base + path)).json()).toMatchObject({ resource: base + "/mcp", authorization_servers: [base] });
      }
      const as = await (await fetch(base + "/.well-known/oauth-authorization-server")).json();
      expect(as.issuer).toBe(base); // exact string: equals authorization_servers and the redirect's iss
      for (const k of ["authorization_endpoint", "token_endpoint", "registration_endpoint", "revocation_endpoint"]) expect(new URL(as[k]).origin, k).toBe(base);
    });
  }
});

describe("OAuth on both hosts", () => {
  it("completes sign-in on the canonical host, and the token works on both", async () => {
    const tk = await oauthOn(canonical, "new@shop.test");
    expect(await whoami(canonical, tk.access_token)).toBe("new@shop.test");
    expect(await whoami(alias, tk.access_token)).toBe("new@shop.test");
  });

  it("keeps working for a client on the alias host, including refresh", async () => {
    const tk = await oauthOn(alias, "existing@shop.test");
    expect(await whoami(alias, tk.access_token)).toBe("existing@shop.test");
    const r = await fetch(alias + "/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form({ grant_type: "refresh_token", refresh_token: tk.refresh_token, client_id: tk.client_id }),
    });
    expect(r.status).toBe(200);
    expect(await whoami(alias, (await r.json()).access_token)).toBe("existing@shop.test");
    expect(await whoami(canonical, tk.access_token)).toBe("existing@shop.test");
  });

  it("rejects a token issued for some other resource", async () => {
    const tk = await oauthOn(canonical, "other@shop.test");
    await t.ctx.db.execute(sql`update oauth_tokens set resource = 'https://elsewhere.example/mcp'`);
    const r = await fetch(canonical + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tk.access_token}` }, body: "{}" });
    expect(r.status).toBe(401);
  });
});

describe("HTTP API and docs", () => {
  it("serves /v1 on both hosts with an API key, and advertises the canonical host", async () => {
    const actor = await makeWorkspace(t.ctx, "keys@shop.test");
    const { apiKey } = await access.createApiKey(t.ctx, actor.workspaceId, "test");
    for (const base of [canonical, alias]) {
      const r = await fetch(base + "/v1/workspace_get", { method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: "{}" });
      expect(r.status, base).toBe(200);
      const client = new Client({ name: "k", version: "1" });
      await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${apiKey}` } } }));
      expect((await client.callTool({ name: "workspace_get", arguments: {} })).isError).toBeFalsy();
      await client.close();
    }
    const setup = await (await fetch(alias + "/setup.md")).text();
    expect(setup).toContain(`\`${canonical}/mcp\``);
    expect(setup).toContain(`${canonical}/mcp/signup`);
    const api = await (await fetch(alias + "/docs/api.md")).text();
    expect(api).toContain(`curl ${canonical}/v1/`);
    expect(api).toContain(`also answer at \`${alias}\``);
  });

  it("keeps Embedded Signup links on PUBLIC_URL, the host registered with Meta", async () => {
    const actor = await makeWorkspace(t.ctx, "onboard@shop.test");
    const { apiKey } = await access.createApiKey(t.ctx, actor.workspaceId, "test");
    const r = await fetch(canonical + "/v1/onboarding_start", { method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ mode: "cloud_api" }) });
    expect(r.status).toBe(200);
    expect(new URL((await r.json()).url).origin).toBe(alias);
  });
});
