/**
 * Console sign-in on the website host (waba.cloud): the JSON routes the website's sign-in form uses,
 * Google sign-in, one-time links from agents, and sign-out. The pages themselves (/login, /app) are
 * the Next.js app (apps/web); a browser that lands on them here is redirected there.
 */
import express, { type Express, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { siteOrigin } from "../config.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import * as access from "../core/access.js";
import * as team from "../core/team.js";
import * as sessions from "../core/sessions.js";
import { googleEnabled, googleFinish, googleStart } from "../auth/google.js";
import { consumeLoginLink } from "../core/loginlinks.js";
import { cookies, sameOrigin } from "./console-api.js";

const COOKIE = sessions.SESSION_COOKIE;
const GOOGLE_COOKIE = "wc_google";

const safeNext = (n: unknown) => (typeof n === "string" && /^\/app(\/[\w\-/?=&.%]*)?$/.test(n) ? n : "/app");
const q = (v: unknown) => (typeof v === "string" && v.length ? v.slice(0, 200) : undefined);

/**
 * A bot fills in our sign-in form with strangers' addresses to flood their inboxes. It sends its user agent wrapped in
 * a quote mark, which no browser does.
 */
const isFormBot = (req: Request) => /^["']/.test(req.get("user-agent") ?? "");

export function mountAuth(app: Express, ctx: Ctx) {
  const form = express.urlencoded({ extended: false, limit: "8kb" });
  const jsonBody = express.json({ limit: "8kb" });
  const secure = ctx.cfg.PUBLIC_URL.startsWith("https://");
  const cookieOpts = (maxAgeMs: number) => ({ httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: maxAgeMs });
  const toSite = (req: Request, res: Response) => res.redirect(302, `${siteOrigin(ctx.cfg)}${req.originalUrl}`);

  // Sign-in belongs to the site host (waba.cloud), not the MCP host, so the session cookie lands there.
  app.use(["/login", "/logout"], (req, res, next) => {
    if (req.hostname.startsWith("mcp.") && req.method === "GET") return toSite(req, res);
    next();
  });
  // The sign-in page, the page a one-time link opens, and the console are the website's.
  app.get(["/login", "/login/link/:token", "/app", "/app/*rest"], toSite);
  app.get("/login.md", (_req, res) => res.redirect(301, "/setup.md"));

  const startSession = async (req: Request, res: Response, email: string, workspaceId: string, via: "email" | "google" | "link", next: string) => {
    const token = await sessions.createSession(ctx, { email, workspaceId, via, ip: req.ip, userAgent: req.get("user-agent") });
    res.cookie(COOKIE, token, cookieOpts(sessions.SESSION_TTL_MS));
    res.redirect(303, safeNext(next));
  };

  // ── Sign-in links from an agent (console_login_link). The website's /login/link/<token> page posts
  // the token here, so link scanners that prefetch the GET can't use it up.
  app.post("/login/link", form, async (req, res) => {
    res.set("cache-control", "no-store");
    try {
      const l = await consumeLoginLink(ctx, String(req.body?.token ?? ""));
      await startSession(req, res, l.email, l.workspaceId, "link", "/app");
    } catch (e) {
      res.redirect(303, `/login?error=${encodeURIComponent(e instanceof AppError ? e.message : "That link didn't work. Sign in with your email.")}`);
    }
  });

  // ── JSON sign-in for the website's sign-in form. Same-origin only (x-forwarded-host counts, so the
  // Next app can proxy these).
  const jsonErr = (res: Response, e: unknown) => {
    if (!(e instanceof AppError)) ctx.log.error({ err: e, path: res.req?.path }, "sign-in request failed");
    return res.status(e instanceof AppError ? e.status : 500).json({ error: e instanceof AppError ? e.toJSON() : { code: "internal_error", message: "Something went wrong. Try again." } });
  };
  app.get("/login/state.json", async (req, res) => {
    res.set("cache-control", "no-store");
    const u = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    res.json({ signed_in: !!u, google: googleEnabled(ctx), invite_only: ctx.cfg.SIGNUP_MODE === "invite" });
  });
  app.post("/login/email.json", jsonBody, async (req, res) => {
    if (!sameOrigin(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Cross-site request." } });
    if (isFormBot(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Automated sign-in requests aren't allowed." } });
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
      // verifyEmailChallenge resolves the account by the challenge's own email.
      const ch = await ctx.db.query.loginCodes.findFirst({ where: eq(schema.loginCodes.id, challenge) });
      const token = await sessions.createSession(ctx, { email: ch!.email, workspaceId: acct.id, via: "email", ip: req.ip, userAgent: req.get("user-agent") });
      res.cookie(COOKIE, token, cookieOpts(sessions.SESSION_TTL_MS));
      res.json({ next: "/app" });
    } catch (e) {
      jsonErr(res, e);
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

  // ── Sign out (the console itself uses POST /api/console/logout). Same-origin only.
  app.post("/logout", async (req, res) => {
    if (!sameOrigin(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Cross-site request." } });
    const u = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    if (u) await sessions.endSession(ctx, u.userId, u.sessionId);
    res.clearCookie(COOKIE, { path: "/" });
    res.redirect(303, "/login");
  });
}
