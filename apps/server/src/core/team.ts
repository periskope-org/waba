import { and, asc, desc, eq, isNull, lt } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { consumeInvite, getFlags } from "./safety.js";
import { audit } from "./access.js";

const { workspaces, workspaceMembers, users } = schema;
export type Role = "owner" | "admin" | "member";
export const ROLES: Role[] = ["owner", "admin", "member"];
export const normEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The user with this email, created if needed (invites and first sign-in create users). */
export async function userFor(ctx: Ctx, rawEmail: string, opts: { create?: boolean; name?: string } = {}) {
  const email = normEmail(rawEmail);
  const found = await ctx.db.query.users.findFirst({ where: eq(users.email, email) });
  if (found || !opts.create) return found ?? null;
  await ctx.db.insert(users).values({ id: newId("usr"), email, name: opts.name ?? null }).onConflictDoNothing();
  return (await ctx.db.query.users.findFirst({ where: eq(users.email, email) }))!;
}

const memberCols = {
  id: workspaceMembers.id,
  workspaceId: workspaceMembers.workspaceId,
  userId: workspaceMembers.userId,
  email: users.email,
  role: workspaceMembers.role,
  invitedBy: workspaceMembers.invitedBy,
  joinedAt: workspaceMembers.joinedAt,
  createdAt: workspaceMembers.createdAt,
};
export type Member = { id: string; workspaceId: string; userId: string; email: string; role: Role; invitedBy: string | null; joinedAt: Date | null; createdAt: Date };

/** Workspaces this email belongs to (joined or invited), owner first. */
export async function membershipsFor(ctx: Ctx, email: string) {
  const rows = await ctx.db
    .select({ m: memberCols, a: workspaces })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(users.email, normEmail(email)))
    .orderBy(asc(workspaceMembers.createdAt));
  const rank = { owner: 0, admin: 1, member: 2 } as const;
  return rows.sort((x, y) => rank[x.m.role] - rank[y.m.role]) as Array<{ m: Member; a: typeof workspaces.$inferSelect }>;
}

export async function membership(ctx: Ctx, workspaceId: string, email: string): Promise<Member | undefined> {
  const [m] = await ctx.db
    .select(memberCols)
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(users.email, normEmail(email))));
  return m as Member | undefined;
}

/**
 * The workspace a verified email signs in to. Uses an existing membership (owner first) and marks
 * invites as joined; otherwise creates a new account with this email as owner, subject to signup rules.
 */
export async function resolveWorkspace(ctx: Ctx, rawEmail: string, opts: { name?: string; invite?: string; via: string }) {
  const email = normEmail(rawEmail);
  const user = (await userFor(ctx, email, { create: true }))!;
  await ctx.db.update(users).set({ lastLoginAt: ctx.now(), updatedAt: ctx.now() }).where(eq(users.id, user.id));
  const mine = await membershipsFor(ctx, email);
  if (mine.length) {
    const now = ctx.now();
    for (const { m } of mine) if (!m.joinedAt) await ctx.db.update(workspaceMembers).set({ joinedAt: now }).where(eq(workspaceMembers.id, m.id));
    const active = mine.find((r) => r.a.status === "active");
    if (!active) throw new AppError("account_suspended", "This account is suspended.", "Contact support.", 403);
    return active.a;
  }
  if (ctx.cfg.SIGNUP_MODE === "closed" || (await getFlags(ctx, true)).signups_disabled) {
    throw new AppError("signups_closed", "New workspaces are not being accepted right now.", "Existing workspaces can still sign in.", 403);
  }
  if (ctx.cfg.SIGNUP_MODE === "invite" && !opts.invite) {
    throw new AppError("invite_required", "New workspaces need an invite code.", "Start again with the invite code.", 403);
  }
  const name = opts.name?.trim() || email.split("@")[1] || email;
  const account = await ctx.db.transaction(async (tx) => {
    const [a] = await tx.insert(workspaces).values({ id: newId("ws"), name, createdBy: `user:${user.id}` }).returning();
    await tx.insert(workspaceMembers).values({ id: newId("mem"), workspaceId: a!.id, userId: user.id, role: "owner", joinedAt: ctx.now() });
    if (opts.invite && ctx.cfg.SIGNUP_MODE === "invite") await consumeInvite(ctx, opts.invite, a!.id, tx);
    return a!;
  });
  await audit(ctx, account.id, "system", "workspace.created", account.id, { email, invite: Boolean(opts.invite), via: opts.via });
  return account;
}

export async function listMembers(ctx: Ctx, workspaceId: string): Promise<Member[]> {
  return (await ctx.db
    .select(memberCols)
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(workspaceMembers.createdAt))) as Member[];
}

