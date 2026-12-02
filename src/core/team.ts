import { and, asc, desc, eq, isNull, lt } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { consumeInvite, getFlags } from "./safety.js";
import { audit } from "./accounts.js";

const { accounts, members } = schema;
export type Role = "owner" | "admin" | "member";
export const ROLES: Role[] = ["owner", "admin", "member"];
export const normEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Workspaces this email belongs to (joined or invited), owner first. */
export async function membershipsFor(ctx: Ctx, email: string) {
  const rows = await ctx.db
    .select({ m: members, a: accounts })
    .from(members)
    .innerJoin(accounts, eq(accounts.id, members.accountId))
    .where(eq(members.email, normEmail(email)))
    .orderBy(asc(members.createdAt));
  const rank = { owner: 0, admin: 1, member: 2 } as const;
  return rows.sort((x, y) => rank[x.m.role] - rank[y.m.role]);
}

export async function membership(ctx: Ctx, accountId: string, email: string) {
  return ctx.db.query.members.findFirst({ where: and(eq(members.accountId, accountId), eq(members.email, normEmail(email))) });
}

/**
 * The account a verified email signs in to. Uses an existing membership (owner first) and marks
 * invites as joined; otherwise creates a new account with this email as owner, subject to signup rules.
 */
export async function resolveAccount(ctx: Ctx, rawEmail: string, opts: { name?: string; invite?: string; via: string }) {
  const email = normEmail(rawEmail);
  const mine = await membershipsFor(ctx, email);
  if (mine.length) {
    const now = ctx.now();
    for (const { m } of mine) if (!m.joinedAt) await ctx.db.update(members).set({ joinedAt: now }).where(eq(members.id, m.id));
    const active = mine.find((r) => r.a.status === "active");
    if (!active) throw new AppError("account_suspended", "This account is suspended.", "Contact support.", 403);
    return active.a;
  }
  // Accounts created before the members table existed (the migration backfills, but stay safe).
  const legacy = await ctx.db.query.accounts.findFirst({ where: eq(accounts.email, email) });
  if (legacy) {
    await ctx.db.insert(members).values({ id: newId("mem"), accountId: legacy.id, email, role: "owner", joinedAt: ctx.now() }).onConflictDoNothing();
    if (legacy.status !== "active") throw new AppError("account_suspended", "This account is suspended.", "Contact support.", 403);
    return legacy;
  }
  if (ctx.cfg.SIGNUP_MODE === "closed" || (await getFlags(ctx, true)).signups_disabled) {
    throw new AppError("signups_closed", "New accounts are not being accepted right now.", "Existing accounts can still sign in.", 403);
  }
  if (ctx.cfg.SIGNUP_MODE === "invite" && !opts.invite) {
    throw new AppError("invite_required", "New accounts need an invite code.", "Start again with the invite code.", 403);
  }
  const name = opts.name?.trim() || email.split("@")[1] || email;
  const account = await ctx.db.transaction(async (tx) => {
    const [a] = await tx.insert(accounts).values({ id: newId("acct"), email, name }).returning();
    await tx.insert(members).values({ id: newId("mem"), accountId: a!.id, email, role: "owner", joinedAt: ctx.now() });
    if (opts.invite && ctx.cfg.SIGNUP_MODE === "invite") await consumeInvite(ctx, opts.invite, a!.id, tx);
    return a!;
  });
  await audit(ctx, account.id, "system", "account.created", account.id, { email, invite: Boolean(opts.invite), via: opts.via });
  return account;
}

export async function listMembers(ctx: Ctx, accountId: string) {
  return ctx.db.select().from(members).where(eq(members.accountId, accountId)).orderBy(asc(members.createdAt));
}

const canManage = (role: Role) => role === "owner" || role === "admin";

