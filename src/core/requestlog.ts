import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";

const { apiRequests } = schema;
export const BODY_RETENTION_MS = 7 * 86400_000;
export const ROW_RETENTION_MS = 30 * 86400_000;
const MAX_BODY_CHARS = 16_000;

function cap(v: unknown): unknown {
  if (v === undefined) return null;
  const s = JSON.stringify(v);
  if (s === undefined) return null;
  return s.length <= MAX_BODY_CHARS ? v : { truncated: true, preview: s.slice(0, MAX_BODY_CHARS) };
}

/** Record one API/MCP call. Never throws: logging must not break the call it describes. */
export async function logRequest(
  ctx: Ctx,
  actor: Pick<Actor, "workspaceId" | "via" | "credentialId">,
  r: { operation: string; ok: boolean; errorCode?: string | null; durationMs: number; request?: unknown; response?: unknown },
) {
  try {
    await ctx.db.insert(apiRequests).values({
      workspaceId: actor.workspaceId,
      via: actor.via,
      credentialId: actor.credentialId,
      operation: r.operation.slice(0, 120),
      ok: r.ok,
      errorCode: r.errorCode ?? null,
      durationMs: Math.max(0, Math.round(r.durationMs)),
      request: cap(r.request),
      response: cap(r.response),
      createdAt: ctx.now(),
    });
  } catch (e) {
    ctx.log.warn({ err: e }, "request log write failed");
  }
}

export async function listRequests(ctx: Ctx, workspaceId: string, q: { before?: number; ok?: boolean; limit?: number }) {
  return ctx.db
    .select()
    .from(apiRequests)
    .where(and(eq(apiRequests.workspaceId, workspaceId), q.before ? lt(apiRequests.id, q.before) : undefined, q.ok === undefined ? undefined : eq(apiRequests.ok, q.ok)))
    .orderBy(desc(apiRequests.id))
    .limit(Math.min(q.limit ?? 50, 200));
}

export async function getRequest(ctx: Ctx, workspaceId: string, id: number) {
  return ctx.db.query.apiRequests.findFirst({ where: and(eq(apiRequests.workspaceId, workspaceId), eq(apiRequests.id, id)) });
}

/** Bodies older than 7 days are dropped; rows older than 30 days are deleted. */
export async function purgeRequestLog(ctx: Ctx) {
  const now = ctx.now().getTime();
  await ctx.db
    .update(apiRequests)
    .set({ request: null, response: null })
    .where(and(lt(apiRequests.createdAt, new Date(now - BODY_RETENTION_MS)), sql`(${apiRequests.request} is not null or ${apiRequests.response} is not null)`));
  await ctx.db.delete(apiRequests).where(lt(apiRequests.createdAt, new Date(now - ROW_RETENTION_MS)));
}

const MASK_KEYS = new Set(["text", "body", "caption", "content", "message", "footer", "header", "title", "description", "preview"]);

/** Hide message text in a logged body; keeps structure, ids, numbers and statuses readable. */
export function maskBody(v: unknown, key = ""): unknown {
  if (typeof v === "string") return MASK_KEYS.has(key.toLowerCase()) && v.length ? `•••• (${v.length} chars)` : v;
  if (Array.isArray(v)) return v.map((x) => maskBody(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskBody(x, k)]));
  return v;
}
