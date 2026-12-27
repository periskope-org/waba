import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { consumeInvite, getFlags } from "./safety.js";
import { audit, claimEmail } from "./access.js";

const { workspaces, workspaceMembers, users } = schema;
export type Role = "owner" | "admin" | "member";
export const ROLES: Role[] = ["owner", "admin", "member"];
export const normEmail = (e: string) => e.trim().toLowerCase();
/** name@domain.tld, with no spaces, and no dot at either end of a part or two in a row (mail providers refuse those). */
export const EMAIL_RE = /^[^@\s.]+(\.[^@\s.]+)*@[^@\s.]+(\.[^@\s.]+)+$/;

/**
 * Free and personal email providers. A signup from one of these says nothing about the business, so the
 * workspace isn't named after the domain ("gmail.com") and the console shows "waba.cloud" instead.
 */
const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com", "yahoo.com", "yahoo.co.uk", "yahoo.co.in",
  "ymail.com", "rocketmail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "protonmail.ch", "pm.me",
  "zoho.com", "zohomail.com", "gmx.com", "gmx.net", "gmx.de", "web.de", "mail.com", "yandex.com", "yandex.ru", "mail.ru", "qq.com",
  "163.com", "126.com", "rediffmail.com", "fastmail.com", "hey.com", "tutanota.com", "tuta.io",
]);

/** True for a free or personal email provider's domain (gmail.com, outlook.com, proton.me, …). */
export const isPersonalEmailDomain = (domain: string) => PERSONAL_EMAIL_DOMAINS.has(domain.trim().toLowerCase());

/**
 * The name a new workspace gets when the signup didn't give one: the company's email domain, or for a
 * personal address (gmail.com and the like) "<local part>'s workspace", so it's never named "gmail.com".
 */
export function defaultWorkspaceName(email: string) {
  const [local = "", domain = ""] = normEmail(email).split("@");
  if (!domain) return email;
  if (!isPersonalEmailDomain(domain)) return domain;
  return `${local.split("+")[0] || local}'s workspace`;
}

/**
 * Whether a workspace still has the name it was given automatically for a personal email signup, either
 * today's ("sam's workspace") or the older one ("gmail.com"). The console shows "waba.cloud" for those.
 */
export function hasPersonalDefaultName(name: string, ownerEmail: string | null | undefined) {
  if (isPersonalEmailDomain(name)) return true;
  if (!ownerEmail) return false;
  const domain = normEmail(ownerEmail).split("@")[1] ?? "";
  return isPersonalEmailDomain(domain) && name === defaultWorkspaceName(ownerEmail);
}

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
  const name = opts.name?.trim() || defaultWorkspaceName(email);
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

/**
 * The person making a team change. `actor` is the audit label: `web:<email>` from the console (the
 * default), or the tool's actor label (`oauth:<client>`, `console_agent:<email>`) when it came through a tool.
 */
export type By = { email: string; role: Role; actor?: string };
const auditActor = (by: By) => by.actor ?? `web:${by.email}`;

/** The signed-in person behind a tool call, with their role here. Team changes need one: API keys belong to no one. */
export async function personFor(ctx: Ctx, actor: Actor): Promise<By> {
  if (!actor.userId) {
    throw new AppError(
      "person_required",
      "Team changes need a signed-in person, and an API key doesn't belong to one.",
      "Ask an owner or admin to do this in the console (Team), or connect with OAuth as them.",
      403,
    );
  }
  const [m] = await ctx.db
    .select({ email: users.email, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, actor.workspaceId), eq(workspaceMembers.userId, actor.userId)));
  if (!m) throw new AppError("forbidden", "You're no longer a member of this workspace.", undefined, 403);
  return { email: m.email, role: m.role as Role, actor: `${actor.via}:${actor.credentialId}` };
}

/** A member or pending invite, by id (mem_…) or email. */
export async function findMember(ctx: Ctx, workspaceId: string, idOrEmail: string) {
  const key = idOrEmail.trim();
  const m = (await listMembers(ctx, workspaceId)).find((x) => x.id === key || x.email === normEmail(key));
  if (!m) throw new AppError("not_found", `${key} isn't on this team.`, "Call team_list to see members and pending invites.", 404);
  return m;
}