export async function inviteMember(ctx: Ctx, accountId: string, by: { email: string; role: Role }, input: { email: string; role: Role }) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can invite people.", undefined, 403);
  const email = normEmail(input.email);
  if (!EMAIL_RE.test(email)) throw new AppError("invalid_email", "That does not look like an email address.");
  if (input.role === "owner") throw new AppError("invalid_role", "There can only be one owner.");
  const existing = await membership(ctx, accountId, email);
  if (existing) throw new AppError("already_member", `${email} is already on this team.`);
  const count = (await listMembers(ctx, accountId)).length;
  if (count >= 50) throw new AppError("limit_reached", "A team can have at most 50 people.", "Contact support for more.");
  const [m] = await ctx.db.insert(members).values({ id: newId("mem"), accountId, email, role: input.role, invitedBy: by.email }).returning();
  const acct = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, accountId) });
  const site = ctx.cfg.PUBLIC_URL.replace("://mcp.", "://");
  await ctx.mailer.send(
    email,
    `${by.email} invited you to ${acct?.name ?? "a workspace"} on ${ctx.cfg.SERVICE_NAME}`,
    `${by.email} invited you to join ${acct?.name ?? "their workspace"} on ${ctx.cfg.SERVICE_NAME} as ${input.role === "admin" ? "an admin" : "a member"}.\n\nSign in with this email address to accept:\n${new URL("/login", site).href}\n\nIf you weren't expecting this, you can ignore this email.`,
  );
  await audit(ctx, accountId, `web:${by.email}`, "team.invited", email, { role: input.role });
  return m!;
}

async function target(ctx: Ctx, accountId: string, memberId: string) {
  const m = await ctx.db.query.members.findFirst({ where: and(eq(members.id, memberId), eq(members.accountId, accountId)) });
  if (!m) throw new AppError("not_found", "That person isn't on this team.", undefined, 404);
  return m;
}

export async function setRole(ctx: Ctx, accountId: string, by: { email: string; role: Role }, memberId: string, role: Role) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can change roles.", undefined, 403);
  if (role === "owner") throw new AppError("invalid_role", "Ownership can't be transferred here.", "Email support to transfer ownership.");
  const m = await target(ctx, accountId, memberId);
  if (m.role === "owner") throw new AppError("forbidden", "The owner's role can't be changed.", undefined, 403);
  await ctx.db.update(members).set({ role }).where(eq(members.id, m.id));
  await audit(ctx, accountId, `web:${by.email}`, "team.role_changed", m.email, { from: m.role, to: role });
}

export async function removeMember(ctx: Ctx, accountId: string, by: { email: string; role: Role }, memberId: string) {
  const m = await target(ctx, accountId, memberId);
  const self = m.email === normEmail(by.email);
  if (!self && !canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can remove people.", undefined, 403);
  if (m.role === "owner") throw new AppError("forbidden", "The owner can't be removed.", "Email support to transfer ownership or close the account.", 403);
  await ctx.db.delete(members).where(eq(members.id, m.id));
  // Signed-in sessions of that person on this workspace end now.
  await ctx.db
    .update(schema.webSessions)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(schema.webSessions.accountId, accountId), eq(schema.webSessions.email, m.email), isNull(schema.webSessions.revokedAt)));
  await audit(ctx, accountId, `web:${by.email}`, self ? "team.left" : "team.removed", m.email);
}

export async function renameAccount(ctx: Ctx, accountId: string, by: { email: string; role: Role }, name: string) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can rename the workspace.", undefined, 403);
  const n = name.trim();
  if (!n || n.length > 80) throw new AppError("invalid_name", "Use a name between 1 and 80 characters.");
  await ctx.db.update(accounts).set({ name: n }).where(eq(accounts.id, accountId));
  await audit(ctx, accountId, `web:${by.email}`, "account.renamed", accountId, { name: n });
}

export async function recentAudit(ctx: Ctx, accountId: string, q: { before?: number; limit?: number }) {
  const { auditLog } = schema;
  return ctx.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.accountId, accountId), q.before ? lt(auditLog.id, q.before) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(Math.min(q.limit ?? 50, 200));
}
