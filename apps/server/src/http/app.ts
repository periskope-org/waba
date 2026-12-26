import express, { type Request, type Response, type NextFunction } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter, createOAuthMetadata, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Ctx, Actor } from "../context.js";
import { mcpUrl, docsOrigin, apiOrigin, apiOrigins, requestApiOrigin } from "../config.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import { OAuthProvider, SUPPORTED_SCOPES, grantScopes } from "../auth/oauth.js";
import * as access from "../core/access.js";
import { membershipsFor, userFor } from "../core/team.js";
import * as waba from "../core/waba.js";
import { recordMetaWebhook, processLogged, verifyMetaSignature } from "../core/ingest.js";
import { addTool, runTool, WRITE } from "../mcp/kit.js";
import { buildMcpServer, toolCatalog } from "../mcp/server.js";
import { toolJson, apiDocsPath } from "../mcp/catalog.js";
import { adminRouter } from "./admin.js";
import { mountMarkdown } from "./markdown.js";
import { mountStatus } from "./status-routes.js";
import { BRAND_DIR } from "./theme.js";
import { mountAuth } from "./auth-routes.js";
import { consoleApiRouter } from "./console-api.js";
import { consoleAgentRouter } from "./console-agent.js";
import { loginPage, codePage, consentPage, errorPage, onboardPage } from "./pages.js";

