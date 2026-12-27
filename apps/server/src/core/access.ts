import { and, count, eq, inArray, isNull, gt, lt, ne, desc, sql } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newOtp, newSecret, sha256 } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { InvalidRecipientError } from "../lib/mailer.js";
import { checkSignup } from "./safety.js";
import { EMAIL_RE, membershipsFor, resolveWorkspace } from "./team.js";

const { workspaces, loginCodes, apiKeys, auditLog } = schema;
const CODE_TTL_MS = 15 * 60_000;
const DAY_MS = 86400_000;
const MAX_ATTEMPTS = 5;

export const ALL_SCOPES = ["whatsapp.read", "whatsapp.manage", "messages.send", "templates.manage", "webhooks.manage"] as const;
export type Scope = (typeof ALL_SCOPES)[number];

/** What a person's role allows: owners and admins get every scope, members can only read. Used for console, assistant and OAuth grants alike. */
export function scopesForRole(role: string): Scope[] {
  return role === "owner" || role === "admin" ? [...ALL_SCOPES] : ["whatsapp.read"];
}

const normEmail = (e: string) => e.trim().toLowerCase();

/**
 * Step 1 of signup or login. Emails a 6-digit code to the human. Same response whether or not the
 * email exists, so this can't be used to enumerate workspaces.
 */
export async function startEmailChallenge(
  ctx: Ctx,
  input: { email: string; purpose: "signup" | "login"; name?: string; ip?: string; inviteCode?: string },
) {
  const email = normEmail(input.email);
  if (!EMAIL_RE.test(email)) throw new AppError("invalid_email", "That doesn't look like an email address. Check it for typos, such as two dots in a row.");
  const existing = (await membershipsFor(ctx, email)).length > 0;
  const code = newOtp();
  const id = newId("code");
  // Count and insert under a lock per IP and per email, so requests sent at the same moment can't all pass the limits.
  await ctx.db.transaction(async (tx) => {
    if (input.ip) await tx.execute(sql`select pg_advisory_xact_lock(727002, hashtext(${input.ip}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(727003, hashtext(${email}))`);
    await checkSignup({ ...ctx, db: tx }, { email, isNew: !existing, ip: input.ip, inviteCode: input.inviteCode });
    const now = ctx.now().getTime();
    const recent = await tx
      .select({ id: loginCodes.id })
      .from(loginCodes)
      .where(and(eq(loginCodes.email, email), gt(loginCodes.createdAt, new Date(now - CODE_TTL_MS))));
    if (recent.length >= 5) throw new AppError("rate_limited", "Too many codes requested for this email.", "Wait 15 minutes, then try again.", 429);
    // Console links share this table but aren't codes, so they don't use up the day's allowance.
    const today = await tx
      .select({ id: loginCodes.id })
      .from(loginCodes)
      .where(and(eq(loginCodes.email, email), ne(loginCodes.purpose, "link"), gt(loginCodes.createdAt, new Date(now - DAY_MS))));
    if (today.length >= ctx.cfg.LIMIT_LOGIN_CODES_PER_EMAIL_PER_DAY) {
      throw new AppError("rate_limited", "Too many codes requested for this email today.", "Try again tomorrow, or contact support.", 429);
    }
    await tx.insert(loginCodes).values({
      id,
      email,
      purpose: input.purpose,
      codeHash: sha256(`${id}:${code}`),
      meta: { name: input.name, ip: input.ip, invite: existing ? undefined : input.inviteCode?.trim() },
      expiresAt: new Date(now + CODE_TTL_MS),
      createdAt: new Date(now),
    });
  });
  const isNew = !existing;
  const subject = `${ctx.cfg.SERVICE_NAME} verification code: ${code}`;
  const text = isNew
    ? `Your code to create a ${ctx.cfg.SERVICE_NAME} account is ${code}.\n\nAn AI agent or app requested this on your behalf. Only share this code with an agent you trust. It expires in 15 minutes.`
    : `Your ${ctx.cfg.SERVICE_NAME} sign-in code is ${code}.\n\nOnly share this code with an agent you trust. It expires in 15 minutes.`;
  try {
    await ctx.mailer.send(email, subject, text);
  } catch (e) {
    // The provider refused the address itself (a case the check above missed): say so instead of a server error.
    if (e instanceof InvalidRecipientError) throw new AppError("invalid_email", "That email address can't receive mail. Check it for typos.");
    throw e;
  }
  return { challengeId: id, email, expiresInSeconds: CODE_TTL_MS / 1000 };
}