const canManage = (role: Role) => role === "owner" || role === "admin";

export async function inviteMember(ctx: Ctx, workspaceId: string, by: { email: string; role: Role }, input: { email: string; role: Role }) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can invite people.", undefined, 403);
  const email = normEmail(input.email);
  if (!EMAIL_RE.test(email)) throw new AppError("invalid_email", "That does not look like an email address.");
  if (input.role === "owner") throw new AppError("invalid_role", "There can only be one owner.");
  const existing = await membership(ctx, workspaceId, email);
  if (existing) throw new AppError("already_member", `${email} is already on this team.`);
  const count = (await listMembers(ctx, workspaceId)).length;
  if (count >= 50) throw new AppError("limit_reached", "A team can have at most 50 people.", "Contact support for more.");
  const invitee = (await userFor(ctx, email, { create: true }))!;
  const [row] = await ctx.db.insert(workspaceMembers).values({ id: newId("mem"), workspaceId, userId: invitee.id, role: input.role, invitedBy: `web:${by.email}` }).returning();
  const m: Member = { ...row!, email };
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) });
  const site = ctx.cfg.PUBLIC_URL.replace("://mcp.", "://");
  await ctx.mailer.send(
    email,
    `${by.email} invited you to ${acct?.name ?? "a workspace"} on ${ctx.cfg.SERVICE_NAME}`,
    `${by.email} invited you to join ${acct?.name ?? "their workspace"} on ${ctx.cfg.SERVICE_NAME} as ${input.role === "admin" ? "an admin" : "a member"}.\n\nSign in with this email address to accept:\n${new URL("/login", site).href}\n\nIf you weren't expecting this, you can ignore this email.`,
  );
  await audit(ctx, workspaceId, `web:${by.email}`, "team.invited", email, { role: input.role });
  return m;
}

async function target(ctx: Ctx, workspaceId: string, memberId: string) {
  const m = (await listMembers(ctx, workspaceId)).find((x) => x.id === memberId);
  if (!m) throw new AppError("not_found", "That person isn't on this team.", undefined, 404);
  return m;
}

export async function setRole(ctx: Ctx, workspaceId: string, by: { email: string; role: Role }, memberId: string, role: Role) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can change roles.", undefined, 403);
  if (role === "owner") throw new AppError("invalid_role", "Ownership can't be transferred here.", "Email support to transfer ownership.");
  const m = await target(ctx, workspaceId, memberId);
  if (m.role === "owner") throw new AppError("forbidden", "The owner's role can't be changed.", undefined, 403);
  await ctx.db.update(workspaceMembers).set({ role }).where(eq(workspaceMembers.id, m.id));
  await audit(ctx, workspaceId, `web:${by.email}`, "team.role_changed", m.email, { from: m.role, to: role });
}

export async function removeMember(ctx: Ctx, workspaceId: string, by: { email: string; role: Role }, memberId: string) {
  const m = await target(ctx, workspaceId, memberId);
  const self = m.email === normEmail(by.email);
  if (!self && !canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can remove people.", undefined, 403);
  if (m.role === "owner") throw new AppError("forbidden", "The owner can't be removed.", "Email support to transfer ownership or close the account.", 403);
  await ctx.db.delete(workspaceMembers).where(eq(workspaceMembers.id, m.id));
  // Signed-in sessions of that person on this workspace end now.
  await ctx.db
    .update(schema.sessions)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(schema.sessions.workspaceId, workspaceId), eq(schema.sessions.userId, m.userId), isNull(schema.sessions.revokedAt)));
  await audit(ctx, workspaceId, `web:${by.email}`, self ? "team.left" : "team.removed", m.email);
}

export async function renameWorkspace(ctx: Ctx, workspaceId: string, by: { email: string; role: Role }, name: string) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can rename the workspace.", undefined, 403);
  const n = name.trim();
  if (!n || n.length > 80) throw new AppError("invalid_name", "Use a name between 1 and 80 characters.");
  await ctx.db.update(workspaces).set({ name: n }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, `web:${by.email}`, "workspace.renamed", workspaceId, { name: n });
}

export async function recentAudit(ctx: Ctx, workspaceId: string, q: { before?: number; limit?: number }) {
  const { auditLog } = schema;
  return ctx.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.workspaceId, workspaceId), q.before ? lt(auditLog.id, q.before) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(Math.min(q.limit ?? 50, 200));
}

export async function userEmail(ctx: Ctx, userId: string) {
  return (await ctx.db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { email: true } }))?.email ?? null;
}