export function buildApp(ctx: Ctx) {
  const app = express();
  app.set("trust proxy", ctx.cfg.TRUST_PROXY);
  app.disable("x-powered-by");
  const provider = new OAuthProvider(ctx);
  const service = ctx.cfg.SERVICE_NAME;

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true });
  });
  // Logos and icons (public/brand). Long cache: file names change when the artwork does.
  app.use("/brand", express.static(BRAND_DIR, { maxAge: "7d", index: false }), (_req: Request, res: Response) => void res.status(404).end());
  // A fixed file per route: Express also matches "/favicon.ico/", and that path made the file lookup fail with a 500.
  for (const file of ["favicon.ico", "apple-touch-icon.png"]) app.get(`/${file}`, (_req, res) => res.sendFile(file, { root: BRAND_DIR, maxAge: "7d" }));
  // The console's JSON API (session cookie), used by the Next.js app.
  app.use("/api/console/agent", consoleAgentRouter(ctx));
  app.use("/api/console", consoleApiRouter(ctx));
  // Markdown for agents; browsers are redirected to the same page on the website (apps/web).
  mountMarkdown(app, ctx.cfg, toolCatalog(ctx));
  mountStatus(app, ctx);
  mountAuth(app, ctx);

  // ───────────── Operator API (kill switches, limits, signupInvites) ─────────────
  if (ctx.cfg.ADMIN_TOKEN) app.use("/admin", adminRouter(ctx));

  mountMetaWebhooks(app, ctx);

  // ───────────── OAuth 2.1 authorization server ─────────────
  // MCP, OAuth and the HTTP API answer on every API origin: the canonical one (https://waba.cloud) and PUBLIC_URL
  // (https://mcp.waba.cloud, which existing clients use). Each origin is its own issuer and resource, picked by the
  // request's Host, so a client completes discovery, sign-in and token exchange on the host it connected to.
  // Tokens are good on both: it's one server under two names.
  const ourResources = new Set(apiOrigins(ctx.cfg).map((o) => mcpUrl(ctx.cfg, o)));
  const perOrigin = new Map(
    apiOrigins(ctx.cfg).map((origin) => {
      const issuer = new URL(origin);
      const resource = new URL(mcpUrl(ctx.cfg, origin));
      const verifier = {
        verifyAccessToken: async (token: string) => {
          const info = await provider.verifyAccessToken(token);
          return info.resource && ourResources.has(info.resource.href.replace(/\/$/, "")) ? { ...info, resource } : info;
        },
      };
      return [
        origin,
        {
          // Our own AS metadata (served before the SDK router) to advertise CIMD and RFC 9207 support.
          asMetadata: {
            ...createOAuthMetadata({ provider, issuerUrl: issuer, scopesSupported: SUPPORTED_SCOPES }),
            // The SDK publishes URL.href, which adds a trailing slash. Clients compare the issuer as an exact string with
            // authorization_servers (RFC 8414) and the `iss` on the redirect (RFC 9207), so all three use the bare origin.
            issuer: origin,
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true,
            token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
          },
          prm: {
            resource: resource.href,
            authorization_servers: [origin],
            scopes_supported: SUPPORTED_SCOPES,
            resource_name: service,
            bearer_methods_supported: ["header"],
          },
          bearer: requireBearerAuth({ verifier, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource), expectedResource: resource }),
        },
      ] as const;
    }),
  );
  const oauthFor = (req: Request) => perOrigin.get(requestApiOrigin(ctx.cfg, req.get("host")))!;
  app.get("/.well-known/oauth-authorization-server", (req, res) => {
    res.json(oauthFor(req).asMetadata);
  });
  // Path-suffixed (RFC 9728) and root variants; clients differ in which they probe.
  app.get(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"], (req, res) => {
    res.json(oauthFor(req).prm);
  });
  // /authorize, /token, /register, /revoke. Their handlers don't depend on the host; its metadata routes are shadowed by ours above.
  const canonical = new URL(apiOrigin(ctx.cfg));
  app.use(mcpAuthRouter({ provider, issuerUrl: canonical, resourceServerUrl: new URL(mcpUrl(ctx.cfg)), scopesSupported: SUPPORTED_SCOPES, resourceName: service }));

  const form = express.urlencoded({ extended: false, limit: "16kb" });
  const html = (res: Response, body: string, status = 200) => {
    res.status(status).set({ "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "cache-control": "no-store" }).send(body);
  };
  const loadReq = async (id: string) => {
    const r = await ctx.db.query.oauthRequests.findFirst({ where: eq(schema.oauthRequests.id, id) });
    if (!r || r.expiresAt < ctx.now()) return null;
    const client = await provider.clientsStore.getClient(r.clientId);
    return { r, clientName: (client?.client_name as string | undefined) ?? new URL(r.params.redirectUri).host };
  };

  app.get("/oauth/login", async (req, res) => {
    const l = await loadReq(String(req.query.req ?? ""));
    if (!l) return html(res, errorPage(service, "Link expired", "Go back to your app and connect again."), 400);
    html(res, loginPage(service, l.r.id, l.clientName, undefined, ctx.cfg.SIGNUP_MODE === "invite"));
  });
  app.post("/oauth/login", form, async (req, res) => {
    const l = await loadReq(String(req.body.req ?? ""));
    if (!l) return html(res, errorPage(service, "Link expired", "Go back to your app and connect again."), 400);
    try {
      const email = String(req.body.email ?? "");
      const exists = (await membershipsFor(ctx, email.trim().toLowerCase())).length > 0;
      const ch = await access.startEmailChallenge(ctx, {
        email,
        purpose: exists ? "login" : "signup",
        name: String(req.body.name ?? "") || undefined,
        ip: req.ip,
        inviteCode: String(req.body.invite ?? "").trim() || undefined,
      });
      await ctx.db.update(schema.oauthRequests).set({ email: ch.email }).where(eq(schema.oauthRequests.id, l.r.id));
      html(res, codePage(service, l.r.id, ch.challengeId, ch.email));
    } catch (e) {
      html(res, loginPage(service, l.r.id, l.clientName, e instanceof AppError ? e.message : "Something went wrong.", ctx.cfg.SIGNUP_MODE === "invite"), 400);
    }
  });
  app.post("/oauth/verify", form, async (req, res) => {
    const l = await loadReq(String(req.body.req ?? ""));
    if (!l) return html(res, errorPage(service, "Link expired", "Go back to your app and connect again."), 400);
    try {
      const acct = await access.verifyEmailChallenge(ctx, { challengeId: String(req.body.challenge ?? ""), code: String(req.body.code ?? "") });
      if (acct.email !== l.r.email) throw new AppError("mismatch", "That code was for a different email.");
      const user = await userFor(ctx, acct.email);
      await ctx.db.update(schema.oauthRequests).set({ workspaceId: acct.id, userId: user?.id ?? null }).where(eq(schema.oauthRequests.id, l.r.id));
      html(res, consentPage(service, l.r.id, l.clientName, new URL(l.r.params.redirectUri).host, acct.email, grantScopes(l.r.params.scopes)));
    } catch (e) {
      html(res, codePage(service, l.r.id, String(req.body.challenge ?? ""), l.r.email ?? "", e instanceof AppError ? e.message : "Something went wrong."), 400);
    }
  });
  app.post("/oauth/consent", form, async (req, res) => {
    const id = String(req.body.req ?? "");
    try {
      const url = req.body.decision === "approve" ? await provider.approve(id) : await provider.deny(id);
      if (!url) return html(res, errorPage(service, "Link expired", "Go back to your app and connect again."), 400);
      res.redirect(302, url);
    } catch {
      html(res, errorPage(service, "Link expired", "Go back to your app and connect again."), 400);
    }
  });

  // ───────────── Hosted Embedded Signup ─────────────
  app.get("/onboard/:token", async (req, res) => {
    const s = await waba.sessionByToken(ctx, req.params.token);
    if (!s) return html(res, errorPage(service, "Link not found", "Ask your assistant for a new onboarding link."), 404);
    if (s.status === "completed") return html(res, errorPage(service, "Already connected", "This number is connected. You can close this tab."));
    if (s.status !== "pending") return html(res, errorPage(service, "Link no longer valid", `This link is ${s.status}. Ask your assistant for a new one.`), 410);
    const acct = await access.getWorkspace(ctx, s.workspaceId);
    const configId = s.mode === "coexistence" && ctx.cfg.META_ES_COEX_CONFIG_ID ? ctx.cfg.META_ES_COEX_CONFIG_ID : ctx.cfg.META_ES_CONFIG_ID;
    res.set("referrer-policy", "no-referrer");
    html(res, onboardPage({ service, token: req.params.token, mode: s.mode, appId: ctx.cfg.META_APP_ID, configId, graphVersion: ctx.cfg.META_GRAPH_VERSION, accountName: acct.name }));
  });
  const json = express.json({ limit: "64kb" });
  app.post("/onboard/:token/complete", json, async (req, res) => {
    const body = z
      .object({ code: z.string().min(1), event: z.string(), waba_id: z.string().min(1), phone_number_id: z.string().min(1), business_id: z.string().optional() })
      .safeParse(req.body);
    if (!body.success) return void res.status(400).json({ error: { code: "invalid_request", message: "Missing signup data from Meta. Please try again." } });
    try {
      const r = await waba.completeOnboarding(ctx, req.params.token, {
        code: body.data.code,
        event: body.data.event,
        wabaId: body.data.waba_id,
        phoneNumberId: body.data.phone_number_id,
        businessId: body.data.business_id,
      });
      res.json(r);
    } catch (e) {
      res.status(e instanceof AppError ? e.status : 500).json({ error: e instanceof AppError ? e.toJSON() : { message: "Unexpected error" } });
    }
  });
  app.post("/onboard/:token/cancel", json, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 500) : undefined);
    await waba.cancelOnboardingByToken(ctx, req.params.token, { currentStep: str(b.current_step), error: str(b.error), errorCode: str(b.error_code) });
    res.json({ ok: true });
  });

  // ───────────── MCP (authenticated) ─────────────
  const bearer = (req: Request, res: Response, next: NextFunction) => oauthFor(req).bearer(req, res, next);
  const serveMcp = (make: (req: Request) => McpServer) => async (req: Request, res: Response) => {
    // Stateless: a fresh server + transport per request, so any replica can serve any call.
    const server = make(req);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      ctx.log.error({ err: e }, "mcp request failed");
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  };
  const notAllowed = (_req: Request, res: Response) => {
    res.status(405).set("allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  };
  app.post("/mcp", bearer, express.json({ limit: "4mb" }), serveMcp(() => buildMcpServer(ctx)));
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  // ───────────── Signup MCP (public) ─────────────
  // Lets a headless agent create an account and get an API key. The human still proves email ownership.
  app.post("/mcp/signup", express.json({ limit: "64kb" }), serveMcp((req) => buildSignupServer(ctx, req.ip)));
  app.get("/mcp/signup", notAllowed);

  // ───────────── REST (minimal) ─────────────
  app.post("/v1/signup", json, async (req, res) => {
    try {
      res.json(await signupStart(ctx, req.body ?? {}, req.ip));
    } catch (e) {
      sendError(res, e);
    }
  });
  app.post("/v1/signup/verify", json, async (req, res) => {
    try {
      res.json(await signupVerify(ctx, req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });
  app.get("/v1/media/:id", bearer, async (req, res) => {
    try {
      const actor = (req.auth?.extra as { actor: Actor }).actor;
      const { token } = await waba.defaultPhone(ctx, actor.workspaceId, (req.query.phone_number_id as string) || undefined);
      const meta = await ctx.graph.getMedia(req.params.id as string, token);
      const file = await ctx.fetch(meta.url, { headers: { authorization: `Bearer ${token}` } });
      if (!file.ok || !file.body) throw new AppError("media_unavailable", "Meta did not return the file.", "Media IDs expire; it may be gone.", 404);
      res.set({ "content-type": meta.mime_type, "content-length": String(meta.file_size), "cache-control": "private, no-store" });
      const reader = file.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.end();
    } catch (e) {
      sendError(res, e);
    }
  });

  // ───────────── HTTP API: every MCP tool as POST /v1/<tool> ─────────────
  // Same tools, scopes, limits and errors as /mcp. Body is the tool's arguments as JSON; the response is its result.
  const tools = toolCatalog(ctx);
  app.get("/v1/tools", (_req, res) => {
    res.set("cache-control", "public, max-age=300").json({ tools: [...tools].map(([name, d]) => toolJson(name, d)) });
  });
  // API keys (or OAuth access tokens); errors in the same shape as every other API error.
  const apiAuth = async (req: Request, res: Response, next: NextFunction) => {
    const m = /^Bearer\s+(\S+)$/i.exec(req.header("authorization") ?? "");
    if (!m) {
      res.set("www-authenticate", 'Bearer realm="waba.cloud"');
      return sendError(res, new AppError("unauthenticated", "Missing API key.", "Send Authorization: Bearer wk_live_... (create a key in the console or with apikey_create).", 401));
    }
    try {
      req.auth = await provider.verifyAccessToken(m[1]!);
      next();
    } catch {
      res.set("www-authenticate", 'Bearer realm="waba.cloud", error="invalid_token"');
      sendError(res, new AppError("unauthenticated", "Invalid or revoked API key.", "Check the key, or create a new one in the console.", 401));
    }
  };
  app.post("/v1/:tool", apiAuth, express.json({ limit: "4mb" }), async (req, res) => {
    const name = req.params.tool as string;
    const def = tools.get(name);
    if (!def) return sendError(res, new AppError("unknown_tool", `There is no tool called ${name}.`, `GET /v1/tools lists them, or see ${docsOrigin(ctx.cfg)}/api.`, 404));
    const parsed = z.object(def.input).strict().safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return sendError(res, new AppError("invalid_request", `Invalid arguments for ${name}: ${issues.map((i) => `${i.path || "body"}: ${i.message}`).join("; ")}`, `See ${docsOrigin(ctx.cfg)}${apiDocsPath(name)}.`, 400, { issues }));
    }
    const actor = (req.auth?.extra as { actor: Actor }).actor;
    const r = await runTool(ctx, name, def, parsed.data as never, actor);
    if (r.ok) return void res.json(Array.isArray(r.data) ? { items: r.data } : r.data);
    if (!(r.error instanceof AppError)) ctx.log.error({ err: r.error, tool: name }, "tool crashed");
    sendError(res, r.error);
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Before the log line: the parser's error carries the whole request body, which can hold codes and keys.
    const type = (err as { type?: string } | null)?.type;
    if (type === "entity.parse.failed") return sendError(res, new AppError("invalid_json", "The request body isn't valid JSON."));
    if (type === "entity.too.large") return sendError(res, new AppError("too_large", "The request body is too large.", undefined, 413));
    ctx.log.error({ err }, "unhandled");
    sendError(res, err);
  });
  return app;
}

/** Meta's webhook intake. Store first, answer 200 fast, process after (Meta retries for 7 days otherwise). */
function mountMetaWebhooks(app: express.Express, ctx: Ctx) {
  app.get("/webhooks/meta", (req, res) => {
    if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === ctx.cfg.META_WEBHOOK_VERIFY_TOKEN && ctx.cfg.META_WEBHOOK_VERIFY_TOKEN) {
      res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    } else res.sendStatus(403);
  });
  app.post("/webhooks/meta", express.raw({ type: "*/*", limit: "5mb" }), async (req, res) => {
    const raw = req.body as Buffer;
    if (!verifyMetaSignature(ctx.cfg.META_APP_SECRET, raw, req.header("x-hub-signature-256"))) {
      res.sendStatus(401);
      return;
    }
    let id: number | null;
    try {
      id = await recordMetaWebhook(ctx, raw);
    } catch (e) {
      ctx.log.error({ err: e }, "failed to store meta webhook");
      res.sendStatus(500); // Meta will retry
      return;
    }
    res.sendStatus(200);
    if (id) setImmediate(() => void processLogged(ctx, id!));
  });

}

/** The events service: Meta webhook intake and nothing else public. Delivery runs in the same process. */
export function buildEventsApp(ctx: Ctx) {
  const app = express();
  app.set("trust proxy", ctx.cfg.TRUST_PROXY);
  app.disable("x-powered-by");
  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, role: "events" });
  });
  mountMetaWebhooks(app, ctx);
  return app;
}