/** Step 2: verify the code. Creates the user and workspace on first use. Returns the workspace and the verified email. */
export async function verifyEmailChallenge(ctx: Ctx, input: { challengeId: string; code: string }) {
  const ch = await ctx.db.query.loginCodes.findFirst({ where: eq(loginCodes.id, input.challengeId) });
  if (!ch || ch.consumedAt || ch.expiresAt < ctx.now()) {
    throw new AppError("code_expired", "This verification code has expired or was already used.", "Request a new code.");
  }
  // Take one of the tries before comparing, in one statement, so guesses sent at the same moment can't share a try.
  const [tried] = await ctx.db
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(and(eq(loginCodes.id, ch.id), lt(loginCodes.attempts, MAX_ATTEMPTS)))
    .returning({ id: loginCodes.id });
  if (!tried) throw new AppError("too_many_attempts", "Too many wrong codes.", "Request a new code.", 429);
  if (sha256(`${ch.id}:${input.code.trim()}`) !== ch.codeHash) {
    throw new AppError("code_invalid", "That code is not correct.", "Ask the human to re-read the code from the email.");
  }
  const [used] = await ctx.db
    .update(loginCodes)
    .set({ consumedAt: ctx.now() })
    .where(and(eq(loginCodes.id, ch.id), isNull(loginCodes.consumedAt)))
    .returning({ id: loginCodes.id });
  if (!used) throw new AppError("code_expired", "This verification code has expired or was already used.", "Request a new code.");

  const workspace = await resolveWorkspace(ctx, ch.email, { name: ch.meta?.name as string | undefined, invite: ch.meta?.invite as string | undefined, via: "email" });
  if (workspace.status !== "active") throw new AppError("workspace_suspended", "This workspace is suspended.", "Contact support.", 403);
  return { ...workspace, email: ch.email };
}

export async function createApiKey(ctx: Ctx, workspaceId: string, name: string, scopes: string[] = [...ALL_SCOPES], createdBy?: string) {
  const key = newSecret("wk_live");
  const [row] = await ctx.db
    .insert(apiKeys)
    .values({ id: newId("key"), workspaceId, name, prefix: key.slice(0, 14), keyHash: sha256(key), scopes, createdBy })
    .returning();
  return { id: row!.id, name: row!.name, prefix: row!.prefix, scopes: row!.scopes, apiKey: key };
}

export async function listApiKeys(ctx: Ctx, workspaceId: string) {
  return ctx.db
    .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, scopes: apiKeys.scopes, lastUsedAt: apiKeys.lastUsedAt, createdAt: apiKeys.createdAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(ctx: Ctx, workspaceId: string, keyId: string) {
  const res = await ctx.db
    .update(apiKeys)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (!res.length) throw new AppError("not_found", `API key ${keyId} not found`, "Call apikey_list to see active keys.", 404);
  return { revoked: keyId };
}

export async function verifyApiKey(ctx: Ctx, key: string): Promise<Actor | null> {
  if (!key.startsWith("wk_")) return null;
  const row = await ctx.db.query.apiKeys.findFirst({ where: and(eq(apiKeys.keyHash, sha256(key)), isNull(apiKeys.revokedAt)) });
  if (!row) return null;
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, row.workspaceId) });
  if (!acct || acct.status !== "active") return null;
  // Best-effort, coarse last-used tracking.
  if (!row.lastUsedAt || ctx.now().getTime() - row.lastUsedAt.getTime() > 60_000) {
    await ctx.db.update(apiKeys).set({ lastUsedAt: ctx.now() }).where(eq(apiKeys.id, row.id));
  }
  return { workspaceId: row.workspaceId, via: "api_key", credentialId: row.id, scopes: row.scopes };
}

export async function getWorkspace(ctx: Ctx, workspaceId: string) {
  const a = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) });
  if (!a) throw new AppError("not_found", "Workspace not found", undefined, 404);
  return a;
}

export async function audit(ctx: Ctx, workspaceId: string, actor: string, action: string, target?: string, detail: Record<string, unknown> = {}) {
  await ctx.db.insert(auditLog).values({ workspaceId, actor, action, target, detail, createdAt: ctx.now() });
}

/**
 * Record an email a workspace is about to send someone, or refuse it. The audit log is the count: `actions` are the
 * entries that count towards both limits. Counted and recorded under a lock, so simultaneous calls can't all pass.
 */
export async function claimEmail(
  ctx: Ctx,
  o: { workspaceId: string; actor: string; action: string; actions: string[]; to: string; detail?: Record<string, unknown>; perAddress: { max: number; minutes: number }; perDay: number; refusal: [message: string, hint: string] },
) {
  await ctx.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727004, hashtext(${o.workspaceId}))`);
    const sent = async (sinceMs: number, to?: string) => {
      const [r] = await tx
        .select({ n: count() })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, o.workspaceId),
            inArray(auditLog.action, o.actions),
            to ? eq(auditLog.target, to) : undefined,
            gt(auditLog.createdAt, new Date(ctx.now().getTime() - sinceMs)),
          ),
        );
      return r?.n ?? 0;
    };
    if ((await sent(o.perAddress.minutes * 60_000, o.to)) >= o.perAddress.max) throw new AppError("rate_limited", ...o.refusal, 429);
    if ((await sent(DAY_MS)) >= o.perDay) throw new AppError("rate_limited", `This workspace has sent ${o.perDay} of these emails in the last 24 hours.`, "Try again tomorrow, or contact support.", 429);
    await audit({ ...ctx, db: tx }, o.workspaceId, o.actor, o.action, o.to, o.detail);
  });
}

export const actorLabel = (a: Actor) => `${a.via}:${a.credentialId}`;

export function requireScope(actor: Actor, scope: Scope) {
  if (!actor.scopes.includes(scope)) {
    throw new AppError("insufficient_scope", `This credential lacks the '${scope}' scope.`, "Reconnect with the needed scope or use an API key that has it.", 403);
  }
}
