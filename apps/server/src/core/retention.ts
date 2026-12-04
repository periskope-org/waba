/**
 * Retention: how long we keep what. Runs hourly on the events role (idempotent; cheap when there is
 * nothing to do). See docs/data-model.md for the policy table.
 *
 * - Log tables (PARTITIONED) are partitioned by month: we create the next months ahead of time and drop
 *   a month once all of it is older than the table's keepDays. Dropping a partition is instant and leaves
 *   no bloat, unlike DELETE.
 * - Message content (payload) is removed after each workspace's message_retention_days (default 90);
 *   the row stays (status, timestamps, pricing) for reporting until MESSAGE_ROW_DAYS.
 * - API request and response bodies are cleared after 7 days; the rows go with their partition.
 * - Short-lived auth rows (codes, expired sessions, requests) are deleted once useless.
 */
import { and, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { PARTITIONED } from "../db/schema.js";
import { pruneStatus } from "./status.js";

const { workspaces, messages, apiRequests, eventDedupeKeys, loginCodes, sessions, oauthRequests, oauthCodes, onboardingSessions, agentThreads } = schema;
const DAY = 86400_000;
export const MESSAGE_ROW_DAYS = 395; // ~13 months: a year of reporting plus a month of slack
export const REQUEST_BODY_DAYS = 7;
export const DEDUPE_KEY_DAYS = 7;
/** Console assistant conversations go this long after their last message (they quote tool results, so message content). */
export const AGENT_THREAD_DAYS = 30;
const BATCH = 5000;

export type RetentionResult = {
  partitions_dropped: string[];
  message_contents_removed: number;
  messages_deleted: number;
  request_bodies_cleared: number;
  dedupe_keys_deleted: number;
};

/** Monthly partitions that exist for a table, with the month each covers. */
async function partitionsOf(ctx: Ctx, table: string) {
  const res = await ctx.db.execute<{ name: string }>(
    sql`select c.relname as name from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent where p.relname = ${table}`,
  );
  const rows = (res as { rows?: { name: string }[] }).rows ?? (res as unknown as { name: string }[]);
  return rows
    .map((r) => {
      const m = r.name.match(/_(\d{4})_(\d{2})$/);
      return m ? { name: r.name, start: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) } : null;
    })
    .filter((x): x is { name: string; start: Date } => !!x);
}

/** Create upcoming months; drop months entirely past retention. Returns dropped partition names. */
export async function maintainPartitions(ctx: Ctx, now = ctx.now()) {
  await ctx.db.execute(sql`select waba_ensure_partitions(2, ${now.toISOString()}::timestamptz)`);
  const dropped: string[] = [];
  for (const [table, p] of Object.entries(PARTITIONED)) {
    const cutoff = now.getTime() - p.keepDays * DAY;
    for (const part of await partitionsOf(ctx, table)) {
      const end = Date.UTC(part.start.getUTCFullYear(), part.start.getUTCMonth() + 1, 1);
      if (end <= cutoff) {
        // Names come from pg_class and match our own pattern; quote them anyway.
        await ctx.db.execute(sql.raw(`DROP TABLE IF EXISTS "${part.name.replace(/"/g, "")}"`));
        dropped.push(part.name);
      }
    }
  }
  return dropped;
}

/** Remove message content past each workspace's retention. Rows stay for reporting. */
export async function purgeMessageContent(ctx: Ctx, now = ctx.now()) {
  let removed = 0;
  const ws = await ctx.db.select({ id: workspaces.id, days: workspaces.messageRetentionDays }).from(workspaces);
  for (const w of ws) {
    const before = new Date(now.getTime() - w.days * DAY);
    for (;;) {
      const batch = await ctx.db
        .update(messages)
        .set({ payload: null, contentPurgedAt: now })
        .where(
          sql`${messages.id} in (select ${messages.id} from ${messages} where ${messages.workspaceId} = ${w.id} and ${messages.createdAt} < ${before} and ${messages.contentPurgedAt} is null limit ${BATCH})`,
        )
        .returning({ id: messages.id });
      removed += batch.length;
      if (batch.length < BATCH) break;
    }
  }
  return removed;
}

export async function runRetention(ctx: Ctx): Promise<RetentionResult> {
  const now = ctx.now();
  const ago = (days: number) => new Date(now.getTime() - days * DAY);

  const partitions_dropped = await maintainPartitions(ctx, now);

  let messages_deleted = 0;
  for (;;) {
    const d = await ctx.db
      .delete(messages)
      .where(sql`${messages.id} in (select ${messages.id} from ${messages} where ${messages.createdAt} < ${ago(MESSAGE_ROW_DAYS)} limit ${BATCH})`)
      .returning({ id: messages.id });
    messages_deleted += d.length;
    if (d.length < BATCH) break;
  }
  const message_contents_removed = await purgeMessageContent(ctx, now);

  const cleared = await ctx.db
    .update(apiRequests)
    .set({ request: null, response: null })
    .where(and(lt(apiRequests.createdAt, ago(REQUEST_BODY_DAYS)), or(isNotNull(apiRequests.request), isNotNull(apiRequests.response))))
    .returning({ id: apiRequests.id });

  const keys = await ctx.db.delete(eventDedupeKeys).where(lt(eventDedupeKeys.createdAt, ago(DEDUPE_KEY_DAYS))).returning({ k: eventDedupeKeys.dedupeKey });

  // Auth leftovers: nothing reads these once expired.
  await ctx.db.delete(loginCodes).where(lt(loginCodes.expiresAt, ago(1)));
  await ctx.db.delete(oauthRequests).where(lt(oauthRequests.expiresAt, ago(1)));
  await ctx.db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, ago(1)));
  await ctx.db.delete(sessions).where(or(lt(sessions.expiresAt, ago(30)), and(isNotNull(sessions.revokedAt), lt(sessions.revokedAt, ago(30)))));
  await ctx.db.delete(agentThreads).where(lt(agentThreads.updatedAt, ago(AGENT_THREAD_DAYS)));
  await pruneStatus(ctx);
  await ctx.db.delete(onboardingSessions).where(and(lt(onboardingSessions.expiresAt, ago(90)), isNull(onboardingSessions.completedAt)));

  const r = { partitions_dropped, message_contents_removed, messages_deleted, request_bodies_cleared: cleared.length, dedupe_keys_deleted: keys.length };
  if (partitions_dropped.length || message_contents_removed || messages_deleted) ctx.log.info(r, "retention");
  return r;
}

/** Hourly on the events role. Returns a stop function. */
export function startRetention(ctx: Ctx) {
  const run = () => void runRetention(ctx).catch((e) => ctx.log.error({ err: e }, "retention failed"));
  const first = setTimeout(run, 30_000);
  const t = setInterval(run, 3600_000);
  return async () => {
    clearTimeout(first);
    clearInterval(t);
  };
}