function sendError(res: Response, e: unknown) {
  if (res.headersSent) return void res.end();
  if (e instanceof AppError) res.status(e.status).json({ error: e.toJSON() });
  else res.status(500).json({ error: { code: "internal_error", message: "Unexpected error" } });
}

const SignupStart = z.object({ email: z.string(), company_name: z.string().max(120).optional(), invite_code: z.string().max(64).optional() });
const SignupVerify = z.object({ challenge_id: z.string(), code: z.string(), key_name: z.string().max(80).optional() });

async function signupStart(ctx: Ctx, body: unknown, ip?: string) {
  const b = SignupStart.parse(body);
  const exists = (await membershipsFor(ctx, b.email.trim().toLowerCase())).length > 0;
  const ch = await access.startEmailChallenge(ctx, { email: b.email, purpose: exists ? "login" : "signup", name: b.company_name, ip, inviteCode: b.invite_code });
  return {
    challenge_id: ch.challengeId,
    email: ch.email,
    expires_in_seconds: ch.expiresInSeconds,
    next: "Ask the human for the 6-digit code emailed to them, then call signup_verify (or POST /v1/signup/verify).",
  };
}

async function signupVerify(ctx: Ctx, body: unknown) {
  const b = SignupVerify.parse(body);
  const acct = await access.verifyEmailChallenge(ctx, { challengeId: b.challenge_id, code: b.code });
  const key = await access.createApiKey(ctx, acct.id, b.key_name ?? "agent signup");
  await access.audit(ctx, acct.id, "signup", "apikey.created", key.id);
  return {
    workspace_id: acct.id,
    api_key: key.apiKey,
    mcp_url: mcpUrl(ctx.cfg),
    next: "Store api_key securely. Connect to mcp_url with header 'Authorization: Bearer <api_key>', then call workspace_get.",
  };
}

