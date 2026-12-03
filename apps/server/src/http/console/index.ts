/**
 * The web console: sign in (Google or an email code) and see what your agents are doing.
 * Agents do the work over MCP; the console shows numbers, logs, webhooks, API access, team and account,
 * and lets admins manage keys, webhooks and people.
 */
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { Ctx } from "../../context.js";
import { mcpUrl, siteOrigin } from "../../config.js";
import { schema } from "../../db/client.js";
import { AppError } from "../../lib/errors.js";
import * as access from "../../core/access.js";
import * as team from "../../core/team.js";
import * as sessions from "../../core/sessions.js";
import * as data from "../../core/console.js";
import * as webhooks from "../../core/webhooks.js";
import * as requestlog from "../../core/requestlog.js";
import { EVENT_TYPES } from "../../core/events.js";
import { safetySummary, ownerEmail } from "../../core/safety.js";
import * as setup from "../../core/setup.js";
import * as compliance from "../../core/compliance.js";
import * as bc from "../../core/broadcasts.js";
import * as quality from "../../core/quality.js";
import { googleEnabled, googleFinish, googleStart } from "../../auth/google.js";
import { consumeLoginLink } from "../../core/loginlinks.js";
import { buildMcpServer } from "../../mcp/server.js";
import { LOGOS } from "../logos.js";
import { sameOrigin } from "../console-api.js";
import {
  actionForm,
  ago,
  appLayout,
  authLayout,
  badge,
  copyable,
  csrfField,
  empty,
  esc,
  icon,
  json,
  pageHead,
  when,
  type Flash,
  type Tone,
  type Workspace,
} from "./ui.js";

type Role = team.Role;
interface AuthedReq extends Request<any> {
  user: sessions.WebUser;
  csrf: string;
}

const COOKIE = sessions.SESSION_COOKIE;
const GOOGLE_COOKIE = "wc_google";

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        /* ignore malformed */
      }
    }
  }
  return out;
}

const safeNext = (n: unknown) => (typeof n === "string" && /^\/app(\/[\w\-/?=&.%]*)?$/.test(n) ? n : "/app");

