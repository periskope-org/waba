import { and, eq, isNull, gt, desc } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newOtp, newSecret, sha256 } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { checkSignup, consumeInvite, getFlags } from "./safety.js";

const { accounts, emailChallenges, apiKeys, auditLog } = schema;
const CODE_TTL_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;

export const ALL_SCOPES = ["waba.read", "waba.manage", "messages.send", "templates.manage", "webhooks.manage"] as const;
export type Scope = (typeof ALL_SCOPES)[number];

const normEmail = (e: string) => e.trim().toLowerCase();

/**
 * Step 1 of signup or login. Emails a 6-digit code to the human. Same response whether or not the
 * email exists, so this can't be used to enumerate accounts.
 */
export async function startEmailChallenge(
  ctx: Ctx,
  input: { email: string; purpose: "signup" | "login"; name?: string; ip?: string; inviteCode?: string },
) {
  const email = normEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AppError("invalid_email", "That does not look like an email address.");
  const existing = await ctx.db.query.accounts.findFirst({ where: eq(accounts.email, email) });
  await checkSignup(ctx, { email, isNew: !existing, ip: input.ip, inviteCode: input.inviteCode });
  // Rate limit: at most 5 open challenges per email per 15 minutes.
  const recent = await ctx.db
    .select({ id: emailChallenges.id })
    .from(emailChallenges)
    .where(and(eq(emailChallenges.email, email), gt(emailChallenges.createdAt, new Date(ctx.now().getTime() - CODE_TTL_MS))));
  if (recent.length >= 5) throw new AppError("rate_limited", "Too many codes requested for this email.", "Wait 15 minutes, then try again.", 429);

  const code = newOtp();
  const id = newId("ch");
  await ctx.db.insert(emailChallenges).values({
    id,
    email,
    purpose: input.purpose,
    codeHash: sha256(`${id}:${code}`),
    meta: { name: input.name, ip: input.ip, invite: existing ? undefined : input.inviteCode?.trim() },
    expiresAt: new Date(ctx.now().getTime() + CODE_TTL_MS),
    createdAt: ctx.now(),
  });
  const isNew = !existing;
  const subject = `${ctx.cfg.SERVICE_NAME} verification code: ${code}`;
  const text = isNew
    ? `Your code to create a ${ctx.cfg.SERVICE_NAME} account is ${code}.\n\nAn AI agent or app requested this on your behalf. Only share this code with an agent you trust. It expires in 15 minutes.`
    : `Your ${ctx.cfg.SERVICE_NAME} sign-in code is ${code}.\n\nOnly share this code with an agent you trust. It expires in 15 minutes.`;
  await ctx.mailer.send(email, subject, text);
  return { challengeId: id, email, expiresInSeconds: CODE_TTL_MS / 1000 };
}

