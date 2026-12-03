/**
 * "Continue with Google" for the console: OAuth 2.0 authorization code flow with PKCE and a state
 * cookie. We only read the verified email address (scopes: openid email profile).
 */
import { createHash, randomBytes } from "node:crypto";
import type { Ctx } from "../context.js";
import { siteOrigin } from "../config.js";
import { AppError } from "../lib/errors.js";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export const googleEnabled = (ctx: Ctx) => Boolean(ctx.cfg.GOOGLE_OAUTH_CLIENT_ID && ctx.cfg.GOOGLE_OAUTH_CLIENT_SECRET);
export const googleRedirectUri = (ctx: Ctx) => `${siteOrigin(ctx.cfg)}/login/google/callback`;

const b64url = (b: Buffer) => b.toString("base64url");

/** Returns the Google URL to send the browser to, and the value to keep in a short-lived cookie. */
export function googleStart(ctx: Ctx, next: string) {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: ctx.cfg.GOOGLE_OAUTH_CLIENT_ID!,
    redirect_uri: googleRedirectUri(ctx),
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.href, cookie: JSON.stringify({ state, verifier, next }) };
}

/** Exchanges the callback code for the person's verified email. */
export async function googleFinish(ctx: Ctx, q: { code?: string; state?: string; error?: string }, cookie: string | undefined) {
  if (q.error) throw new AppError("google_cancelled", q.error === "access_denied" ? "Google sign-in was cancelled." : `Google sign-in failed (${q.error}).`);
  let saved: { state: string; verifier: string; next: string };
  try {
    saved = JSON.parse(cookie ?? "");
  } catch {
    throw new AppError("google_state", "Your sign-in took too long or started in another browser.", "Try again.");
  }
  if (!q.code || !q.state || q.state !== saved.state) throw new AppError("google_state", "That sign-in link is no longer valid.", "Try again.");
  const tokenRes = await ctx.fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: q.code,
      client_id: ctx.cfg.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: ctx.cfg.GOOGLE_OAUTH_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(ctx),
      grant_type: "authorization_code",
      code_verifier: saved.verifier,
    }).toString(),
  });
  const tok = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!tokenRes.ok || !tok.access_token) throw new AppError("google_failed", "Google didn't confirm your sign-in.", "Try again, or use an email code.");
  const infoRes = await ctx.fetch(USERINFO_URL, { headers: { authorization: `Bearer ${tok.access_token}` } });
  const info = (await infoRes.json().catch(() => ({}))) as { email?: string; email_verified?: boolean; name?: string };
  if (!infoRes.ok || !info.email) throw new AppError("google_failed", "Google didn't share your email address.", "Try again, or use an email code.");
  if (info.email_verified !== true) throw new AppError("google_unverified", "That Google account's email isn't verified.", "Use an email code instead.");
  return { email: info.email.toLowerCase(), name: info.name, next: saved.next };
}