async function sendInvite(ctx: Ctx, workspaceId: string, inviter: string, email: string, role: Role) {
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) });
  const site = ctx.cfg.PUBLIC_URL.replace("://mcp.", "://");
  await ctx.mailer.send(
    email,
    `${inviter} invited you to ${acct?.name ?? "a workspace"} on ${ctx.cfg.SERVICE_NAME}`,
    `${inviter} invited you to join ${acct?.name ?? "their workspace"} on ${ctx.cfg.SERVICE_NAME} as ${role === "admin" ? "an admin" : "a member"}.\n\nSign in with this email address to accept:\n${new URL("/login", site).href}\n\nIf you weren't expecting this, you can ignore this email.`,
  );
}

/** One invite email per address every 10 minutes, whether it's a new invite, a resend, or an invite after a removal; 50 a day in all. */
const claimInviteEmail = (ctx: Ctx, workspaceId: string, by: By, email: string, role: Role, action: "team.invited" | "team.invite_resent") =>
  claimEmail(ctx, {
    workspaceId,
    actor: auditActor(by),
    action,
    actions: ["team.invited", "team.invite_resent"],
    to: email,
    detail: { role },
    perAddress: { max: 1, minutes: 10 },
    perDay: 50,
    refusal: [`The invite to ${email} was sent in the last 10 minutes.`, "Wait 10 minutes before sending it again."],
  });

export async function inviteMember(ctx: Ctx, workspaceId: string, by: By, input: { email: string; role: Role }) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can invite people.", undefined, 403);
  const email = normEmail(input.email);
  if (!EMAIL_RE.test(email)) throw new AppError("invalid_email", "That doesn't look like an email address. Check it for typos, such as two dots in a row.");
  if (input.role === "owner") throw new AppError("invalid_role", "There can only be one owner.");
  const existing = await membership(ctx, workspaceId, email);
  if (existing) throw new AppError("already_member", `${email} is already on this team.`);
  const count = (await listMembers(ctx, workspaceId)).length;
  if (count >= 50) throw new AppError("limit_reached", "A team can have at most 50 people.", "Contact support for more.");
  await claimInviteEmail(ctx, workspaceId, by, email, input.role, "team.invited");
  const invitee = (await userFor(ctx, email, { create: true }))!;
  const [row] = await ctx.db.insert(workspaceMembers).values({ id: newId("mem"), workspaceId, userId: invitee.id, role: input.role, invitedBy: `web:${by.email}` }).returning();
  const m: Member = { ...row!, email };
  await sendInvite(ctx, workspaceId, by.email, email, input.role);
  return m;
}

/** Sends a pending invite's email again. At most once every 10 minutes per invite. */
export async function resendInvite(ctx: Ctx, workspaceId: string, by: By, memberId: string) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can resend invites.", undefined, 403);
  const m = await target(ctx, workspaceId, memberId);
  if (m.joinedAt) throw new AppError("already_joined", `${m.email} has already joined.`, "Nothing to resend.", 409);
  await claimInviteEmail(ctx, workspaceId, by, m.email, m.role, "team.invite_resent");
  await sendInvite(ctx, workspaceId, by.email, m.email, m.role);
  return m;
}

async function target(ctx: Ctx, workspaceId: string, memberId: string) {
  const m = (await listMembers(ctx, workspaceId)).find((x) => x.id === memberId);
  if (!m) throw new AppError("not_found", "That person isn't on this team.", undefined, 404);
  return m;
}

export async function setRole(ctx: Ctx, workspaceId: string, by: By, memberId: string, role: Role) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can change roles.", undefined, 403);
  if (role === "owner") throw new AppError("invalid_role", "Ownership can't be transferred here.", "Email support to transfer ownership.");
  const m = await target(ctx, workspaceId, memberId);
  if (m.role === "owner") throw new AppError("forbidden", "The owner's role can't be changed.", undefined, 403);
  await ctx.db.update(workspaceMembers).set({ role }).where(eq(workspaceMembers.id, m.id));
  await audit(ctx, workspaceId, auditActor(by), "team.role_changed", m.email, { from: m.role, to: role });
}

export async function removeMember(ctx: Ctx, workspaceId: string, by: By, memberId: string) {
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
  await audit(ctx, workspaceId, auditActor(by), self ? "team.left" : "team.removed", m.email);
}

export async function renameWorkspace(ctx: Ctx, workspaceId: string, by: By, name: string) {
  if (!canManage(by.role)) throw new AppError("forbidden", "Only owners and admins can rename the workspace.", undefined, 403);
  const n = name.trim();
  if (!n || n.length > 80) throw new AppError("invalid_name", "Use a name between 1 and 80 characters.");
  await ctx.db.update(workspaces).set({ name: n }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, auditActor(by), "workspace.renamed", workspaceId, { name: n });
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