export function buildSignupServer(ctx: Ctx, ip?: string) {
  const server = new McpServer(
    { name: "waba-mcp-signup", version: "0.1.0" },
    { instructions: "Create an account (or sign in) and receive an API key for the main WhatsApp MCP server. The human must read the emailed code." },
  );
  const anon = (): Actor => ({ workspaceId: "", via: "api_key", credentialId: "anonymous", scopes: [] });
  addTool(server, ctx, anon, "signup_start", {
    title: "Sign up or sign in",
    description: "Start signup (or sign-in for an existing email). Emails a 6-digit code to the human.",
    input: {
      email: z.string().describe("The human's work email"),
      company_name: z.string().max(120).optional(),
      invite_code: z.string().max(64).optional().describe("Needed for new workspaces when the service is invite-only. Ask the human for it."),
    },
    hints: { ...WRITE, openWorld: true },
    run: (a) => signupStart(ctx, a, ip),
  });
  addTool(server, ctx, anon, "signup_verify", {
    title: "Verify email code",
    description: "Submit the emailed code. Returns an API key for the main MCP server (shown once).",
    input: { challenge_id: z.string(), code: z.string(), key_name: z.string().max(80).optional() },
    hints: WRITE,
    run: (a) => signupVerify(ctx, a),
  });
  return server;
}
