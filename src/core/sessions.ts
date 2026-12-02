import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newSecret, sha256 } from "../lib/ids.js";
import { membership, normEmail, type Role } from "./team.js";

const { webSessions, accounts } = schema;
export const SESSION_TTL_MS = 30 * 86400_000;
export const SESSION_COOKIE = "wc_session";

export interface WebUser {
  sessionId: string;
  email: string;
  accountId: string;
  accountName: string;
  role: Role;
  via: "email" | "google";
}

export async function createSession(ctx: Ctx, s: { email: string; accountId: string; via: "email" | "google"; ip?: string; userAgent?: string }) {
  const token = newSecret("ws");
  await ctx.db.insert(webSessions).values({
    id: newId("sess"),
    tokenHash: sha256(token),
    email: normEmail(s.email),
    accountId: s.accountId,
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
  if (!token || !token.startsWith("ws_")) return null;
  const s = await ctx.db.query.webSessions.findFirst({
    where: and(eq(webSessions.tokenHash, sha256(token)), isNull(webSessions.revokedAt), gt(webSessions.expiresAt, ctx.now())),
  });
  if (!s) return null;
  const [m, a] = await Promise.all([membership(ctx, s.accountId, s.email), ctx.db.query.accounts.findFirst({ where: eq(accounts.id, s.accountId) })]);
  if (!m || !a || a.status !== "active") return null;
  if (ctx.now().getTime() - s.lastSeenAt.getTime() > 5 * 60_000) {
    await ctx.db.update(webSessions).set({ lastSeenAt: ctx.now() }).where(eq(webSessions.id, s.id));
  }
  return { sessionId: s.id, email: s.email, accountId: s.accountId, accountName: a.name, role: m.role, via: s.via };
}

export async function switchWorkspace(ctx: Ctx, user: WebUser, accountId: string) {
  const m = await membership(ctx, accountId, user.email);
  if (!m) return false;
  await ctx.db.update(webSessions).set({ accountId }).where(eq(webSessions.id, user.sessionId));
  return true;
}

export async function listSessions(ctx: Ctx, email: string) {
  return ctx.db
    .select()
    .from(webSessions)
    .where(and(eq(webSessions.email, normEmail(email)), isNull(webSessions.revokedAt), gt(webSessions.expiresAt, ctx.now())))
    .orderBy(desc(webSessions.lastSeenAt));
}

export async function endSession(ctx: Ctx, email: string, sessionId: string) {
  await ctx.db.update(webSessions).set({ revokedAt: ctx.now() }).where(and(eq(webSessions.id, sessionId), eq(webSessions.email, normEmail(email))));
}

export async function endOtherSessions(ctx: Ctx, user: WebUser) {
  await ctx.db
    .update(webSessions)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(webSessions.email, user.email), ne(webSessions.id, user.sessionId), isNull(webSessions.revokedAt)));
}