export function mountConsole(app: Express, ctx: Ctx) {
  const form = express.urlencoded({ extended: false, limit: "32kb" });
  const secure = ctx.cfg.PUBLIC_URL.startsWith("https://");
  const cookieOpts = (maxAgeMs: number) => ({ httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: maxAgeMs });
  const csrfFor = (sessionId: string) => createHmac("sha256", ctx.cfg.ENCRYPTION_KEY).update(`csrf:${sessionId}`).digest("base64url").slice(0, 32);
  const html = (res: Response, body: string, status = 200) =>
    res.status(status).set({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin" }).send(body);

  // The console lives on the site host (waba.cloud), not the MCP host.
  app.use(["/login", "/logout", "/app"], (req, res, next) => {
    if (req.hostname.startsWith("mcp.") && req.method === "GET") return res.redirect(302, `${siteOrigin(ctx.cfg)}${req.originalUrl}`);
    next();
  });

  // ─────────────────────────── Sign in ───────────────────────────

  const inviteOnly = ctx.cfg.SIGNUP_MODE === "invite";
  const loginForm = (o: { error?: string; email?: string; next?: string }) =>
    authLayout(
      "Log in",
      `<h1>Log in to waba.cloud</h1><p class="sub">New here? The same steps create your account.</p>
${
  googleEnabled(ctx)
    ? `<a class="btn full" href="/login/google?next=${encodeURIComponent(o.next ?? "/app")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6z"/><path fill="#34A853" d="M3.5 7.4 6.7 9.8C7.6 7.6 9.6 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 8.3 2.3 5.1 4.4 3.5 7.4z" opacity=".001"/></svg>Continue with Google</a>
<div class="or">or</div>`
    : ""
}
<form method="post" action="/login/email"><input type="hidden" name="next" value="${esc(o.next ?? "/app")}">
<label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required ${googleEnabled(ctx) ? "" : "autofocus"} value="${esc(o.email ?? "")}" placeholder="you@company.com"></label>
${inviteOnly ? `<label class="field"><span>Invite code <small>(new workspaces only)</small></span><input name="invite" autocomplete="off"></label>` : ""}
<button class="btn solid full">Email me a code</button>${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}</form>`,
    );
  const codeForm = (o: { challenge: string; email: string; next: string; error?: string }) =>
    authLayout(
      "Enter code",
      `<h1>Check your email</h1><p class="sub">We sent a 6-digit code to <b>${esc(o.email)}</b>. It expires in 15 minutes.</p>
<form method="post" action="/login/code"><input type="hidden" name="challenge" value="${esc(o.challenge)}"><input type="hidden" name="email" value="${esc(o.email)}"><input type="hidden" name="next" value="${esc(o.next)}">
<label class="field"><span>Code</span><input class="otp" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus></label>
<button class="btn solid full">Continue</button>${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}</form>
<p class="fine" style="margin-top:14px"><a href="/login">Use a different email</a></p>`,
    );

  const startSession = async (req: Request, res: Response, email: string, workspaceId: string, via: "email" | "google" | "link", next: string) => {
    const token = await sessions.createSession(ctx, { email, workspaceId, via, ip: req.ip, userAgent: req.get("user-agent") });
    res.cookie(COOKIE, token, cookieOpts(sessions.SESSION_TTL_MS));
    res.redirect(303, safeNext(next));
  };

  app.get("/login", async (req, res) => {
    const u = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    if (u) return res.redirect(302, safeNext(req.query.next));
    html(res, loginForm({ next: safeNext(req.query.next), error: typeof req.query.error === "string" ? req.query.error.slice(0, 200) : undefined }));
  });
  app.get("/login.md", (_req, res) => res.redirect(301, "/setup.md"));

  // ── Sign-in links from an agent (console_login_link). GET shows a page that signs in with a POST,
  // so link scanners can't use the link up; with JavaScript on, it continues by itself.
  app.get("/login/link/:token", (req, res) => {
    const token = String(req.params.token).slice(0, 200);
    res.set("referrer-policy", "no-referrer").set("cache-control", "no-store");
    html(
      res,
      authLayout(
        "Signing you in",
        `<h1>Signing you in…</h1><p class="sub">Your AI agent sent you a link to the waba.cloud console.</p>
<form id="lf" method="post" action="/login/link"><input type="hidden" name="token" value="${esc(token)}"><button class="btn solid full">Continue to the console</button></form>
<script>document.getElementById('lf').submit()</script>`,
      ),
    );
  });
  app.post("/login/link", form, async (req, res) => {
    res.set("cache-control", "no-store");
    try {
      const l = await consumeLoginLink(ctx, String(req.body.token ?? ""));
      await startSession(req, res, l.email, l.workspaceId, "link", "/app");
    } catch (e) {
      res.redirect(303, `/login?error=${encodeURIComponent(e instanceof AppError ? e.message : "That link didn't work. Sign in with your email.")}`);
    }
  });

  // ── JSON sign-in for the overlay on the website. Same checks as the forms; same-origin only
  // (x-forwarded-host counts, so the Next app can proxy these).
  const jsonBody = express.json({ limit: "8kb" });
  const jsonErr = (res: Response, e: unknown) =>
    res.status(e instanceof AppError ? e.status : 500).json({ error: e instanceof AppError ? e.toJSON() : { code: "internal_error", message: "Something went wrong. Try again." } });
  app.get("/login/state.json", async (req, res) => {
    res.set("cache-control", "no-store");
    const u = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    res.json({ signed_in: !!u, google: googleEnabled(ctx), invite_only: ctx.cfg.SIGNUP_MODE === "invite" });
  });
  app.post("/login/email.json", jsonBody, async (req, res) => {
    if (!sameOrigin(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Cross-site request." } });
    try {
      const b = req.body ?? {};
      const ch = await access.startEmailChallenge(ctx, { email: String(b.email ?? ""), purpose: "login", ip: req.ip, inviteCode: String(b.invite ?? "").trim() || undefined });
      res.json({ challenge: ch.challengeId, email: ch.email, expires_in_seconds: ch.expiresInSeconds });
    } catch (e) {
      jsonErr(res, e);
    }
  });
  app.post("/login/code.json", jsonBody, async (req, res) => {
    if (!sameOrigin(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Cross-site request." } });
    try {
      const challenge = String(req.body?.challenge ?? "");
      const acct = await access.verifyEmailChallenge(ctx, { challengeId: challenge, code: String(req.body?.code ?? "") });
      const ch = await ctx.db.query.loginCodes.findFirst({ where: eq(schema.loginCodes.id, challenge) });
      const token = await sessions.createSession(ctx, { email: ch!.email, workspaceId: acct.id, via: "email", ip: req.ip, userAgent: req.get("user-agent") });
      res.cookie(COOKIE, token, cookieOpts(sessions.SESSION_TTL_MS));
      res.json({ next: "/app" });
    } catch (e) {
      jsonErr(res, e);
    }
  });

  app.post("/login/email", form, async (req, res) => {
    const next = safeNext(req.body.next);
    const email = String(req.body.email ?? "");
    try {
      const ch = await access.startEmailChallenge(ctx, { email, purpose: "login", ip: req.ip, inviteCode: String(req.body.invite ?? "").trim() || undefined });
      html(res, codeForm({ challenge: ch.challengeId, email: ch.email, next }));
    } catch (e) {
      html(res, loginForm({ email, next, error: e instanceof AppError ? e.message : "Something went wrong. Try again." }), 400);
    }
  });

  app.post("/login/code", form, async (req, res) => {
    const next = safeNext(req.body.next);
    const challenge = String(req.body.challenge ?? "");
    const email = String(req.body.email ?? "");
    try {
      const acct = await access.verifyEmailChallenge(ctx, { challengeId: challenge, code: String(req.body.code ?? "") });
      // verifyEmailChallenge resolves the account by the challenge's own email; the hidden field is display only.
      const ch = await ctx.db.query.loginCodes.findFirst({ where: eq(schema.loginCodes.id, challenge) });
      await startSession(req, res, ch!.email, acct.id, "email", next);
    } catch (e) {
      html(res, codeForm({ challenge, email, next, error: e instanceof AppError ? e.message : "Something went wrong. Try again." }), 400);
    }
  });

  app.get("/login/google", (req, res) => {
    if (!googleEnabled(ctx)) return res.redirect(302, "/login");
    const { url, cookie } = googleStart(ctx, safeNext(req.query.next));
    res.cookie(GOOGLE_COOKIE, cookie, { ...cookieOpts(10 * 60_000), path: "/login/google" });
    res.redirect(302, url);
  });

  app.get("/login/google/callback", async (req, res) => {
    const saved = cookies(req)[GOOGLE_COOKIE];
    res.clearCookie(GOOGLE_COOKIE, { path: "/login/google" });
    try {
      const g = await googleFinish(ctx, { code: q(req.query.code), state: q(req.query.state), error: q(req.query.error) }, saved);
      const acct = await team.resolveWorkspace(ctx, g.email, { name: undefined, via: "google" });
      await startSession(req, res, g.email, acct.id, "google", g.next);
    } catch (e) {
      res.redirect(303, `/login?error=${encodeURIComponent(e instanceof AppError ? e.message : "Google sign-in failed. Try again, or use an email code.")}`);
    }
  });

  // ─────────────────────────── Session guard ───────────────────────────

  const requireUser = async (req: Request, res: Response, next: NextFunction) => {
    const user = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    if (!user) {
      if (req.method === "GET") return res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`);
      return res.status(401).send("Signed out. Reload the page.");
    }
    (req as AuthedReq).user = user;
    (req as AuthedReq).csrf = csrfFor(user.sessionId);
    if (req.method === "POST") {
      const origin = req.get("origin");
      const sent = String(req.body?._csrf ?? "");
      const want = (req as AuthedReq).csrf;
      const ok = sent.length === want.length && timingSafeEqual(Buffer.from(sent), Buffer.from(want));
      const host = req.get("host");
      if (!ok || (origin && host && new URL(origin).host !== host)) return res.status(403).send("This form expired. Go back and reload the page.");
    }
    next();
  };

  app.post("/logout", form, requireUser, async (req, res) => {
    const r = req as AuthedReq;
    await sessions.endSession(ctx, r.user.userId, r.user.sessionId);
    res.clearCookie(COOKIE, { path: "/" });
    res.redirect(303, "/login");
  });

  const workspacesOf = async (email: string): Promise<Workspace[]> =>
    (await team.membershipsFor(ctx, email)).filter((r) => r.a.status === "active").map((r) => ({ id: r.a.id, name: r.a.name, role: r.m.role }));

  const page = async (req: Request, res: Response, o: { title: string; active: string; body: string; flash?: Flash; scripts?: string; status?: number }) => {
    const r = req as AuthedReq;
    html(res, appLayout({ ...o, user: r.user, csrf: r.csrf, workspaces: await workspacesOf(r.user.email) }), o.status);
  };
  const canManage = (role: Role) => role === "owner" || role === "admin";
  const adminOnly = (req: Request) => {
    if (!canManage((req as AuthedReq).user.role)) throw new AppError("forbidden", "Only owners and admins can do that.", undefined, 403);
  };
  const actorOf = (req: Request) => `web:${(req as AuthedReq).user.email}`;

  const r = express.Router();
  r.use(form, requireUser);

  r.post("/switch", async (req, res) => {
    await sessions.switchWorkspace(ctx, (req as AuthedReq).user, String(req.body.account ?? ""));
    res.redirect(303, "/app");
  });

  // ─────────────────────────── Home ───────────────────────────

  r.get("/", async (req, res) => {
    const u = (req as AuthedReq).user;
    const [nums, eps, safety, st, warns] = await Promise.all([
      data.numbersOverview(ctx, u.workspaceId),
      data.webhookHealth(ctx, u.workspaceId),
      safetySummary(ctx, u.workspaceId),
      setup.setupStatus(ctx, u.workspaceId),
      quality.qualityWarnings(ctx, u.workspaceId),
    ]);
    const now = ctx.now();
    const totals = nums.reduce((t, n) => ({ sent: t.sent + n.sent24h, recv: t.recv + n.received24h, failed: t.failed + n.failed24h }), { sent: 0, recv: 0, failed: 0 });
    const failingEps = eps.filter((e) => e.status !== "active" || e.consecutiveFailures > 0);
    const restr = Object.entries(safety.restrictions ?? {});

    const alerts = [
      ...restr.map(([scope, v]) => `<div class="alert bad">${icon("alert")}<div><b>${esc(scope === "sending" ? "Sending" : scope === "marketing" ? "Marketing messages" : "Template creation")} restricted.</b> ${esc((v as { reason?: string }).reason ?? "")}${(v as { until?: string | null }).until ? ` Lifts ${esc(ago((v as { until: string }).until, now).replace(" ago", ""))}.` : ""}</div></div>`),
      ...warns
        .filter((w) => w.severity !== "info")
        .slice(0, 3)
        .map((w) => `<div class="alert ${w.severity === "critical" ? "bad" : "warn"}">${icon("alert")}<div><b>${esc(w.title)}.</b> ${esc(w.what_to_do)}${w.phone_number_id ? ` <a href="/app/numbers/${esc(w.phone_number_id)}"><u>Details</u></a>` : ""}</div></div>`),
      ...failingEps.slice(0, 2).map((e) => `<div class="alert warn">${icon("alert")}<div>Webhook <b>${esc(hostOf(e.url))}</b> ${e.status === "disabled" ? "was disabled after repeated failures" : `has failed ${e.consecutiveFailures} time${e.consecutiveFailures === 1 ? "" : "s"} in a row`}. <a href="/app/webhooks"><u>Check it</u></a></div></div>`),
    ].join("");

    const numbers = nums.length
      ? `<div class="grid">${nums.map((n) => numberCard(n, now)).join("")}</div>`
      : `<div class="card">${empty("No WhatsApp numbers yet", "Ask your AI to connect one. You'll log in with Facebook and pick a new number, or keep your WhatsApp Business app number.", `<button class="btn solid" type="button" data-fill="Connect a WhatsApp number to my waba.cloud account.">${icon("plus")}Connect a number</button>`)}</div>`;

    const suggestions = suggest(nums, failingEps, restr.length > 0, st);
    const body = `${pageHead(`Welcome back`, `${esc(u.workspaceName)} · ${nums.length} number${nums.length === 1 ? "" : "s"} connected`)}
${alerts ? `<div style="margin:-8px 0 18px">${alerts}</div>` : ""}
<div class="home">
<div>
${st.complete ? "" : setupCard(st)}
<div class="grid g4" style="margin-bottom:20px">
${stat("Sent · 24h", totals.sent.toLocaleString("en"))}
${stat("Received · 24h", totals.recv.toLocaleString("en"))}
${stat("Failed · 24h", totals.failed.toLocaleString("en"), totals.failed ? `<a href="/app/logs?status=failed"><u>See failures</u></a>` : "")}
${stat("Webhooks", eps.length ? `${eps.length - failingEps.length}/${eps.length}` : "—", eps.length ? "healthy" : `<a href="/app/webhooks"><u>Add one</u></a>`)}
</div>
<h2 class="sec" style="margin-top:0">Numbers</h2>
${numbers}
</div>
<div class="sticky">${launcher(u.workspaceName, suggestions)}</div>
</div>`;
    await page(req, res, { title: "Home", active: "home", body, scripts: LAUNCHER_JS(siteOrigin(ctx.cfg)) });
  });

  // ─────────────────────────── Number detail ───────────────────────────

  r.get("/numbers/:id", async (req, res) => {
    const u = (req as AuthedReq).user;
    const nums = await data.numbersOverview(ctx, u.workspaceId);
    const n = nums.find((x) => x.metaPhoneNumberId === req.params.id);
    if (!n) return page(req, res, { title: "Not found", active: "home", status: 404, body: `${pageHead("Number not found")}<p class="ink2">It may have been disconnected. <a href="/app"><u>Back to Home</u></a></p>` });
    const s = await safetySummary(ctx, u.workspaceId);
    const recent = await data.messagesPage(ctx, u.workspaceId, { phoneNumberId: n.id, limit: 10 });
    const lim = s.limits;
    const used = s.usage.new_conversations_24h;
    const pct = Math.min(100, Math.round((used / Math.max(1, lim.new_conversations_per_day)) * 100));
    const restr = Object.entries(s.restrictions ?? {});
    const coex = n.coexSync as Record<string, { status?: string; progress?: number }> | null;
    const body = `${pageHead(n.verifiedName || n.displayPhoneNumber || n.metaPhoneNumberId, `${esc(n.displayPhoneNumber ?? "")} · ${n.mode === "coexistence" ? "Coexistence (WhatsApp Business app + API)" : "Cloud API"}`, "", `<a href="/app">Home</a> / Number`)}
<div class="grid g4">
${stat("Status", statusBadge(n.status))}
${stat("Quality", qualityBadge(n.metaQualityRating), "Meta's rating from recent customer feedback")}
${stat("Messaging limit", esc(tierLabel(n.metaMessagingLimit)), "New conversations Meta allows per 24h")}
${stat("Display name", nameBadge(n.metaNameStatus))}
</div>
${await qualitySection(ctx, u.workspaceId, n.metaPhoneNumberId)}
<h2 class="sec">Guardrails</h2>
<div class="grid g2">
<div class="card"><div class="hd"><div><h2>Sending limits</h2><p>Shared by every number in this workspace. They rise automatically as Meta trusts your numbers.</p></div></div><div class="bd">
<div class="row" style="justify-content:space-between"><span class="small ink2">New conversations · last 24h</span><span class="small"><b>${used.toLocaleString("en")}</b> / ${lim.new_conversations_per_day.toLocaleString("en")}</span></div>
<div class="meter ${pct > 90 ? "bad" : pct > 70 ? "warn" : ""}"><i style="width:${pct}%"></i></div>
<dl class="kv" style="margin-top:16px">
<dt>Messages / minute</dt><dd>${lim.messages_per_minute} max · ${s.usage.messages_last_minute} in the last minute</dd>
<dt>New templates / day</dt><dd>${lim.templates_per_day} max · ${s.usage.templates_created_24h} today</dd>
<dt>Trust</dt><dd>${lim.trusted ? badge("Trusted", "ok") : badge("New", "info")} <span class="small muted">${esc(lim.trusted_reason ?? "")}</span></dd>
</dl></div></div>
<div class="card"><div class="hd"><div><h2>Health · last 24h</h2><p>Signals that lower quality. Sending slows or pauses when they climb.</p></div></div><div class="bd">
${n.marketingPausedReason ? `<div class="alert bad" style="margin:0 0 14px">${icon("alert")}<div><b>Marketing paused on this number.</b> ${esc(n.marketingPausedReason)}</div></div>` : ""}
${restr.map(([scope, v]) => `<div class="alert bad" style="margin:0 0 14px">${icon("alert")}<div><b>${esc(scope)} restricted.</b> ${esc((v as { reason?: string }).reason ?? "")}</div></div>`).join("")}
<dl class="kv">
<dt>Spam-signal failures <span class="small">(workspace)</span></dt><dd>${s.usage.spam_failures_24h}</dd>
<dt>Opt-outs <span class="small">(workspace)</span></dt><dd>${s.usage.opt_outs_24h}</dd>
<dt>Template rejections <span class="small">(workspace)</span></dt><dd>${s.usage.template_rejections_24h}</dd>
<dt>Failed sends on this number</dt><dd>${n.failed24h} of ${n.sent24h}</dd>
</dl>
${!n.marketingPausedReason && !restr.length ? `<p class="small muted" style="margin:14px 0 0">${icon("shield", "i")} No restrictions. Sending normally.</p>` : ""}
</div></div>
</div>
${
  n.mode === "coexistence"
    ? `<h2 class="sec">Coexistence sync</h2><div class="card"><div class="bd"><dl class="kv">${["contacts", "history"]
        .map((k) => `<dt>${k === "contacts" ? "Contacts" : "Chat history"}</dt><dd>${coex?.[k] ? `${badge(String(coex[k]!.status ?? "requested"), coex[k]!.status === "completed" ? "ok" : "info")}${coex[k]!.progress !== undefined ? ` <span class="small muted">${coex[k]!.progress}%</span>` : ""}` : `<span class="muted">Not synced</span>`}</dd>`)
        .join("")}</dl></div></div>`
    : ""
}
<h2 class="sec">Details</h2>
<div class="card"><div class="bd"><dl class="kv">
<dt>Phone number ID</dt><dd class="mono">${esc(n.metaPhoneNumberId)}</dd>
<dt>WhatsApp Business Account</dt><dd class="mono">${esc(n.waba?.metaWabaId ?? "—")}${n.waba?.name ? ` <span class="muted">· ${esc(n.waba.name)}</span>` : ""}</dd>
<dt>Connected</dt><dd>${when(n.createdAt, ctx.now())}</dd>
<dt>Last updated from Meta</dt><dd>${when(n.updatedAt, ctx.now())}</dd>
</dl></div></div>
<div class="row" style="justify-content:space-between;margin:28px 0 12px"><h2 class="sec" style="margin:0">Recent messages</h2><a class="btn sm" href="/app/logs?number=${encodeURIComponent(n.metaPhoneNumberId)}">All messages</a></div>
<div class="card">${recent.length ? messageTable(recent, ctx.now()) : empty("No messages yet", "Messages sent and received on this number show up here.")}</div>`;
    await page(req, res, { title: n.verifiedName ?? "Number", active: "home", body });
  });

  // ─────────────────────────── Logs ───────────────────────────

  const LOG_TABS = [
    ["messages", "Messages"],
    ["webhooks", "Webhook deliveries"],
    ["activity", "Activity"],
    ["requests", "API requests"],
  ] as const;
  const tabs = (on: string) => `<div class="tabs">${LOG_TABS.map(([k, l]) => `<a href="/app/logs${k === "messages" ? "" : `/${k}`}" class="${on === k ? "on" : ""}">${l}</a>`).join("")}</div>`;
  const logsHead = (on: string) => `${pageHead("Logs", "Everything your agents and WhatsApp did, newest first.")}${tabs(on)}`;

  r.get("/logs", async (req, res) => {
    const u = (req as AuthedReq).user;
    const f = { phoneNumberId: q(req.query.number), direction: q(req.query.direction), status: q(req.query.status), waId: q(req.query.contact), before: q(req.query.before) };
    const [rows, nums] = await Promise.all([data.messagesPage(ctx, u.workspaceId, { ...f, limit: 50 }), data.numbersOverview(ctx, u.workspaceId)]);
    const sel = (name: string, cur: string | undefined, opts: [string, string][]) =>
      `<select name="${name}" aria-label="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}"${(cur ?? "") === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const filters = `<form class="filters" method="get" data-autosubmit>
${sel("number", f.phoneNumberId, [["", "All numbers"], ...nums.map((n) => [n.id, n.displayPhoneNumber ?? n.metaPhoneNumberId] as [string, string])])}
${sel("direction", f.direction, [["", "In and out"], ["in", "Received"], ["out", "Sent by API"], ["echo", "Sent from the app"]])}
${sel("status", f.status, [["", "Any status"], ["accepted", "Accepted"], ["sent", "Sent"], ["delivered", "Delivered"], ["read", "Read"], ["failed", "Failed"], ["received", "Received"]])}
<input name="contact" placeholder="Contact number" value="${esc(f.waId ?? "")}" inputmode="tel" style="width:160px">
</form>`;
    const nextHref = rows.length === 50 ? `?${new URLSearchParams({ ...clean(f), before: rows[rows.length - 1]!.createdAt.toISOString() })}` : "";
    const body = `${logsHead("messages")}${filters}<div class="card">${rows.length ? messageTable(rows, ctx.now()) : empty("No messages", "Nothing matches these filters yet.")}${nextHref ? `<div class="more"><a class="btn sm" href="${esc(nextHref)}">Older</a></div>` : ""}</div>`;
    await page(req, res, { title: "Logs", active: "logs", body });
  });

  r.get("/logs/messages/:id", async (req, res) => {
    const u = (req as AuthedReq).user;
    const m = await data.messageById(ctx, u.workspaceId, req.params.id);
    if (!m) return page(req, res, { title: "Not found", active: "logs", status: 404, body: pageHead("Message not found") });
    const body = `${pageHead(`${m.direction === "in" ? "Received from" : "Sent to"} ${fmtAddress(m.address)}`, `${esc(m.type)} · ${when(m.createdAt, ctx.now())}`, "", `<a href="/app/logs">Logs</a> / Message`)}
<div class="grid g2"><div class="card"><div class="bd"><dl class="kv">
<dt>Status</dt><dd>${msgStatus(m.status)}</dd>
<dt>Direction</dt><dd>${m.direction === "in" ? "Received" : m.direction === "echo" ? "Sent from the WhatsApp Business app" : "Sent by API"}</dd>
<dt>Number</dt><dd class="mono">${esc(m.phoneNumberId)}</dd>
<dt>Contact</dt><dd class="mono">${esc(fmtAddress(m.address))} · <a href="/app/logs?contact=${encodeURIComponent(m.address)}"><u>conversation</u></a></dd>
<dt>Message ID</dt><dd class="mono small">${esc(m.id)}</dd>
<dt>WhatsApp ID</dt><dd class="mono small">${esc(m.wamid ?? "—")}</dd>
<dt>Starts a conversation</dt><dd>${m.businessInitiated ? "Yes (template outside the 24h window)" : "No"}</dd>
</dl></div></div>
<div class="stack">
<div class="card"><div class="hd"><h2>Content</h2></div><div class="bd">${json(m.payload)}</div></div>
${m.error ? `<div class="card"><div class="hd"><h2>Error</h2></div><div class="bd">${json(m.error)}</div></div>` : ""}
${m.pricing ? `<div class="card"><div class="hd"><h2>Pricing (from Meta)</h2></div><div class="bd">${json(m.pricing)}</div></div>` : ""}
</div></div>`;
    await page(req, res, { title: "Message", active: "logs", body });
  });

  r.get("/logs/webhooks", async (req, res) => {
    const u = (req as AuthedReq).user;
    const f = { endpointId: q(req.query.endpoint), status: q(req.query.status), before: q(req.query.before) };
    const [rows, eps] = await Promise.all([data.deliveriesPage(ctx, u.workspaceId, { ...f, limit: 50 }), data.webhookHealth(ctx, u.workspaceId)]);
    const filters = `<form class="filters" method="get" data-autosubmit>
<select name="endpoint" aria-label="Endpoint"><option value="">All endpoints</option>${eps.map((e) => `<option value="${esc(e.id)}"${f.endpointId === e.id ? " selected" : ""}>${esc(hostOf(e.url))}</option>`).join("")}</select>
<select name="status" aria-label="Status">${[["", "Any status"], ["succeeded", "Succeeded"], ["failed", "Failed"], ["pending", "Retrying"], ["cancelled", "Cancelled"]].map(([v, l]) => `<option value="${v}"${(f.status ?? "") === v ? " selected" : ""}>${l}</option>`).join("")}</select></form>`;
    const table = `<table class="tbl"><thead><tr><th>Event</th><th class="opt">Endpoint</th><th>Status</th><th class="opt">Attempts</th><th class="opt">Response</th><th class="r">When</th></tr></thead><tbody>${rows
      .map(
        (x) => `<tr class="link" data-href="/app/logs/webhooks/${esc(x.d.id)}"><td class="mono">${esc(x.eventType)}</td><td class="opt clip">${esc(hostOf(x.url))}</td><td>${deliveryBadge(x.d.status)}</td><td class="opt">${x.d.attemptCount}</td><td class="opt mono small">${x.d.lastStatusCode ?? (x.d.lastError ? esc(x.d.lastError.slice(0, 40)) : "—")}</td><td class="r muted">${when(x.d.createdAt, ctx.now())}</td></tr>`,
      )
      .join("")}</tbody></table>`;
    const nextHref = rows.length === 50 ? `?${new URLSearchParams({ ...clean(f), before: rows[rows.length - 1]!.d.createdAt.toISOString() })}` : "";
    const body = `${logsHead("webhooks")}${filters}<div class="card">${rows.length ? table : empty("No deliveries", eps.length ? "Events sent to your endpoints show up here." : "Add a webhook endpoint to receive events.", eps.length ? "" : `<a class="btn" href="/app/webhooks">Add endpoint</a>`)}${nextHref ? `<div class="more"><a class="btn sm" href="${esc(nextHref)}">Older</a></div>` : ""}</div>`;
    await page(req, res, { title: "Webhook deliveries", active: "logs", body });
  });

  r.get("/logs/webhooks/:id", async (req, res) => {
    const u = (req as AuthedReq).user;
    const d = await data.deliveryDetail(ctx, u.workspaceId, req.params.id);
    if (!d) return page(req, res, { title: "Not found", active: "logs", status: 404, body: pageHead("Delivery not found") });
    const csrf = (req as AuthedReq).csrf;
    const body = `${pageHead(d.e.type, `to ${esc(d.url)}`, canManage(u.role) ? actionForm(`/app/webhooks/deliveries/${d.d.id}/replay`, "Send again", csrf) : "", `<a href="/app/logs/webhooks">Webhook deliveries</a> / Delivery`)}
<div class="grid g2"><div class="stack">
<div class="card"><div class="bd"><dl class="kv"><dt>Status</dt><dd>${deliveryBadge(d.d.status)}</dd><dt>Attempts</dt><dd>${d.d.attemptCount}</dd>${d.d.status === "pending" ? `<dt>Next attempt</dt><dd>${esc(d.d.nextAttemptAt.toISOString().replace("T", " ").slice(0, 19))} UTC</dd>` : ""}<dt>Event ID</dt><dd class="mono small">${esc(d.e.id)}</dd><dt>Delivery ID</dt><dd class="mono small">${esc(d.d.id)}</dd>${d.d.isReplay ? `<dt>Replay</dt><dd>Yes</dd>` : ""}</dl></div></div>
<div class="card"><div class="hd"><h2>Attempts</h2></div>${
      d.attempts.length
        ? `<table class="tbl"><thead><tr><th>When</th><th>Response</th><th class="r">Time</th></tr></thead><tbody>${d.attempts
            .map((a) => `<tr><td>${when(a.attemptedAt, ctx.now())}</td><td>${a.statusCode ? badge(String(a.statusCode), a.statusCode < 300 ? "ok" : "bad") : badge(a.error?.slice(0, 40) ?? "error", "bad")}${a.responseSnippet ? `<div class="small muted mono clip">${esc(a.responseSnippet.slice(0, 120))}</div>` : ""}</td><td class="r muted">${a.durationMs} ms</td></tr>`)
            .join("")}</tbody></table>`
        : empty("Not attempted yet", "The first attempt runs within a few seconds.")
    }</div></div>
<div class="card"><div class="hd"><h2>Payload</h2></div><div class="bd">${json({ id: d.e.id, type: d.e.type, created_at: d.e.createdAt.toISOString(), waba_id: d.e.metaWabaId, phone_number_id: d.e.metaPhoneNumberId, data: d.e.data })}</div></div>
</div>`;
    await page(req, res, { title: "Delivery", active: "logs", body });
  });

  r.get("/logs/activity", async (req, res) => {
    const u = (req as AuthedReq).user;
    const before = Number(q(req.query.before)) || undefined;
    const [rows, labels] = await Promise.all([team.recentAudit(ctx, u.workspaceId, { before, limit: 50 }), data.credentialLabels(ctx, u.workspaceId)]);
    const table = `<table class="tbl"><thead><tr><th>What</th><th>Who</th><th class="opt">Target</th><th class="r">When</th></tr></thead><tbody>${rows
      .map(
        (a) => `<tr><td><span class="mono">${esc(a.action)}</span>${Object.keys(a.detail ?? {}).length ? `<div class="small muted clip">${esc(JSON.stringify(a.detail).slice(0, 140))}</div>` : ""}</td><td>${actorLabel(a.actor, labels)}</td><td class="opt mono small clip">${esc(a.target ?? "")}</td><td class="r muted">${when(a.createdAt, ctx.now())}</td></tr>`,
      )
      .join("")}</tbody></table>`;
    const nextHref = rows.length === 50 ? `?before=${rows[rows.length - 1]!.id}` : "";
    const body = `${logsHead("activity")}<div class="card">${rows.length ? table : empty("No activity yet", "Changes made by your agents, your team and our guardrails show up here.")}${nextHref ? `<div class="more"><a class="btn sm" href="${nextHref}">Older</a></div>` : ""}</div>`;
    await page(req, res, { title: "Activity", active: "logs", body });
  });

  r.get("/logs/requests", async (req, res) => {
    const u = (req as AuthedReq).user;
    const before = Number(q(req.query.before)) || undefined;
    const st = q(req.query.status);
    const [rows, labels] = await Promise.all([requestlog.listRequests(ctx, u.workspaceId, { before, ok: st === "error" ? false : st === "ok" ? true : undefined, limit: 50 }), data.credentialLabels(ctx, u.workspaceId)]);
    const filters = `<form class="filters" method="get" data-autosubmit><select name="status" aria-label="Status">${[["", "All requests"], ["ok", "Succeeded"], ["error", "Errors"]].map(([v, l]) => `<option value="${v}"${(st ?? "") === v ? " selected" : ""}>${l}</option>`).join("")}</select></form>`;
    const table = `<table class="tbl"><thead><tr><th>Call</th><th>Result</th><th class="opt">From</th><th class="opt r">Time</th><th class="r">When</th></tr></thead><tbody>${rows
      .map(
        (x) => `<tr class="link" data-href="/app/logs/requests/${x.id}"><td class="mono">${esc(x.operation)}</td><td>${x.ok ? badge("OK", "ok") : badge(x.errorCode ?? "error", "bad")}</td><td class="opt small">${esc(labels.get(x.credentialId) ?? (x.via === "api_key" ? "API key" : "AI app"))}</td><td class="opt r muted">${x.durationMs} ms</td><td class="r muted">${when(x.createdAt, ctx.now())}</td></tr>`,
      )
      .join("")}</tbody></table>`;
    const nextHref = rows.length === 50 ? `?${new URLSearchParams({ ...(st ? { status: st } : {}), before: String(rows[rows.length - 1]!.id) })}` : "";
    const body = `${logsHead("requests")}${filters}<p class="small muted" style="margin:-4px 0 12px">Every call your AI apps and API keys make. Bodies are kept 7 days with message text hidden; the rest for 30 days.</p><div class="card">${rows.length ? table : empty("No API requests yet", "Calls from your AI apps and API keys show up here.")}${nextHref ? `<div class="more"><a class="btn sm" href="${esc(nextHref)}">Older</a></div>` : ""}</div>`;
    await page(req, res, { title: "API requests", active: "logs", body });
  });

  const requestDetail = async (req: Request, res: Response, reveal: boolean) => {
    const u = (req as AuthedReq).user;
    const x = await requestlog.getRequest(ctx, u.workspaceId, Number(req.params.id));
    if (!x) return page(req, res, { title: "Not found", active: "logs", status: 404, body: pageHead("Request not found") });
    if (reveal) await access.audit(ctx, u.workspaceId, actorOf(req), "request.revealed", String(x.id), { operation: x.operation });
    const labels = await data.credentialLabels(ctx, u.workspaceId);
    const show = (v: unknown) => (v === null || v === undefined ? `<p class="small muted">Body no longer kept (older than 7 days).</p>` : json(reveal ? v : requestlog.maskBody(v)));
    const hasBody = x.request !== null || x.response !== null;
    const body = `${pageHead(x.operation, `${x.ok ? "Succeeded" : `Failed: ${esc(x.errorCode ?? "error")}`} · ${x.durationMs} ms · ${when(x.createdAt, ctx.now())}`, hasBody && !reveal ? actionForm(`/app/logs/requests/${x.id}/reveal`, "Reveal message text", (req as AuthedReq).csrf) : "", `<a href="/app/logs/requests">API requests</a> / Request`)}
<div class="card" style="margin-bottom:16px"><div class="bd"><dl class="kv"><dt>From</dt><dd>${esc(labels.get(x.credentialId) ?? x.credentialId)} <span class="muted small">(${x.via === "api_key" ? "API key" : "OAuth"})</span></dd><dt>Request ID</dt><dd class="mono small">${x.id}</dd></dl>${reveal ? `<p class="small muted" style="margin:12px 0 0">Message text is shown. This view was recorded in Activity.</p>` : ""}</div></div>
<div class="grid g2"><div class="card"><div class="hd"><h2>Request</h2></div><div class="bd">${show(x.request)}</div></div><div class="card"><div class="hd"><h2>Response</h2></div><div class="bd">${show(x.response)}</div></div></div>`;
    await page(req, res, { title: "API request", active: "logs", body });
  };
  r.get("/logs/requests/:id", (req, res) => requestDetail(req, res, false));
  r.post("/logs/requests/:id/reveal", (req, res) => requestDetail(req, res, true));

  // ─────────────────────────── Webhooks ───────────────────────────

  // ─────────────────────────── Broadcasts ───────────────────────────

  r.get("/broadcasts", async (req, res) => {
    const u = (req as AuthedReq).user;
    const list = await bc.listBroadcasts(ctx, u.workspaceId, { limit: 50 });
    const table = `<table class="tbl"><thead><tr><th>Broadcast</th><th>Status</th><th>Progress</th><th class="opt">Template</th><th class="r">Created</th></tr></thead><tbody>${list
      .map((b) => {
        const done = b.sent + b.failed + b.skipped;
        const pct = b.recipients ? Math.round((done / b.recipients) * 100) : 0;
        return `<tr class="link" data-href="/app/broadcasts/${esc(b.id)}"><td><b>${esc(b.name)}</b></td><td>${bcBadge(b.status, b.paused_by)}</td><td style="min-width:140px"><div class="small">${done.toLocaleString("en")} / ${b.recipients.toLocaleString("en")}</div><div class="meter"><i style="width:${pct}%"></i></div></td><td class="opt mono small">${esc(b.template.name)}</td><td class="r muted">${when(b.created_at, ctx.now())}</td></tr>`;
      })
      .join("")}</tbody></table>`;
    const body = `${pageHead("Broadcasts", "One template to many people. Your agent sets them up; waba.cloud sends a test batch first, paces the rest and pauses if failures or opt-outs spike.")}
<div class="card">${list.length ? table : empty("No broadcasts yet", "Ask your agent to send a template to a list. It drafts the broadcast, shows you who gets it, and starts it when you say so.", `<button class="btn solid" type="button" onclick="location.href='/app'">${icon("spark")}Ask your agent</button>`)}</div>`;
    await page(req, res, { title: "Broadcasts", active: "broadcast", body });
  });

  const broadcastPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const admin = canManage(u.role);
    let b: Awaited<ReturnType<typeof bc.getBroadcast>>;
    try {
      b = await bc.getBroadcast(ctx, u.workspaceId, String(req.params.id));
    } catch {
      return page(req, res, { title: "Not found", active: "broadcast", status: 404, body: pageHead("Broadcast not found") });
    }
    const s = b.stats;
    const done = s.sent + s.failed + s.skipped;
    const pct = s.recipients ? Math.round((done / s.recipients) * 100) : 0;
    const pc = (x: number) => `${Math.round(x * 1000) / 10}%`;
    const acts = admin
      ? [
          ["testing", "running", "scheduled", "awaiting_approval"].includes(b.status) ? actionForm(`/app/broadcasts/${b.id}/pause`, "Pause", csrf) : "",
          b.status === "paused" || b.status === "awaiting_approval" ? actionForm(`/app/broadcasts/${b.id}/resume`, b.status === "awaiting_approval" ? "Continue to everyone" : "Resume", csrf, { cls: "solid", confirm: "Click again to send" }) : "",
          !["completed", "cancelled"].includes(b.status) ? actionForm(`/app/broadcasts/${b.id}/cancel`, "Cancel", csrf, { cls: "danger", confirm: "Click again to cancel" }) : "",
        ].join(" ")
      : "";
    const [failed, skipped] = await Promise.all([
      bc.listRecipients(ctx, u.workspaceId, b.id, { status: "failed", limit: 10 }),
      bc.listRecipients(ctx, u.workspaceId, b.id, { status: "skipped", limit: 10 }),
    ]);
    const problems = [...failed.recipients, ...skipped.recipients];
    const notice =
      b.status === "paused"
        ? `<div class="alert ${b.paused_by === "system" ? "bad" : "warn"}" style="margin:0 0 16px">${icon("alert")}<div><b>${b.paused_by === "system" ? "Paused automatically." : "Paused."}</b> ${esc(b.pause_reason ?? "")}</div></div>`
        : b.status === "awaiting_approval"
          ? `<div class="alert warn" style="margin:0 0 16px">${icon("alert")}<div><b>Test batch done. Waiting for a go-ahead.</b> Check the test results below, then continue or cancel.</div></div>`
          : b.waiting
            ? `<div class="alert warn" style="margin:0 0 16px">${icon("clock")}<div>${esc(b.waiting)}</div></div>`
            : "";
    const tb = b.test_batch;
    const body = `${pageHead(b.name, `${bcBadge(b.status, b.paused_by)} · <span class="mono">${esc(b.template.name)}</span> (${esc(b.template.category.toLowerCase())}) · ${esc(b.template.language)}`, acts, `<a href="/app/broadcasts">Broadcasts</a> / Broadcast`)}
${notice}
<div class="card" style="margin-bottom:20px"><div class="bd"><div class="row" style="justify-content:space-between"><span class="small ink2">${done.toLocaleString("en")} of ${s.recipients.toLocaleString("en")} handled${s.pending ? ` · ${s.pending.toLocaleString("en")} to go` : ""}</span><span class="small muted">${b.status === "running" ? `${b.rate_per_minute}/min` : ""}</span></div><div class="meter"><i style="width:${pct}%"></i></div></div></div>
<div class="grid g4" style="margin-bottom:20px">
${stat("Sent", s.sent.toLocaleString("en"), `${pc(s.rates.delivery)} delivered`)}
${stat("Read", s.read.toLocaleString("en"), `${pc(s.rates.read)} of delivered`)}
${stat("Replied", s.replied.toLocaleString("en"), `${pc(s.rates.reply)} of sent`)}
${stat("Opted out", s.opted_out.toLocaleString("en"), `${pc(s.rates.opt_out)} · pauses at ${pc(b.rules.max_opt_out_rate)}`)}
</div>
<div class="grid g2">
<div class="card"><div class="hd"><div><h2>How it's running</h2></div></div><div class="bd"><dl class="kv">
<dt>Failed</dt><dd>${s.failed.toLocaleString("en")} <span class="muted small">(${pc(s.rates.failure)} · pauses at ${pc(b.rules.max_failure_rate)})</span></dd>
<dt>Skipped</dt><dd>${s.skipped.toLocaleString("en")} <span class="muted small">do-not-contact, no opt-in or invalid</span></dd>
<dt>Test batch</dt><dd>${b.test.size ? `${b.test.size} people, watched ${b.test.wait_minutes} min${tb ? ` · ${tb.delivered} delivered, ${tb.failed} failed, ${tb.opted_out} opted out` : ""}` : "None"}</dd>
<dt>Started</dt><dd>${b.started_at ? when(b.started_at, ctx.now()) : b.scheduled_at ? `Scheduled ${esc(new Date(b.scheduled_at).toISOString().replace("T", " ").slice(0, 16))} UTC` : "Not yet"}</dd>
<dt>Created by</dt><dd class="small">${esc(b.created_by)}</dd>
</dl>${b.preflight ? `<div style="margin-top:14px">${b.preflight.warnings.map((w) => `<div class="alert warn">${icon("alert")}<div>${esc(w)}</div></div>`).join("")}</div>` : ""}</div></div>
<div class="card"><div class="hd"><div><h2>Not sent</h2><p>Failures and skips, with the reason.</p></div></div>${
      problems.length
        ? `<table class="tbl"><tbody>${problems.map((p) => `<tr><td class="mono small">+${esc(p.wa_id)}</td><td>${badge(p.status === "failed" ? "Failed" : "Skipped", p.status === "failed" ? "bad" : "muted")}</td><td class="small muted clip">${esc(p.reason ?? "")}${p.detail ? ` · ${esc(p.detail.slice(0, 80))}` : ""}</td></tr>`).join("")}</tbody></table>`
        : `<div class="bd">${empty("Nothing so far", "Every person handled so far was sent the message.")}</div>`
    }</div>
</div>`;
    await page(req, res, { title: b.name, active: "broadcast", body, flash, status });
  };
  r.get("/broadcasts/:id", (req, res) => broadcastPage(req, res));
  for (const [act, fn] of [
    ["pause", (a: string, by: string, id: string) => bc.pauseBroadcast(ctx, a, by, id)],
    ["resume", (a: string, by: string, id: string) => bc.resumeBroadcast(ctx, a, by, id)],
    ["cancel", (a: string, by: string, id: string) => bc.cancelBroadcast(ctx, a, by, id)],
  ] as const) {
    r.post(`/broadcasts/:id/${act}`, async (req, res) => {
      try {
        adminOnly(req);
        await fn((req as AuthedReq).user.workspaceId, actorOf(req), String(req.params.id));
        await broadcastPage(req, res, { tone: "ok", text: act === "pause" ? "Paused." : act === "resume" ? "Resumed." : "Cancelled." });
      } catch (e) {
        await broadcastPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
      }
    });
  }

  // ─────────────────────────── Do not contact ───────────────────────────

  const dncPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const admin = canManage(u.role);
    const reason = compliance.REASONS.find((x) => x === q(req.query.reason));
    const look = q(req.query.q)?.trim();
    const [list, counts, overrides] = await Promise.all([
      compliance.listSuppressions(ctx, u.workspaceId, { reason, wa_id: look || undefined, before: q(req.query.before), limit: 100 }),
      compliance.suppressionCounts(ctx, u.workspaceId),
      ctx.db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.workspaceId, u.workspaceId), eq(schema.auditLog.action, "suppression.overridden")))
        .orderBy(desc(schema.auditLog.createdAt))
        .limit(5),
    ]);
    const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
    const filters = `<form class="filters" method="get" data-autosubmit><select name="reason" aria-label="Reason"><option value="">All reasons (${total})</option>${compliance.REASONS.map((r) => `<option value="${r}"${reason === r ? " selected" : ""}>${REASON_LABEL[r]} (${counts[r] ?? 0})</option>`).join("")}</select><input name="q" value="${esc(look ?? "")}" placeholder="Look up a number" aria-label="Look up a number" style="max-width:220px"></form>`;
    const table = `<table class="tbl"><thead><tr><th>Number</th><th>Why</th><th class="opt">Blocks</th><th class="opt">Source</th><th class="r">Since</th></tr></thead><tbody>${list.entries
      .map(
        (e) => `<tr><td class="mono">+${esc(e.wa_id)}</td><td>${badge(REASON_LABEL[e.reason], reasonTone(e.reason))}</td><td class="opt small ink2">${e.scope === "all" ? "Everything you start" : "Marketing"}</td><td class="opt small muted clip">${esc(e.source)}</td><td class="r muted">${when(e.since, ctx.now())}</td></tr>`,
      )
      .join("")}</tbody></table>`;
    const nextHref = list.next_before ? `?${new URLSearchParams({ ...(reason ? { reason } : {}), ...(look ? { q: look } : {}), before: list.next_before })}` : "";
    const overrideList = overrides.length
      ? `<div class="alert warn" style="margin:0 0 16px">${icon("alert")}<div><b>${overrides.length === 5 ? "5+" : overrides.length} recent override${overrides.length === 1 ? "" : "s"}.</b> Someone sent to people on this list. Each one is in <a href="/app/logs/activity"><u>Activity</u></a>. Messaging people who asked to stop lowers your quality rating and can get the number blocked.</div></div>`
      : "";
    const forms = admin
      ? `<div class="grid g2" style="margin-top:24px">
<div class="card"><div class="hd"><div><h2>Add numbers</h2><p>Paste one number per line, with country code. Up to 1,000 at a time.</p></div></div><div class="bd"><form method="post" action="/app/do-not-contact">${csrfField(csrf)}
<label class="field"><span>Numbers</span><textarea name="numbers" rows="4" required placeholder="+91 98765 43210&#10;+1 415 555 0123"></textarea></label>
<div class="row"><label class="field" style="flex:1;min-width:150px"><span>Block</span><select name="scope"><option value="all">Everything you start</option><option value="marketing">Marketing only</option></select></label>
<label class="field" style="flex:1;min-width:150px"><span>Reason</span><select name="reason"><option value="imported">Imported list</option><option value="opted_out">Asked to stop</option><option value="complaint">Complaint</option><option value="manual">Other</option></select></label></div>
<label class="field"><span>Source</span><input name="source" required minlength="3" placeholder="e.g. Mailchimp unsubscribes, Nov 2026"></label>
<button class="btn solid">Add to list</button></form></div></div>
<div class="card"><div class="hd"><div><h2>Remove a number</h2><p>Only if the person asked to hear from you again, or was added by mistake. Recorded in Activity.</p></div></div><div class="bd"><form method="post" action="/app/do-not-contact/remove">${csrfField(csrf)}
<label class="field"><span>Number</span><input name="wa_id" required placeholder="+91 98765 43210"></label>
<label class="field"><span>Why</span><input name="reason" required minlength="3" placeholder="e.g. re-subscribed on our website"></label>
<button class="btn">Remove from list</button></form></div></div></div>`
      : "";
    const body = `${pageHead("Do not contact", "People your numbers won't message. Shared by every number in this workspace.")}
${overrideList}
<div class="card" style="margin-bottom:16px"><div class="bd small ink2" style="line-height:1.6">People who reply <b>STOP</b> (or the same in several languages) or turn off your marketing in WhatsApp are added automatically, and taken off if they reply <b>START</b>. Sends to anyone here are refused. Your agent can override one send if you insist, but it's logged and it hurts your number's quality. Replies to people who message you first are always allowed.</div></div>
${filters}
<div class="card">${list.entries.length ? table : empty(look || reason ? "No matches" : "Nobody on the list yet", look || reason ? "Try another number or reason." : "People who reply STOP land here automatically. Ask your agent to import your existing unsubscribe list.")}${nextHref ? `<div class="more"><a class="btn sm" href="${esc(nextHref)}">Older</a></div>` : ""}</div>
${forms}`;
    await page(req, res, { title: "Do not contact", active: "ban", body, flash, status });
  };
  r.get("/do-not-contact", (req, res) => dncPage(req, res));
  const dncAction = (fn: (req: Request) => Promise<Flash>) => async (req: Request, res: Response) => {
    try {
      adminOnly(req);
      await dncPage(req, res, await fn(req));
    } catch (e) {
      await dncPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  };
  r.post(
    "/do-not-contact",
    dncAction(async (req) => {
      const u = (req as AuthedReq).user;
      const numbers = String(req.body.numbers ?? "")
        .split(/[\n,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!numbers.length) throw new AppError("invalid", "Add at least one number.");
      const scope = req.body.scope === "marketing" ? "marketing" : "all";
      const reason = (["imported", "opted_out", "complaint", "manual"] as const).find((x) => x === req.body.reason) ?? "manual";
      const source = String(req.body.source ?? "").trim();
      if (source.length < 3) throw new AppError("invalid", "Say where this list came from.");
      const r2 = await compliance.addSuppressions(ctx, u.workspaceId, actorOf(req), { wa_ids: numbers, scope, reason, source });
      const bits = [`${r2.added} added`, r2.widened ? `${r2.widened} widened to everything` : "", r2.already_listed ? `${r2.already_listed} already on the list` : "", r2.invalid.length ? `${r2.invalid.length} not valid numbers` : ""].filter(Boolean);
      return { tone: r2.invalid.length ? "warn" : "ok", text: bits.join(" · ") + "." };
    }),
  );
  r.post(
    "/do-not-contact/remove",
    dncAction(async (req) => {
      const u = (req as AuthedReq).user;
      const why = String(req.body.reason ?? "").trim();
      if (why.length < 3) throw new AppError("invalid", "Say why you're removing them.");
      const r2 = await compliance.liftSuppression(ctx, u.workspaceId, actorOf(req), String(req.body.wa_id ?? ""), why);
      return { tone: r2.warning ? "warn" : "ok", text: `Removed +${r2.wa_id}.${r2.warning ? " " + r2.warning : ""}` };
    }),
  );

  const webhooksPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const admin = canManage(u.role);
    const eps = await data.webhookHealth(ctx, u.workspaceId);
    const groups = groupEvents();
    const addForm = admin
      ? `<div class="card" id="add"><div class="hd"><div><h2>Add endpoint</h2><p>We POST each event as JSON, signed with Standard Webhooks headers, and retry with backoff for up to 3 days.</p></div></div><div class="bd">
<form method="post" action="/app/webhooks">${csrfField(csrf)}
<div class="grid g2"><label class="field"><span>URL</span><input name="url" type="url" required placeholder="https://example.com/webhooks/whatsapp"></label>
<label class="field"><span>Description <small>(optional)</small></span><input name="description" maxlength="200" placeholder="Production"></label></div>
<div class="field"><span>Events</span><small>Leave all unticked to receive every event.</small>
<div class="checks" style="margin-top:6px">${groups.map(([t, d]) => `<label title="${esc(d)}"><input type="checkbox" name="events" value="${esc(t)}"><span><span class="mono">${esc(t)}</span></span></label>`).join("")}</div></div>
<button class="btn solid">${icon("plus")}Add endpoint</button></form></div></div>`
      : "";
    const list = eps.length
      ? eps
          .map((e) => {
            const tone: Tone = e.status === "disabled" ? "bad" : e.status === "paused" ? "muted" : e.consecutiveFailures > 0 ? "warn" : "ok";
            const label = e.status === "disabled" ? "Disabled" : e.status === "paused" ? "Paused" : e.consecutiveFailures > 0 ? `Failing (${e.consecutiveFailures})` : "Healthy";
            return `<div class="card"><div class="hd"><div style="min-width:0"><h2 class="mono" style="font-size:14px;overflow-wrap:anywhere">${esc(e.url)}</h2><p>${esc(e.description ?? "")}${e.description ? " · " : ""}${e.eventTypes.length ? `${e.eventTypes.length} event type${e.eventTypes.length === 1 ? "" : "s"}` : "All events"} · last success ${e.lastSuccessAt ? ago(e.lastSuccessAt, ctx.now()) : "never"}</p></div>${badge(label, tone)}</div>
<div class="bd">${e.disabledReason ? `<div class="alert bad" style="margin:0 0 12px">${icon("alert")}<div>${esc(e.disabledReason)}</div></div>` : ""}${e.eventTypes.length ? `<p class="small mono muted" style="margin:0 0 12px">${e.eventTypes.map(esc).join(" · ")}</p>` : ""}
<div class="row"><a class="btn sm" href="/app/logs/webhooks?endpoint=${encodeURIComponent(e.id)}">Deliveries</a>${
              admin
                ? `${actionForm(`/app/webhooks/${e.id}/test`, "Send test event", csrf)}${actionForm(`/app/webhooks/${e.id}/rotate`, "Rotate secret", csrf, { confirm: "Click again to rotate" })}${actionForm(`/app/webhooks/${e.id}/status`, e.status === "active" ? "Pause" : "Resume", csrf, { fields: { status: e.status === "active" ? "paused" : "active" } })}${actionForm(`/app/webhooks/${e.id}/delete`, "Delete", csrf, { cls: "danger", confirm: "Click again to delete" })}`
                : ""
            }</div></div></div>`;
          })
          .join("")
      : `<div class="card">${empty("No endpoints yet", admin ? "Add a URL below and we'll send every WhatsApp event to it: messages, delivery statuses, template reviews and more." : "An admin can add a webhook endpoint.")}</div>`;
    const body = `${pageHead("Webhooks", "Get WhatsApp events delivered to your server.", `<a class="btn" href="/setup#5-receive-replies" target="_blank" rel="noopener">${icon("docs")}Verify signatures</a>`)}
<div class="stack">${list}</div>${addForm ? `<div style="margin-top:24px">${addForm}</div>` : ""}`;
    await page(req, res, { title: "Webhooks", active: "webhooks", body, flash, status });
  };
  r.get("/webhooks", (req, res) => webhooksPage(req, res));
  const wh = (fn: (req: Request) => Promise<Flash>) => async (req: Request, res: Response) => {
    try {
      adminOnly(req);
      await webhooksPage(req, res, await fn(req));
    } catch (e) {
      await webhooksPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  };
  r.post(
    "/webhooks",
    wh(async (req) => {
      const u = (req as AuthedReq).user;
      const ev = req.body.events;
      const created = await webhooks.createEndpoint(ctx, u.workspaceId, {
        url: String(req.body.url ?? "").trim(),
        description: String(req.body.description ?? "").trim() || undefined,
        eventTypes: Array.isArray(ev) ? ev.map(String) : ev ? [String(ev)] : [],
      });
      await access.audit(ctx, u.workspaceId, actorOf(req), "webhook.created", created.id, { url: created.url });
      return { tone: "ok", text: `Endpoint added. Use the signing secret to verify each request.`, secret: { label: "Signing secret", value: created.secret } };
    }),
  );
  r.post(
    "/webhooks/:id/test",
    wh(async (req) => {
      const t = await webhooks.testEndpoint(ctx, (req as AuthedReq).user.workspaceId, req.params.id as string);
      return t.ok
        ? { tone: "ok", text: `Test event delivered: your endpoint answered ${t.status_code} in ${t.duration_ms} ms.` }
        : { tone: "bad", text: `Test event failed: ${t.status_code ? `your endpoint answered ${t.status_code}` : t.error ?? "no response"}. We'll retry it.` };
    }),
  );
  r.post(
    "/webhooks/:id/rotate",
    wh(async (req) => {
      const u = (req as AuthedReq).user;
      const out = (await webhooks.rotateSecret(ctx, u.workspaceId, req.params.id as string)) as { secret: string };
      await access.audit(ctx, u.workspaceId, actorOf(req), "webhook.secret_rotated", req.params.id as string);
      return { tone: "ok", text: "Secret rotated. The old secret keeps working for 24 hours.", secret: { label: "New signing secret", value: out.secret } };
    }),
  );
  r.post(
    "/webhooks/:id/status",
    wh(async (req) => {
      const u = (req as AuthedReq).user;
      const status = req.body.status === "paused" ? "paused" : "active";
      await webhooks.updateEndpoint(ctx, u.workspaceId, req.params.id as string, { status });
      await access.audit(ctx, u.workspaceId, actorOf(req), `webhook.${status === "paused" ? "paused" : "resumed"}`, req.params.id as string);
      return { tone: "ok", text: status === "paused" ? "Endpoint paused. Events are held until you resume." : "Endpoint resumed." };
    }),
  );
  r.post(
    "/webhooks/:id/delete",
    wh(async (req) => {
      const u = (req as AuthedReq).user;
      await webhooks.deleteEndpoint(ctx, u.workspaceId, req.params.id as string);
      await access.audit(ctx, u.workspaceId, actorOf(req), "webhook.deleted", req.params.id as string);
      return { tone: "ok", text: "Endpoint deleted." };
    }),
  );
  r.post("/webhooks/deliveries/:id/replay", async (req, res) => {
    try {
      adminOnly(req);
      const u = (req as AuthedReq).user;
      const d = await data.deliveryDetail(ctx, u.workspaceId, req.params.id as string);
      if (!d) throw new AppError("not_found", "Delivery not found.", undefined, 404);
      await webhooks.replay(ctx, u.workspaceId, { endpointId: d.d.endpointId, eventIds: [d.e.id] });
      await access.audit(ctx, u.workspaceId, actorOf(req), "webhook.replayed", req.params.id);
      res.redirect(303, `/app/logs/webhooks`);
    } catch (e) {
      await webhooksPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  });

  // ─────────────────────────── API ───────────────────────────

  const toolList = (() => {
    let cache: { name: string; title: string; description: string }[] | null = null;
    return () => {
      if (cache) return cache;
      try {
        const tools = (buildMcpServer(ctx) as unknown as { _registeredTools: Record<string, { title?: string; description?: string }> })._registeredTools;
        cache = Object.entries(tools).map(([name, t]) => ({ name, title: t.title ?? name, description: (t.description ?? "").split("\n")[0]!.slice(0, 220) }));
      } catch {
        cache = [];
      }
      return cache;
    };
  })();

  const apiPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const admin = canManage(u.role);
    const [keys, apps] = await Promise.all([access.listApiKeys(ctx, u.workspaceId), data.connectedApps(ctx, u.workspaceId)]);
    const mcp = mcpUrl(ctx.cfg);
    const tools = toolList();
    const clients: [string, string, string][] = [
      ["Claude", LOGOS.claude, "Settings → Connectors → Add custom connector, paste the URL."],
      ["ChatGPT", LOGOS.openai, "Settings → Apps → Create (developer mode), paste the URL."],
      ["Claude Code", LOGOS.claude, `claude mcp add --transport http waba ${mcp}`],
      ["Codex", LOGOS.codex, `codex mcp add waba --url ${mcp} && codex mcp login waba`],
    ];
    const body = `${pageHead("API", "Connect AI apps over MCP, or call the API with a key.")}
<div class="card"><div class="hd"><div><h2>Connect your AI</h2><p>Add waba.cloud as a connector. You'll sign in once and approve access.</p></div><a class="btn sm" href="/setup" target="_blank" rel="noopener">Setup guide</a></div><div class="bd">
<div class="field" style="margin-bottom:16px"><span>MCP server URL</span>${copyable(mcp)}</div>
<table class="tbl"><tbody>${clients.map(([n, logo, how]) => `<tr><td style="width:160px"><span class="row" style="gap:8px;flex-wrap:nowrap"><span style="width:18px;height:18px;display:inline-grid">${logo}</span>${esc(n)}</span></td><td>${how.startsWith("claude ") || how.startsWith("codex ") ? copyable(how) : `<span class="small ink2">${esc(how)}</span>`}</td></tr>`).join("")}</tbody></table>
</div></div>

<div class="card"><div class="hd"><div><h2>Connected apps</h2><p>AI apps you've approved. Revoking signs them out; they'll need to reconnect.</p></div></div>${
      apps.length
        ? `<table class="tbl"><thead><tr><th>App</th><th class="opt">Access</th><th>Approved</th><th></th></tr></thead><tbody>${apps
            .map((a) => `<tr><td><b>${esc(a.name)}</b></td><td class="opt small muted">${esc(a.scopes.filter((s) => s !== "offline_access").join(", "))}</td><td class="muted">${when(a.lastAuthorizedAt, ctx.now())}</td><td class="r">${admin ? actionForm(`/app/api/apps/revoke`, "Revoke", csrf, { cls: "danger", confirm: "Click again to revoke", fields: { client: a.clientId } }) : ""}</td></tr>`)
            .join("")}</tbody></table>`
        : empty("No apps connected", "Add the MCP URL above in Claude, ChatGPT or another AI app.")
    }</div>

<div class="card"><div class="hd"><div><h2>API keys</h2><p>For servers and scripts. Send as <span class="mono">Authorization: Bearer wk_live_…</span> to the MCP endpoint.</p></div></div>${
      keys.length
        ? `<table class="tbl"><thead><tr><th>Name</th><th>Key</th><th class="opt">Access</th><th class="opt">Last used</th><th></th></tr></thead><tbody>${keys
            .map((k) => `<tr><td><b>${esc(k.name)}</b><div class="small muted">created ${ago(k.createdAt, ctx.now())}</div></td><td class="mono small">${esc(k.prefix)}…</td><td class="opt small muted">${k.scopes.length === access.ALL_SCOPES.length ? "Full access" : esc(k.scopes.join(", "))}</td><td class="opt muted">${k.lastUsedAt ? ago(k.lastUsedAt, ctx.now()) : "Never"}</td><td class="r">${admin ? actionForm(`/app/api/keys/${k.id}/revoke`, "Revoke", csrf, { cls: "danger", confirm: "Click again to revoke" }) : ""}</td></tr>`)
            .join("")}</tbody></table>`
        : empty("No API keys", "Create one for a server or script that calls waba.cloud without an AI app.")
    }${
      admin
        ? `<div class="bd" style="border-top:1px solid var(--line)"><form method="post" action="/app/api/keys">${csrfField(csrf)}
<div class="row" style="align-items:flex-end"><label class="field" style="flex:1;min-width:200px;margin:0"><span>New key name</span><input name="name" required maxlength="60" placeholder="Production server"></label><button class="btn solid">${icon("plus")}Create key</button></div>
<details style="margin-top:12px"><summary class="small ink2" style="cursor:pointer">Limit access (default: full access)</summary><div class="checks" style="margin-top:10px">${access.ALL_SCOPES.map((s) => `<label><input type="checkbox" name="scopes" value="${s}" checked><span><span class="mono">${s}</span></span></label>`).join("")}</div></details>
</form></div>`
        : ""
    }</div>

<div class="card"><div class="hd"><div><h2>API reference</h2><p>The API is MCP over HTTP (JSON-RPC). Any HTTP client works.</p></div></div><div class="bd">
<div class="field"><span>List tools</span>${copyable(`curl -s ${mcp} -H "Authorization: Bearer $WABA_KEY" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`)}</div>
<div class="field"><span>Send a message</span>${copyable(`curl -s ${mcp} -H "Authorization: Bearer $WABA_KEY" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"message_send","arguments":{"to":"15551234567","text":"Hello from waba.cloud"}}}'`)}</div>
${tools.length ? `<details style="margin-top:6px"><summary class="ink2" style="cursor:pointer;font-size:14px">All ${tools.length} tools</summary><table class="tbl" style="margin-top:8px"><tbody>${tools.map((t) => `<tr><td class="mono" style="white-space:nowrap">${esc(t.name)}</td><td class="small ink2">${esc(t.description)}</td></tr>`).join("")}</tbody></table></details>` : ""}
</div></div>`;
    await page(req, res, { title: "API", active: "api", body, flash, status });
  };
  r.get("/api", (req, res) => apiPage(req, res));
  r.post("/api/keys", async (req, res) => {
    try {
      adminOnly(req);
      const u = (req as AuthedReq).user;
      const name = String(req.body.name ?? "").trim().slice(0, 60);
      if (!name) throw new AppError("invalid_name", "Give the key a name.");
      const sc = req.body.scopes;
      const scopes = (Array.isArray(sc) ? sc : sc ? [sc] : []).map(String).filter((s) => (access.ALL_SCOPES as readonly string[]).includes(s));
      if (!scopes.length) throw new AppError("invalid_scopes", "Pick at least one permission.");
      const k = await access.createApiKey(ctx, u.workspaceId, name, scopes);
      await access.audit(ctx, u.workspaceId, actorOf(req), "apikey.created", k.id, { name, scopes });
      await apiPage(req, res, { tone: "ok", text: `Key “${name}” created.`, secret: { label: "API key", value: k.apiKey } });
    } catch (e) {
      await apiPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  });
  r.post("/api/keys/:id/revoke", async (req, res) => {
    try {
      adminOnly(req);
      const u = (req as AuthedReq).user;
      await access.revokeApiKey(ctx, u.workspaceId, req.params.id);
      await access.audit(ctx, u.workspaceId, actorOf(req), "apikey.revoked", req.params.id);
      await apiPage(req, res, { tone: "ok", text: "Key revoked. Calls with it now fail." });
    } catch (e) {
      await apiPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  });
  r.post("/api/apps/revoke", async (req, res) => {
    try {
      adminOnly(req);
      const u = (req as AuthedReq).user;
      await data.revokeApp(ctx, u.workspaceId, String(req.body.client ?? ""), actorOf(req));
      await apiPage(req, res, { tone: "ok", text: "Access revoked. The app will need to reconnect." });
    } catch (e) {
      await apiPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  });

  // ─────────────────────────── Team ───────────────────────────

  const teamPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const admin = canManage(u.role);
    const people = await team.listMembers(ctx, u.workspaceId);
    const roleCell = (m: (typeof people)[number]) =>
      admin && m.role !== "owner" && m.email !== u.email
        ? `<form method="post" action="/app/team/${m.id}/role" data-autosubmit>${csrfField(csrf)}<select name="role" aria-label="Role" class="input" style="height:32px;width:auto;font-size:13px">${["admin", "member"].map((r) => `<option value="${r}"${m.role === r ? " selected" : ""}>${r === "admin" ? "Admin" : "Member"}</option>`).join("")}</select></form>`
        : badge(m.role === "owner" ? "Owner" : m.role === "admin" ? "Admin" : "Member", m.role === "owner" ? "ok" : "info", false);
    const body = `${pageHead("Team", "People who can sign in to this workspace. Agents act on behalf of whoever connected them.")}
<div class="card"><table class="tbl"><thead><tr><th>Person</th><th>Role</th><th class="opt">Joined</th><th></th></tr></thead><tbody>${people
      .map(
        (m) => `<tr><td><b>${esc(m.email)}</b>${m.email === u.email ? ` <span class="muted small">(you)</span>` : ""}${m.invitedBy ? `<div class="small muted">invited by ${esc(m.invitedBy)}</div>` : ""}</td><td>${roleCell(m)}</td><td class="opt">${m.joinedAt ? `<span class="muted">${ago(m.joinedAt, ctx.now())}</span>` : badge("Invited", "warn")}</td><td class="r">${
          m.role === "owner" ? "" : m.email === u.email ? actionForm(`/app/team/${m.id}/remove`, "Leave", csrf, { confirm: "Click again to leave" }) : admin ? actionForm(`/app/team/${m.id}/remove`, "Remove", csrf, { cls: "danger", confirm: "Click again to remove" }) : ""
        }</td></tr>`,
      )
      .join("")}</tbody></table></div>
${
  admin
    ? `<div class="card"><div class="hd"><div><h2>Invite someone</h2><p>They'll get an email and join when they sign in with that address.</p></div></div><div class="bd"><form method="post" action="/app/team">${csrfField(csrf)}<div class="row" style="align-items:flex-end">
<label class="field" style="flex:1;min-width:220px;margin:0"><span>Email</span><input name="email" type="email" required placeholder="teammate@company.com"></label>
<label class="field" style="margin:0;width:150px"><span>Role</span><select name="role"><option value="member">Member</option><option value="admin">Admin</option></select></label>
<button class="btn solid">Send invite</button></div></form>
<dl class="kv small" style="margin-top:18px"><dt>Admin</dt><dd class="ink2">Everything: API keys, webhooks, connected apps, team and workspace settings.</dd><dt>Member</dt><dd class="ink2">Sees everything, including logs and message content. Can't change settings.</dd></dl></div></div>`
    : ""
}`;
    await page(req, res, { title: "Team", active: "team", body, flash, status });
  };
  r.get("/team", (req, res) => teamPage(req, res));
  const teamAct = (fn: (req: Request) => Promise<Flash | "redirect">) => async (req: Request, res: Response) => {
    try {
      const out = await fn(req);
      if (out === "redirect") return res.redirect(303, "/app");
      await teamPage(req, res, out);
    } catch (e) {
      await teamPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  };
  r.post(
    "/team",
    teamAct(async (req) => {
      const u = (req as AuthedReq).user;
      const m = await team.inviteMember(ctx, u.workspaceId, u, { email: String(req.body.email ?? ""), role: req.body.role === "admin" ? "admin" : "member" });
      return { tone: "ok", text: `Invite sent to ${m.email}.` };
    }),
  );
  r.post(
    "/team/:id/role",
    teamAct(async (req) => {
      const u = (req as AuthedReq).user;
      await team.setRole(ctx, u.workspaceId, u, req.params.id as string, req.body.role === "admin" ? "admin" : "member");
      return { tone: "ok", text: "Role updated." };
    }),
  );
  r.post(
    "/team/:id/remove",
    teamAct(async (req) => {
      const u = (req as AuthedReq).user;
      const target = (await team.listMembers(ctx, u.workspaceId)).find((m) => m.id === req.params.id);
      await team.removeMember(ctx, u.workspaceId, u, req.params.id as string);
      if (target?.email === u.email) return "redirect";
      return { tone: "ok", text: `${target?.email ?? "They"} no longer has access.` };
    }),
  );

  // ─────────────────────────── Account ───────────────────────────

  const accountPage = async (req: Request, res: Response, flash?: Flash, status = 200) => {
    const u = (req as AuthedReq).user;
    const csrf = (req as AuthedReq).csrf;
    const acct = await access.getWorkspace(ctx, u.workspaceId);
    const mine = await sessions.listSessions(ctx, u.userId);
    const admin = canManage(u.role);
    const body = `${pageHead("Account", "Workspace settings and your sign-in sessions.")}
<div class="card"><div class="hd"><h2>Workspace</h2></div><div class="bd">
${admin ? `<form method="post" action="/app/account/name">${csrfField(csrf)}<div class="row" style="align-items:flex-end"><label class="field" style="flex:1;min-width:220px;margin:0"><span>Name</span><input name="name" required maxlength="80" value="${esc(acct.name)}"></label><button class="btn">Save</button></div></form>` : ""}
<dl class="kv" style="margin-top:${admin ? "18px" : "0"}"><dt>Workspace ID</dt><dd class="mono small">${esc(acct.id)}</dd><dt>Owner</dt><dd>${esc((await ownerEmail(ctx, acct.id)) ?? "")}</dd><dt>Created</dt><dd>${esc(acct.createdAt.toISOString().slice(0, 10))}</dd><dt>Your role</dt><dd>${esc(u.role[0]!.toUpperCase() + u.role.slice(1))}</dd><dt>Plan</dt><dd>Free · <a href="mailto:support@waba.cloud?subject=waba.cloud%20Enterprise"><u>Talk to us about Enterprise</u></a></dd></dl>
</div></div>
<div class="card"><div class="hd"><div><h2>Your sessions</h2><p>Browsers signed in as ${esc(u.email)}.</p></div>${mine.length > 1 ? actionForm("/app/account/sessions/others", "Sign out other sessions", csrf, { confirm: "Click again to confirm" }) : ""}</div>
<table class="tbl"><thead><tr><th>Device</th><th class="opt">Signed in with</th><th>Last active</th><th></th></tr></thead><tbody>${mine
      .map((s) => `<tr><td>${esc(device(s.userAgent))}${s.id === u.sessionId ? ` ${badge("This browser", "ok", false)}` : ""}<div class="small muted">${esc(s.ip ?? "")}</div></td><td class="opt">${s.via === "google" ? "Google" : "Email code"}</td><td class="muted">${ago(s.lastSeenAt, ctx.now())}</td><td class="r">${s.id === u.sessionId ? "" : actionForm(`/app/account/sessions/${s.id}/end`, "Sign out", csrf)}</td></tr>`)
      .join("")}</tbody></table></div>
<div class="card"><div class="hd"><div><h2>Close account</h2><p>Disconnects your numbers from waba.cloud and deletes your data. Your WhatsApp Business Account stays with you at Meta.</p></div><a class="btn danger" href="mailto:support@waba.cloud?subject=Close%20my%20waba.cloud%20account%20${encodeURIComponent(acct.id)}">Email support</a></div></div>`;
    await page(req, res, { title: "Account", active: "account", body, flash, status });
  };
  r.get("/account", (req, res) => accountPage(req, res));
  r.post("/account/name", async (req, res) => {
    try {
      const u = (req as AuthedReq).user;
      await team.renameWorkspace(ctx, u.workspaceId, u, String(req.body.name ?? ""));
      (req as AuthedReq).user = { ...u, workspaceName: String(req.body.name).trim() };
      await accountPage(req, res, { tone: "ok", text: "Workspace renamed." });
    } catch (e) {
      await accountPage(req, res, { tone: "bad", text: e instanceof AppError ? e.message : "Something went wrong." }, 400);
    }
  });
  r.post("/account/sessions/others", async (req, res) => {
    await sessions.endOtherSessions(ctx, (req as AuthedReq).user);
    await accountPage(req, res, { tone: "ok", text: "Signed out of all other sessions." });
  });
  r.post("/account/sessions/:id/end", async (req, res) => {
    await sessions.endSession(ctx, (req as AuthedReq).user.userId, req.params.id);
    await accountPage(req, res, { tone: "ok", text: "Session signed out." });
  });

  app.use("/app", r);
}

// ─────────────────────────── helpers ───────────────────────────

const q = (v: unknown) => (typeof v === "string" && v.length ? v.slice(0, 200) : undefined);
const clean = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v && k !== "before")) as Record<string, string>;
const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};
const stat = (k: string, v: string, s = "") => `<div class="card stat"><div class="k">${esc(k)}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;

const qualityBadge = (q: string | null) =>
  q === "GREEN" ? badge("High", "ok") : q === "YELLOW" ? badge("Medium", "warn") : q === "RED" ? badge("Low", "bad") : badge("Not rated yet", "muted");
const statusBadge = (s: string | null) => (s === "CONNECTED" ? badge("Connected", "ok") : s ? badge(s[0] + s.slice(1).toLowerCase().replace(/_/g, " "), s === "FLAGGED" || s === "RESTRICTED" || s === "BANNED" ? "bad" : "warn") : badge("Pending", "muted"));
const nameBadge = (s: string | null) => (s === "APPROVED" ? badge("Approved", "ok") : s ? badge(s[0] + s.slice(1).toLowerCase().replace(/_/g, " "), s.includes("DECLINED") || s.includes("REJECT") ? "bad" : "info") : badge("—", "muted", false));
const tierLabel = (t: string | null) => {
  if (!t) return "—";
  const m = /TIER_(\w+)/.exec(t);
  if (!m) return t;
  return m[1] === "UNLIMITED" ? "Unlimited" : `${m[1]!.replace(/K$/, ",000")} / day`;
};
const msgStatus = (s: string) =>
  ({ delivered: badge("Delivered", "ok"), read: badge("Read", "ok"), sent: badge("Sent", "info"), accepted: badge("Accepted", "info"), failed: badge("Failed", "bad"), received: badge("Received", "info") })[s] ?? badge(s, "muted");
const deliveryBadge = (s: string) => ({ succeeded: badge("Delivered", "ok"), failed: badge("Failed", "bad"), pending: badge("Retrying", "warn"), cancelled: badge("Cancelled", "muted") })[s] ?? badge(s);

/** Phone numbers show with +; WhatsApp user ids (CC.xxxx) as they are. */
const fmtAddress = (a: string) => (/^\d+$/.test(a) ? "+" + a : a);

function preview(p: Record<string, unknown> | null, type: string): string {
  if (!p) return "(content removed after the retention period)";
  const t = (p.text as { body?: string } | undefined)?.body ?? (p.body as string | undefined);
  if (typeof t === "string") return t;
  const tpl = p.template as { name?: string } | undefined;
  if (tpl?.name) return `Template: ${tpl.name}`;
  const media = (p[type] as { caption?: string } | undefined)?.caption;
  if (media) return `${type}: ${media}`;
  const inter = p.interactive as { body?: { text?: string }; button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined;
  if (inter) return inter.body?.text ?? inter.button_reply?.title ?? inter.list_reply?.title ?? "Interactive";
  return type[0]!.toUpperCase() + type.slice(1);
}

function messageTable(rows: Awaited<ReturnType<typeof data.messagesPage>>, now: Date) {
  return `<table class="tbl"><thead><tr><th></th><th>Contact</th><th>Message</th><th>Status</th><th class="r">When</th></tr></thead><tbody>${rows
    .map(
      (m) =>
        `<tr class="link" data-href="/app/logs/messages/${esc(m.id)}"><td style="width:28px" title="${m.direction === "in" ? "Received" : "Sent"}">${icon(m.direction === "in" ? "arrowIn" : "arrowOut", `i ${m.direction === "in" ? "ink2" : ""}`)}</td><td class="mono small" style="white-space:nowrap">${esc(fmtAddress(m.address))}</td><td class="clip">${esc(preview(m.payload, m.type))}${m.status === "failed" && m.error ? `<div class="small" style="color:var(--bad)">${esc(String((m.error as { title?: string; message?: string; errors?: { title?: string }[] }).errors?.[0]?.title ?? (m.error as { message?: string }).message ?? "Failed")).slice(0, 80)}</div>` : ""}</td><td>${msgStatus(m.status)}</td><td class="r muted" style="white-space:nowrap">${when(m.createdAt, now)}</td></tr>`,
    )
    .join("")}</tbody></table>`;
}

function numberCard(n: Awaited<ReturnType<typeof data.numbersOverview>>[number], now: Date) {
  return `<a class="card num" href="/app/numbers/${encodeURIComponent(n.metaPhoneNumberId)}">
<div class="top"><span class="ph-ic">${icon("phone")}</span><div style="min-width:0"><div class="t1">${esc(n.displayPhoneNumber ?? n.metaPhoneNumberId)}</div><div class="t2">${esc(n.verifiedName ?? "")}${n.verifiedName ? " · " : ""}${n.mode === "coexistence" ? "Coexistence" : "Cloud API"}</div></div>
<div class="bdg">${statusBadge(n.status)}${qualityBadge(n.metaQualityRating).replace(/>([^<]+)<\/span>$/, "> Quality: $1</span>")}</div></div>
${n.marketingPausedReason ? `<div class="alert bad">${icon("alert")}<div><b>Marketing paused.</b> ${esc(n.marketingPausedReason)}</div></div>` : ""}
<div class="mets"><div>Sent · 24h<b>${n.sent24h.toLocaleString("en")}</b></div><div>Received · 24h<b>${n.received24h.toLocaleString("en")}</b></div><div>Limit<b>${esc(tierLabel(n.metaMessagingLimit))}</b></div><div>Last message<b>${n.lastMessageAt ? ago(n.lastMessageAt, now) : "—"}</b></div></div></a>`;
}

function actorLabel(actor: string, labels: Map<string, string>) {
  if (actor === "system") return `<span class="muted">waba.cloud</span>`;
  const [via, id = ""] = actor.split(/:(.*)/s);
  if (via === "web") return esc(id);
  if (via === "operator" || via === "admin") return `<span class="muted">waba.cloud support</span>`;
  const l = labels.get(id);
  return `${esc(l ?? (via === "api_key" ? "API key" : via === "oauth" ? "AI app" : actor))}`;
}

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}

function groupEvents() {
  return Object.entries(EVENT_TYPES).filter(([t]) => t !== "webhook.test" && t !== "meta.unhandled");
}

interface Suggestion {
  text: string;
  hot?: boolean;
}
function suggest(nums: Awaited<ReturnType<typeof data.numbersOverview>>, failing: { url: string }[], restricted: boolean, st: setup.SetupStatus): Suggestion[] {
  const out: Suggestion[] = [];
  if (!st.complete && st.next) out.push({ text: `Continue setting up WhatsApp on waba.cloud and take me through the next step (${st.next.title.toLowerCase()}).`, hot: true });
  if (restricted) out.push({ text: "Why is my waba.cloud account restricted, and what should I change?", hot: true });
  for (const e of failing.slice(0, 1)) out.push({ text: `My webhook to ${hostOf(e.url)} is failing. Look at the recent deliveries and tell me why.`, hot: true });
  for (const n of nums.filter((x) => x.metaQualityRating === "RED" || x.metaQualityRating === "YELLOW" || x.marketingPausedReason).slice(0, 1))
    out.push({ text: `The quality of ${n.displayPhoneNumber ?? "my number"} dropped. What caused it and how do I recover?`, hot: true });
  if (!nums.length) {
    if (st.complete || !st.next) out.push({ text: "Connect a WhatsApp number to my waba.cloud account." });
    out.push({ text: "Connect my existing WhatsApp Business app number and keep using the app." });
  } else {
    out.push({ text: "Send a test message to my own WhatsApp number." });
    out.push({ text: "Create an order confirmation template and submit it for approval." });
    out.push({ text: "Summarise yesterday's conversations and list anyone waiting on a reply." });
  }
  return out.slice(0, 4);
}

function launcher(accountName: string, s: Suggestion[]) {
  return `<div class="card launch"><div class="hd"><div><h2>Ask your agent</h2><p>Your AI does the work through waba.cloud.</p></div></div><div class="bd">
<textarea id="ask" placeholder="e.g. Send the order_shipped template to +91 98765 43210" aria-label="What should your agent do?"></textarea>
<div class="chips">${s.map((x) => `<button type="button" class="chip${x.hot ? " hot" : ""}" data-fill="${esc(x.text)}">${icon(x.hot ? "alert" : "spark")}<span>${esc(x.text)}</span></button>`).join("")}</div>
<div class="opens" data-ws="${esc(accountName)}">
<a class="btn solid" data-open="chatgpt" href="#" target="_blank" rel="noopener">${LOGOS.openai}Open in ChatGPT</a>
<a class="btn" data-open="claude" href="#" target="_blank" rel="noopener">${LOGOS.claude}Open in Claude</a>
<a class="btn" data-open="grok" href="#" target="_blank" rel="noopener">${LOGOS.grok}Open in Grok</a>
<button class="btn" type="button" id="copyask">${icon("copy")}Copy prompt</button>
</div>
<p class="hint">Opens with your request and a note to use waba.cloud. If the AI isn't connected yet, it reads the setup guide first.</p>
</div></div>`;
}

const LAUNCHER_JS = (site: string) => `
(function(){var ta=document.getElementById('ask');if(!ta)return;var ws=document.querySelector('.opens').dataset.ws;
function full(){var t=ta.value.trim()||ta.placeholder.replace(/^e\\.g\\. /,'');return t+'\\n\\n(Use my waba.cloud workspace "'+ws+'" through the waba.cloud connector. If it isn\\'t connected, read ${site}/setup.md first and set it up.)'}
var base={chatgpt:'https://chatgpt.com/?q=',claude:'https://claude.ai/new?q=',grok:'https://grok.com/?q='};
function upd(){var p=encodeURIComponent(full());document.querySelectorAll('[data-open]').forEach(function(a){a.href=base[a.dataset.open]+p})}
ta.addEventListener('input',upd);upd();
document.querySelectorAll('[data-fill]').forEach(function(b){b.addEventListener('click',function(){ta.value=b.dataset.fill;upd();ta.focus()})});
var c=document.getElementById('copyask');c.addEventListener('click',function(){navigator.clipboard.writeText(full()).then(function(){var o=c.innerHTML;c.textContent='Copied';setTimeout(function(){c.innerHTML=o},1400)})});
})();`;

const WHO: Record<string, string> = { agent: "Your agent", human: "You", meta: "Meta" };
const HUMAN_HINT: Partial<Record<setup.StepId, string>> = {
  connect_whatsapp: "Ask your agent to connect a number. You'll log in to Facebook and pick the number; nobody can do that part for you.",
  payment_method: `Add a card in <a href="https://business.facebook.com/wa/manage/home/" target="_blank" rel="noopener"><u>WhatsApp Manager</u></a>. Meta bills you directly for template messages; replies within 24h are free. Then tell your agent it's done.`,
  business_verification: `Start Business verification in <a href="https://business.facebook.com/settings/security" target="_blank" rel="noopener"><u>Meta Security Center</u></a> to raise how many people you can message each day.`,
};

function setupCard(st: setup.SetupStatus) {
  const shown = st.steps.filter((x) => x.status !== "not_needed");
  const items = shown
    .map((x) => {
      const isNext = st.next?.step === x.id;
      const ic = x.status === "done" ? icon("check") : x.status === "waiting" ? icon("clock") : x.status === "skipped" ? icon("skip") : icon("circle");
      const hint = x.status === "done" || x.status === "skipped" ? "" : x.who === "human" ? (HUMAN_HINT[x.id] ?? "") : x.who === "meta" ? esc(x.how ?? "") : isNext ? esc(x.why) : "";
      const tag =
        x.status === "done"
          ? ""
          : x.status === "waiting"
            ? badge(x.who === "human" ? "In progress" : "Waiting on Meta", "warn")
            : x.status === "skipped"
              ? badge("Skipped", "muted")
              : badge(WHO[x.who] ?? x.who, x.who === "human" ? "info" : "muted", false);
      return `<li class="${x.status}${isNext ? " next" : ""}"><span class="ic">${ic}</span><div style="min-width:0"><div class="t">${esc(x.title)}${x.required ? "" : ` <span class="muted small">· optional</span>`}</div>${hint ? `<div class="how">${hint}</div>` : ""}</div><span class="who">${tag}</span></li>`;
    })
    .join("");
  return `<div class="card" style="margin-bottom:20px"><div class="hd"><div><h2>Finish setup · ${esc(st.progress)}</h2><p>Your agent does most of this. Steps marked <b>You</b> need you${st.waiting_on_human.length ? ` (${st.waiting_on_human.length} now)` : ""}.</p></div></div><ul class="checklist">${items}</ul></div>`;
}

const REASON_LABEL: Record<compliance.SuppressionReason, string> = {
  opted_out: "Asked to stop",
  blocked: "Blocked",
  complaint: "Complaint",
  imported: "Imported list",
  erased: "Erased",
  manual: "Added by hand",
};
const reasonTone = (r: compliance.SuppressionReason) => (r === "opted_out" || r === "blocked" || r === "complaint" ? "warn" : r === "erased" ? "bad" : "muted");

const BC_LABEL: Record<string, [string, "ok" | "warn" | "bad" | "info" | "muted"]> = {
  draft: ["Draft", "muted"],
  scheduled: ["Scheduled", "info"],
  testing: ["Testing", "info"],
  awaiting_approval: ["Waiting for go-ahead", "warn"],
  running: ["Sending", "ok"],
  paused: ["Paused", "warn"],
  completed: ["Completed", "muted"],
  cancelled: ["Cancelled", "muted"],
};
const bcBadge = (s: string, by?: string | null) => {
  const [l, tone] = BC_LABEL[s] ?? [s, "muted"];
  return badge(s === "paused" && by === "system" ? "Paused automatically" : l, s === "paused" && by === "system" ? "bad" : tone);
};

async function qualitySection(ctx: Ctx, workspaceId: string, pn: string) {
  const r = await quality.qualityReport(ctx, workspaceId, { phone_number_id: pn, days: 7 });
  const num = r.numbers[0];
  const tot = num?.totals;
  const pc = (x: number) => `${Math.round(x * 1000) / 10}%`;
  const warnings = r.warnings.filter((w) => w.phone_number_id === pn || w.template);
  const tone = (s: string) => (s === "critical" ? "bad" : s === "warn" ? "warn" : "info");
  const list = warnings.length
    ? warnings.map((w) => `<div class="alert ${tone(w.severity) === "info" ? "warn" : tone(w.severity)}" style="margin:0 0 10px">${icon("alert")}<div><b>${esc(w.title)}.</b> ${esc(w.detail)}<div style="margin-top:4px"><b>What to do:</b> ${esc(w.what_to_do)}</div></div></div>`).join("")
    : `<p class="small ink2" style="margin:0">No warning signs in the last 24 hours.</p>`;
  const tpl = r.templates.slice(0, 6);
  return `<h2 class="sec">Quality · last 7 days</h2>
<div class="grid g4" style="margin-bottom:16px">
${stat("Delivered", tot ? pc(tot.rates.delivery) : "—", tot ? `${tot.delivered.toLocaleString("en")} of ${tot.sent.toLocaleString("en")} sent` : "Nothing sent yet")}
${stat("Read", tot ? pc(tot.rates.read) : "—", "of delivered")}
${stat("Replied", tot ? pc(tot.rates.reply) : "—", "within 24h")}
${stat("Opted out", tot ? pc(tot.rates.opt_out) : "—", "within 24h")}
</div>
<div class="grid g2"><div class="card"><div class="hd"><div><h2>Early warnings</h2><p>Signs that come before Meta lowers the rating or limit.</p></div></div><div class="bd">${list}</div></div>
<div class="card"><div class="hd"><div><h2>Templates</h2><p>How each template landed on this number.</p></div></div>${
    tpl.length
      ? `<table class="tbl"><thead><tr><th>Template</th><th class="r">Sent</th><th class="r">Read</th><th class="r opt">Replied</th><th class="r">Opt-out</th></tr></thead><tbody>${tpl
          .map((x) => `<tr><td class="mono small">${esc(x.template ?? "")}${x.meta_quality && x.meta_quality !== "GREEN" ? ` ${badge(x.meta_quality === "RED" ? "Low quality" : "Medium", x.meta_quality === "RED" ? "bad" : "warn")}` : ""}</td><td class="r">${x.sent.toLocaleString("en")}</td><td class="r">${pc(x.rates.read)}</td><td class="r opt">${pc(x.rates.reply)}</td><td class="r">${pc(x.rates.opt_out)}</td></tr>`)
          .join("")}</tbody></table>`
      : `<div class="bd">${empty("No templates sent yet", "Template results show up here after the first sends.")}</div>`
  }</div></div>`;
}