/** Step 2: verify the code. Creates the account on first use. Returns the account. */
export async function verifyEmailChallenge(ctx: Ctx, input: { challengeId: string; code: string }) {
  const ch = await ctx.db.query.emailChallenges.findFirst({ where: eq(emailChallenges.id, input.challengeId) });
  if (!ch || ch.consumedAt || ch.expiresAt < ctx.now()) {
    throw new AppError("code_expired", "This verification code has expired or was already used.", "Request a new code.");
  }
  if (ch.attempts >= MAX_ATTEMPTS) throw new AppError("too_many_attempts", "Too many wrong codes.", "Request a new code.", 429);
  if (sha256(`${ch.id}:${input.code.trim()}`) !== ch.codeHash) {
    await ctx.db.update(emailChallenges).set({ attempts: ch.attempts + 1 }).where(eq(emailChallenges.id, ch.id));
    throw new AppError("code_invalid", "That code is not correct.", "Ask the human to re-read the code from the email.");
  }
  await ctx.db.update(emailChallenges).set({ consumedAt: ctx.now() }).where(eq(emailChallenges.id, ch.id));

  let account = await ctx.db.query.accounts.findFirst({ where: eq(accounts.email, ch.email) });
  if (!account) {
    const name = (ch.meta?.name as string | undefined)?.trim() || ch.email.split("@")[1] || ch.email;
    const invite = ch.meta?.invite as string | undefined;
    if (ctx.cfg.SIGNUP_MODE === "closed" || (await getFlags(ctx, true)).signups_disabled) {
      throw new AppError("signups_closed", "New accounts are not being accepted right now.", "Existing accounts can still sign in.", 403);
    }
    if (ctx.cfg.SIGNUP_MODE === "invite" && !invite) {
      throw new AppError("invite_required", "New accounts need an invite code.", "Start again with the invite code.", 403);
    }
    account = await ctx.db.transaction(async (tx) => {
      const [a] = await tx.insert(accounts).values({ id: newId("acct"), email: ch.email, name }).returning();
      if (invite && ctx.cfg.SIGNUP_MODE === "invite") await consumeInvite(ctx, invite, a!.id, tx);
      return a!;
    });
    await audit(ctx, account!.id, "system", "account.created", account!.id, { email: ch.email, invite: Boolean(invite) });
  }
  if (account!.status !== "active") throw new AppError("account_suspended", "This account is suspended.", "Contact support.", 403);
  return account!;
}

export async function createApiKey(ctx: Ctx, accountId: string, name: string, scopes: string[] = [...ALL_SCOPES]) {
  const key = newSecret("wk_live");
  const [row] = await ctx.db
    .insert(apiKeys)
    .values({ id: newId("key"), accountId, name, prefix: key.slice(0, 14), hash: sha256(key), scopes })
    .returning();
  return { id: row!.id, name: row!.name, prefix: row!.prefix, scopes: row!.scopes, apiKey: key };
}

export async function listApiKeys(ctx: Ctx, accountId: string) {
  return ctx.db
    .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, scopes: apiKeys.scopes, lastUsedAt: apiKeys.lastUsedAt, createdAt: apiKeys.createdAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.accountId, accountId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(ctx: Ctx, accountId: string, keyId: string) {
  const res = await ctx.db
    .update(apiKeys)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.accountId, accountId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (!res.length) throw new AppError("not_found", `API key ${keyId} not found`, "Call apikey_list to see active keys.", 404);
  return { revoked: keyId };
}

export async function verifyApiKey(ctx: Ctx, key: string): Promise<Actor | null> {
  if (!key.startsWith("wk_")) return null;
  const row = await ctx.db.query.apiKeys.findFirst({ where: and(eq(apiKeys.hash, sha256(key)), isNull(apiKeys.revokedAt)) });
  if (!row) return null;
  const acct = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, row.accountId) });
  if (!acct || acct.status !== "active") return null;
  // Best-effort, coarse last-used tracking.
  if (!row.lastUsedAt || ctx.now().getTime() - row.lastUsedAt.getTime() > 60_000) {
    await ctx.db.update(apiKeys).set({ lastUsedAt: ctx.now() }).where(eq(apiKeys.id, row.id));
  }
  return { accountId: row.accountId, via: "api_key", credentialId: row.id, scopes: row.scopes };
}

export async function getAccount(ctx: Ctx, accountId: string) {
  const a = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, accountId) });
  if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
  return a;
}

export async function audit(ctx: Ctx, accountId: string, actor: string, action: string, target?: string, detail: Record<string, unknown> = {}) {
  await ctx.db.insert(auditLog).values({ accountId, actor, action, target, detail, createdAt: ctx.now() });
}

export const actorLabel = (a: Actor) => `${a.via}:${a.credentialId}`;

export function requireScope(actor: Actor, scope: Scope) {
  if (!actor.scopes.includes(scope)) {
    throw new AppError("insufficient_scope", `This credential lacks the '${scope}' scope.`, "Reconnect with the needed scope or use an API key that has it.", 403);
  }
}
