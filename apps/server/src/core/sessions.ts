import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newSecret, sha256 } from "../lib/ids.js";
import { membership, normEmail, userFor, type Role } from "./team.js";

const { sessions, workspaces, users } = schema;
export const SESSION_TTL_MS = 30 * 86400_000;
export const SESSION_COOKIE = "wc_session";

export interface WebUser {
  sessionId: string;
  email: string;
  workspaceId: string;
  userId: string;
  workspaceName: string;
  role: Role;
  via: "email" | "google" | "link";
}

export async function createSession(ctx: Ctx, s: { email: string; workspaceId: string; via: "email" | "google" | "link"; ip?: string; userAgent?: string }) {
  const token = newSecret("wss");
  const user = (await userFor(ctx, s.email, { create: true }))!;
  await ctx.db.insert(sessions).values({
    id: newId("ses"),
    tokenHash: sha256(token),
    userId: user.id,
    workspaceId: s.workspaceId,
    via: s.via,
    ip: s.ip,
    userAgent: s.userAgent?.slice(0, 300),
    lastSeenAt: ctx.now(),
    expiresAt: new Date(ctx.now().getTime() + SESSION_TTL_MS),
  });
  return token;
}

/** The signed-in person for a cookie token, or null if the session ended or they left the workspace. */
export async function userFromToken(ctx: Ctx, token: string | undefined): Promise<WebUser | null> {
  if (!token || !token.startsWith("wss_")) return null;
  const s = await ctx.db.query.sessions.findFirst({
    where: and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, ctx.now())),
  });
  if (!s) return null;
  const u = await ctx.db.query.users.findFirst({ where: eq(users.id, s.userId) });
  if (!u) return null;
  const [m, a] = await Promise.all([membership(ctx, s.workspaceId, u.email), ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, s.workspaceId) })]);
  if (!m || !a || a.status !== "active") return null;
  if (ctx.now().getTime() - s.lastSeenAt.getTime() > 5 * 60_000) {
    await ctx.db.update(sessions).set({ lastSeenAt: ctx.now() }).where(eq(sessions.id, s.id));
  }
  return { sessionId: s.id, email: u.email, userId: u.id, workspaceId: s.workspaceId, workspaceName: a.name, role: m.role, via: s.via };
}

export async function switchWorkspace(ctx: Ctx, user: WebUser, workspaceId: string) {
  const m = await membership(ctx, workspaceId, user.email);
  if (!m) return false;
  await ctx.db.update(sessions).set({ workspaceId }).where(eq(sessions.id, user.sessionId));
  return true;
}

export async function listSessions(ctx: Ctx, userId: string) {
  return ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, ctx.now())))
    .orderBy(desc(sessions.lastSeenAt));
}

export async function endSession(ctx: Ctx, userId: string, sessionId: string) {
  await ctx.db.update(sessions).set({ revokedAt: ctx.now() }).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
}

export async function endOtherSessions(ctx: Ctx, user: WebUser) {
  await ctx.db
    .update(sessions)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(sessions.userId, user.userId), ne(sessions.id, user.sessionId), isNull(sessions.revokedAt)));
}
