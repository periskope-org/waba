/**
 * Broadcasts: one approved template to many people, run by the server.
 *
 * The agent decides who gets what. We send it safely:
 *  - a test batch first, then a wait to see how it lands (delivery, failures, opt-outs);
 *  - a ramp: start slow and double the rate every RAMP_EVERY_MS while healthy, never above the
 *    account's per-minute limit;
 *  - every message goes through sendMessage, so the do-not-contact list, opt-in rule, account
 *    restrictions and daily limits apply per recipient;
 *  - automatic pause when failures or opt-outs pass the broadcast's rules, or the number is flagged.
 *
 * tickBroadcasts() is called by the worker loop; it is safe to run on several nodes at once
 * (recipients are claimed with FOR UPDATE SKIP LOCKED and every send has an idempotency key).
 */
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import type { BroadcastRules } from "../db/schema.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { MetaApiError } from "../meta/graph.js";
import { audit, actorLabel } from "./access.js";
import { emitEvent } from "./events.js";
import { defaultPhone } from "./waba.js";
import { findTemplate } from "./templates.js";
import { sendMessage } from "./messages.js";
import { limitsFor, newConversations } from "./safety.js";
import { CUSTOMER_REASONS, normRecipient } from "./compliance.js";
import { isValidAddress, resolveMany } from "./customers.js";

const { broadcasts, broadcastRecipients: recips, messages, suppressions, phoneNumbers, workspaces, consents } = schema;

export type Broadcast = typeof broadcasts.$inferSelect;
export type RecipientInput = { wa_id: string; body_params?: string[] | Record<string, string>; header_param?: unknown; button_url_params?: Record<string, string> };

export const MAX_RECIPIENTS_PER_CALL = 5000;
export const MAX_RECIPIENTS = 100_000;
export const DEFAULT_RULES: BroadcastRules = { max_failure_rate: 0.15, max_opt_out_rate: 0.03, min_sample: 30 };
const START_RATE = 10;
const RAMP_EVERY_MS = 10 * 60_000;
const MAX_PER_TICK = 50;
const STUCK_MS = 5 * 60_000;

/** Errors that mean "skip this person, carry on". */
const SKIP_CODES = new Set(["do_not_contact", "opt_in_required", "invalid_recipient", "window_closed"]);
/** Errors that mean "stop the whole broadcast until someone looks". */
const PAUSE_CODES = new Set([
  "sending_restricted",
  "marketing_restricted",
  "marketing_paused",
  "template_not_found",
  "template_not_approved",
  "not_found",
  "whatsapp_account_disconnected",
]);

const defaultTestSize = (n: number) => (n < 100 ? 0 : Math.min(100, Math.max(20, Math.round(n * 0.05))));

async function load(ctx: Ctx, workspaceId: string, id: string) {
  const b = await ctx.db.query.broadcasts.findFirst({ where: and(eq(broadcasts.workspaceId, workspaceId), eq(broadcasts.id, id)) });
  if (!b) throw new AppError("not_found", `No broadcast ${id}.`, "broadcast_list shows this workspace's broadcasts.", 404);
  return b;
}

/** Broadcasts reference our phone row; agents and events speak Meta's phone number id. */
async function metaPhoneId(ctx: Ctx, b: Broadcast) {
  const p = await ctx.db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.id, b.phoneNumberId), columns: { metaPhoneNumberId: true } });
  return p?.metaPhoneNumberId ?? null;
}

const event = async (ctx: Ctx, b: Broadcast, type: "broadcast.started" | "broadcast.test_completed" | "broadcast.paused" | "broadcast.completed" | "broadcast.cancelled", data: Record<string, unknown> = {}) =>
  emitEvent(ctx, {
    workspaceId: b.workspaceId,
    type,
    metaPhoneNumberId: await metaPhoneId(ctx, b),
    data: { broadcast_id: b.id, name: b.name, template: b.templateName, ...data },
    dedupeKey: `${type}:${b.id}:${b.updatedAt.getTime()}`,
  });

// ───────────────────────────── Create & recipients ─────────────────────────────

export async function createBroadcast(
  ctx: Ctx,
  actor: Actor,
  input: {
    phone_number_id?: string;
    name: string;
    template_name: string;
    language: string;
    recipients?: RecipientInput[];
    test_size?: number;
    test_wait_minutes?: number;
    approve_after_test?: boolean;
    rules?: Partial<BroadcastRules>;
  },
) {
  const { phone, waba, token } = await defaultPhone(ctx, actor.workspaceId, input.phone_number_id);
  const t = await findTemplate(ctx, actor.workspaceId, waba.id, waba.metaWabaId, token, input.template_name, input.language);
  if (!t) throw new AppError("template_not_found", `No template '${input.template_name}' in ${input.language}.`, "Call template_list to see templates and languages.");
  if (t.metaStatus !== "APPROVED") throw new AppError("template_not_approved", `Template '${input.template_name}' is ${t.metaStatus}.`, "Only APPROVED templates can be broadcast.");
  const now = ctx.now();
  const [b] = await ctx.db
    .insert(broadcasts)
    .values({
      id: newId("bc"),
      workspaceId: actor.workspaceId,
      phoneNumberId: phone.id,
      templateId: t.id,
      name: input.name,
      templateName: t.name,
      language: t.language,
      category: t.category,
      testSize: input.test_size ?? -1,
      testWaitMinutes: input.test_wait_minutes ?? 15,
      approveAfterTest: input.approve_after_test ?? false,
      rules: { ...DEFAULT_RULES, ...input.rules },
      rate: START_RATE,
      createdBy: actorLabel(actor),
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  await audit(ctx, actor.workspaceId, actorLabel(actor), "broadcast.created", b!.id, { template: t.name, name: input.name });
  const added = input.recipients?.length ? await addRecipients(ctx, actor, b!.id, input.recipients) : null;
  return {
    ...(await getBroadcast(ctx, actor.workspaceId, b!.id)),
    ...(added ? { added } : {}),
    next: "Add more people with broadcast_add_recipients (up to 5000 per call), check `preflight`, show the human the summary, then broadcast_start.",
  };
}

export async function addRecipients(ctx: Ctx, actor: Actor, id: string, rows: RecipientInput[]) {
  const b = await load(ctx, actor.workspaceId, id);
  if (b.status !== "draft" && b.status !== "scheduled") throw new AppError("not_draft", `This broadcast is ${b.status}; recipients can only be added before it starts.`, "Create a new broadcast for more people.");
  if (rows.length > MAX_RECIPIENTS_PER_CALL) throw new AppError("too_many", `At most ${MAX_RECIPIENTS_PER_CALL} recipients per call.`, "Split the list into batches.");
  const [have] = await ctx.db.select({ n: count() }).from(recips).where(eq(recips.broadcastId, id));
  if ((have?.n ?? 0) + rows.length > MAX_RECIPIENTS) throw new AppError("too_many", `A broadcast can have at most ${MAX_RECIPIENTS} recipients.`, "Split it into several broadcasts.");
  const invalid: string[] = [];
  const ok: Array<{ address: string; r: RecipientInput }> = [];
  for (const r of rows) {
    const address = normRecipient(r.wa_id);
    if (!isValidAddress(address)) invalid.push(r.wa_id);
    else ok.push({ address, r });
  }
  // One row per person: a phone number and a user id that belong to the same customer count once.
  const byAddress = await resolveMany(ctx, actor.workspaceId, ok.map((o) => o.address));
  const values: Array<typeof recips.$inferInsert> = [];
  const seen = new Set<string>();
  for (const { address, r } of ok) {
    const customerId = byAddress.get(address)!;
    if (seen.has(customerId)) continue;
    seen.add(customerId);
    const params: Record<string, unknown> = {};
    if (r.body_params) params.body_params = r.body_params;
    if (r.header_param) params.header_param = r.header_param;
    if (r.button_url_params) params.button_url_params = r.button_url_params;
    values.push({ broadcastId: id, workspaceId: actor.workspaceId, customerId, address, params, updatedAt: ctx.now() });
  }
  let added = 0;
  for (let i = 0; i < values.length; i += 500) {
    const res = await ctx.db.insert(recips).values(values.slice(i, i + 500)).onConflictDoNothing().returning({ id: recips.id });
    added += res.length;
  }
  return { added, duplicates: values.length - added + (rows.length - invalid.length - values.length), invalid };
}

// ───────────────────────────── Preflight & stats ─────────────────────────────

/** What would happen if it started now: who'd be skipped and how long it would take. */
async function preflight(ctx: Ctx, b: Broadcast) {
  const [tot] = await ctx.db.select({ n: count() }).from(recips).where(eq(recips.broadcastId, b.id));
  const total = tot?.n ?? 0;
  const marketing = b.category === "MARKETING";
  const [dnc] = await ctx.db
    .select({ n: count() })
    .from(recips)
    .innerJoin(suppressions, and(eq(suppressions.customerId, recips.customerId), isNull(suppressions.liftedAt)))
    .where(and(eq(recips.broadcastId, b.id), marketing ? sql`true` : eq(suppressions.scope, "all")));
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, b.workspaceId) });
  const requireOptIn = marketing && (acct?.policy?.require_opt_in_for_marketing ?? true) !== false;
  let noOptIn = 0;
  if (requireOptIn) {
    const [r] = await ctx.db
      .select({ n: count() })
      .from(recips)
      .where(
        and(
          eq(recips.broadcastId, b.id),
          sql`not exists (select 1 from ${consents} where ${consents.customerId} = ${recips.customerId} and ${consents.withdrawnAt} is null)`,
        ),
      );
    noOptIn = r?.n ?? 0;
  }
  const limits = await limitsFor(ctx, acct!);
  const used = await newConversations(ctx, b.workspaceId);
  const sendable = Math.max(0, total - (dnc?.n ?? 0) - noOptIn);
  const perDay = limits.new_conversations_per_day;
  const days = sendable ? Math.ceil((sendable - Math.max(0, perDay - used)) / perDay) + 1 : 0;
  const warnings: string[] = [];
  if (noOptIn) warnings.push(`${noOptIn} people have no recorded marketing opt-in and will be skipped. Import consent with contact_import_opt_ins if they agreed.`);
  if (dnc?.n) warnings.push(`${dnc.n} people are on the do-not-contact list and will be skipped.`);
  if (sendable > perDay - used) warnings.push(`This workspace can start ${perDay} new conversations a day (${Math.max(0, perDay - used)} left today), so this takes about ${days} day${days === 1 ? "" : "s"}. It continues automatically each day.`);
  if (marketing) warnings.push("Marketing: Meta charges per delivered message, billed to the business.");
  return {
    recipients: total,
    will_skip: { do_not_contact: dnc?.n ?? 0, no_opt_in: noOptIn },
    will_send: sendable,
    daily_new_conversation_limit: perDay,
    left_today: Math.max(0, perDay - used),
    estimated_days: days,
    warnings,
  };
}

async function counts(ctx: Ctx, id: string) {
  const rows = await ctx.db.select({ status: recips.status, batch: recips.batch, n: count() }).from(recips).where(eq(recips.broadcastId, id)).groupBy(recips.status, recips.batch);
  const by = (s: string, batch?: string) => rows.filter((r) => r.status === s && (!batch || r.batch === batch)).reduce((a, r) => a + r.n, 0);
  return { rows, by, total: rows.reduce((a, r) => a + r.n, 0) };
}

/** Replies and opt-outs from recipients after we messaged them. */
async function reactions(ctx: Ctx, b: Broadcast, batch?: "test") {
  const batchCond = batch ? eq(recips.batch, batch) : sql`true`;
  const [rep] = await ctx.db
    .select({ n: sql<number>`count(distinct ${messages.customerId})::int` })
    .from(messages)
    .innerJoin(recips, and(eq(recips.broadcastId, b.id), eq(recips.customerId, messages.customerId), gt(messages.createdAt, recips.sentAt), batchCond))
    .where(and(eq(messages.workspaceId, b.workspaceId), eq(messages.phoneNumberId, b.phoneNumberId), eq(messages.direction, "in")));
  const [oo] = await ctx.db
    .select({ n: sql<number>`count(distinct ${suppressions.customerId})::int` })
    .from(suppressions)
    .innerJoin(recips, and(eq(recips.broadcastId, b.id), eq(recips.customerId, suppressions.customerId), sql`${suppressions.createdAt} >= ${recips.sentAt}`, batchCond))
    .where(and(eq(suppressions.workspaceId, b.workspaceId), inArray(suppressions.reason, CUSTOMER_REASONS)));
  return { replied: rep?.n ?? 0, opted_out: oo?.n ?? 0 };
}

async function stats(ctx: Ctx, b: Broadcast, batch?: "test") {
  const c = await counts(ctx, b.id);
  const g = (s: string) => c.by(s, batch);
  const sent = g("sent") + g("delivered") + g("read");
  const attempted = sent + g("failed");
  const r = await reactions(ctx, b, batch);
  const rate = (a: number, d: number) => (d ? Math.round((a / d) * 1000) / 1000 : 0);
  return {
    recipients: batch ? c.rows.filter((x) => x.batch === batch).reduce((a, x) => a + x.n, 0) : c.total,
    pending: g("pending") + g("sending"),
    sent,
    delivered: g("delivered") + g("read"),
    read: g("read"),
    failed: g("failed"),
    skipped: g("skipped"),
    replied: r.replied,
    opted_out: r.opted_out,
    rates: {
      delivery: rate(g("delivered") + g("read"), attempted),
      read: rate(g("read"), g("delivered") + g("read")),
      reply: rate(r.replied, sent),
      failure: rate(g("failed"), attempted),
      opt_out: rate(r.opted_out, sent),
    },
    attempted,
  };
}
type Stats = Awaited<ReturnType<typeof stats>>;

function unhealthy(b: Broadcast, s: Stats): string | null {
  if (s.attempted < b.rules.min_sample) return null;
  if (s.rates.failure > b.rules.max_failure_rate)
    return `${Math.round(s.rates.failure * 100)}% of ${s.attempted} messages failed (limit ${Math.round(b.rules.max_failure_rate * 100)}%). Check broadcast_recipients status=failed for the reasons; stale or bought lists are the usual cause.`;
  if (s.rates.opt_out > b.rules.max_opt_out_rate)
    return `${Math.round(s.rates.opt_out * 100)}% of people messaged opted out (limit ${Math.round(b.rules.max_opt_out_rate * 100)}%). Recipients aren't expecting this message; continuing risks the number's quality rating.`;
  return null;
}

const publicBroadcast = (b: Broadcast, metaPhoneNumberId: string | null) => ({
  id: b.id,
  name: b.name,
  status: b.status,
  phone_number_id: metaPhoneNumberId,
  template: { name: b.templateName, language: b.language, category: b.category },
  pause_reason: b.pauseReason,
  paused_by: b.pausedBy,
  waiting: b.status === "running" || b.status === "testing" ? b.waitReason : null,
  test: { size: Math.max(0, b.testSize), wait_minutes: b.testWaitMinutes, approve_after_test: b.approveAfterTest },
  rules: b.rules,
  rate_per_minute: b.rate,
  scheduled_at: b.scheduledAt?.toISOString() ?? null,
  started_at: b.startedAt?.toISOString() ?? null,
  finished_at: b.finishedAt?.toISOString() ?? null,
  created_by: b.createdBy,
  created_at: b.createdAt.toISOString(),
});

export async function getBroadcast(ctx: Ctx, workspaceId: string, id: string) {
  const b = await load(ctx, workspaceId, id);
  const s = await stats(ctx, b);
  const { attempted: _a, ...pub } = s;
  return {
    ...publicBroadcast(b, await metaPhoneId(ctx, b)),
    stats: pub,
    ...(b.testSize > 0 && b.status !== "draft" ? { test_batch: (({ attempted: _x, ...r }) => r)(await stats(ctx, b, "test")) } : {}),
    ...(b.status === "draft" || b.status === "scheduled" ? { preflight: await preflight(ctx, b) } : {}),
  };
}

export async function listBroadcasts(ctx: Ctx, workspaceId: string, q: { status?: string; limit?: number } = {}) {
  const conds = [eq(broadcasts.workspaceId, workspaceId)];
  if (q.status) conds.push(eq(broadcasts.status, q.status as Broadcast["status"]));
  const rows = await ctx.db.select().from(broadcasts).where(and(...conds)).orderBy(desc(broadcasts.createdAt)).limit(Math.min(q.limit ?? 20, 100));
  const out = [];
  for (const b of rows) {
    const c = await counts(ctx, b.id);
    out.push({ ...publicBroadcast(b, await metaPhoneId(ctx, b)), recipients: c.total, sent: c.by("sent") + c.by("delivered") + c.by("read"), failed: c.by("failed"), skipped: c.by("skipped"), pending: c.by("pending") + c.by("sending") });
  }
  return out;
}

export async function listRecipients(ctx: Ctx, workspaceId: string, id: string, q: { status?: string; after?: number; limit?: number }) {
  await load(ctx, workspaceId, id);
  const conds = [eq(recips.broadcastId, id)];
  if (q.status) conds.push(eq(recips.status, q.status as (typeof recips.$inferSelect)["status"]));
  if (q.after) conds.push(gt(recips.id, q.after));
  const limit = Math.min(q.limit ?? 100, 1000);
  const rows = await ctx.db.select().from(recips).where(and(...conds)).orderBy(asc(recips.id)).limit(limit);
  return {
    recipients: rows.map((r) => ({ wa_id: r.address, customer_id: r.customerId, status: r.status, batch: r.batch, reason: r.reason, detail: r.detail, message_id: r.messageId, sent_at: r.sentAt?.toISOString() ?? null })),
    next_after: rows.length === limit ? rows.at(-1)!.id : null,
  };
}

// ───────────────────────────── Lifecycle ─────────────────────────────

async function update(ctx: Ctx, b: Broadcast, patch: Partial<typeof broadcasts.$inferInsert>) {
  const [u] = await ctx.db.update(broadcasts).set({ ...patch, updatedAt: ctx.now() }).where(eq(broadcasts.id, b.id)).returning();
  return u!;
}

async function begin(ctx: Ctx, b: Broadcast) {
  const c = await counts(ctx, b.id);
  const size = b.testSize < 0 ? defaultTestSize(c.total) : Math.min(b.testSize, c.total);
  if (size > 0) {
    await ctx.db.execute(
      sql`update ${recips} set batch = 'test' where id in (select id from ${recips} where broadcast_id = ${b.id} and status = 'pending' order by id limit ${size})`,
    );
  }
  const u = await update(ctx, b, { status: size > 0 ? "testing" : "running", testSize: size, startedAt: ctx.now(), rampedAt: ctx.now(), nextRunAt: null, waitReason: null });
  await event(ctx, u, "broadcast.started", { recipients: c.total, test_size: size });
  return u;
}

export async function startBroadcast(ctx: Ctx, actor: Actor, id: string, input: { scheduled_at?: string } = {}) {
  const b = await load(ctx, actor.workspaceId, id);
  if (b.status !== "draft" && b.status !== "scheduled") throw new AppError("already_started", `This broadcast is ${b.status}.`, "Use broadcast_resume for a paused broadcast.");
  const c = await counts(ctx, id);
  if (!c.total) throw new AppError("no_recipients", "This broadcast has no recipients.", "Add people with broadcast_add_recipients first.");
  if (input.scheduled_at) {
    const at = new Date(input.scheduled_at);
    if (Number.isNaN(at.getTime())) throw new AppError("invalid_schedule", "scheduled_at must be an ISO date and time.");
    if (at > ctx.now()) {
      await update(ctx, b, { status: "scheduled", scheduledAt: at });
      await audit(ctx, actor.workspaceId, actorLabel(actor), "broadcast.scheduled", id, { at: at.toISOString() });
      return getBroadcast(ctx, actor.workspaceId, id);
    }
  }
  await begin(ctx, b);
  await audit(ctx, actor.workspaceId, actorLabel(actor), "broadcast.started", id, { recipients: c.total });
  return {
    ...(await getBroadcast(ctx, actor.workspaceId, id)),
    next: "It runs on the server. Watch broadcast_get (or broadcast.* events). It pauses itself if failures or opt-outs spike; tell the human why before resuming.",
  };
}

export async function pauseBroadcast(ctx: Ctx, workspaceId: string, by: string, id: string, reason?: string) {
  const b = await load(ctx, workspaceId, id);
  if (!["testing", "running", "scheduled", "awaiting_approval"].includes(b.status)) throw new AppError("not_running", `This broadcast is ${b.status}.`);
  const u = await update(ctx, b, { status: "paused", pauseReason: reason || "Paused by request.", pausedBy: by });
  await ctx.db.update(recips).set({ status: "pending" }).where(and(eq(recips.broadcastId, id), eq(recips.status, "sending")));
  await audit(ctx, workspaceId, by, "broadcast.paused", id, { reason });
  await event(ctx, u, "broadcast.paused", { reason: u.pauseReason, by });
  return getBroadcast(ctx, workspaceId, id);
}

export async function resumeBroadcast(ctx: Ctx, workspaceId: string, by: string, id: string) {
  const b = await load(ctx, workspaceId, id);
  if (b.status !== "paused" && b.status !== "awaiting_approval") throw new AppError("not_paused", `This broadcast is ${b.status}.`);
  if (!b.startedAt) {
    await begin(ctx, b);
  } else {
    const c = await counts(ctx, id);
    const testLeft = c.by("pending", "test") + c.by("sending", "test");
    // Resume at a cautious rate: whatever paused it may not be fully fixed.
    await update(ctx, b, { status: testLeft ? "testing" : "running", pauseReason: null, pausedBy: null, nextRunAt: null, waitReason: null, rate: Math.max(START_RATE, Math.floor(b.rate / 2)), rampedAt: ctx.now() });
  }
  await audit(ctx, workspaceId, by, "broadcast.resumed", id);
  return getBroadcast(ctx, workspaceId, id);
}

export async function cancelBroadcast(ctx: Ctx, workspaceId: string, by: string, id: string) {
  const b = await load(ctx, workspaceId, id);
  if (b.status === "completed" || b.status === "cancelled") throw new AppError("finished", `This broadcast is already ${b.status}.`);
  await ctx.db.update(recips).set({ status: "skipped", reason: "cancelled", updatedAt: ctx.now() }).where(and(eq(recips.broadcastId, id), inArray(recips.status, ["pending", "sending"])));
  const u = await update(ctx, b, { status: "cancelled", finishedAt: ctx.now() });
  await audit(ctx, workspaceId, by, "broadcast.cancelled", id);
  await event(ctx, u, "broadcast.cancelled", { by });
  return getBroadcast(ctx, workspaceId, id);
}

async function autoPause(ctx: Ctx, b: Broadcast, reason: string) {
  const u = await update(ctx, b, { status: "paused", pauseReason: reason, pausedBy: "system" });
  await ctx.db.update(recips).set({ status: "pending" }).where(and(eq(recips.broadcastId, b.id), eq(recips.status, "sending")));
  await audit(ctx, b.workspaceId, "system", "broadcast.paused", b.id, { reason });
  await event(ctx, u, "broadcast.paused", { reason, by: "system" });
}

// ───────────────────────────── Engine ─────────────────────────────

/** Delivery statuses from Meta move recipients forward (sent → delivered → read, or → failed). */
export async function recordRecipientStatus(ctx: Ctx, wamid: string, status: string, errors?: Array<{ code?: number; title?: string }>) {
  const from: Record<string, string[]> = { delivered: ["sent"], read: ["sent", "delivered"], failed: ["sent", "delivered"] };
  const prev = from[status];
  if (!prev) return;
  const e = errors?.[0];
  await ctx.db
    .update(recips)
    .set({ status: status as "delivered", updatedAt: ctx.now(), ...(status === "failed" ? { reason: e?.code ? `meta_${e.code}` : "failed", detail: e?.title ?? null } : {}) })
    .where(and(eq(recips.wamid, wamid), inArray(recips.status, prev as ["sent"])));
}

async function claim(ctx: Ctx, b: Broadcast, n: number, batch: "test" | null) {
  const res = await ctx.db.execute<{ id: number }>(sql`
    update ${recips} set status = 'sending', updated_at = ${ctx.now()}
    where id in (
      select id from ${recips}
      where broadcast_id = ${b.id} and status = 'pending' ${batch ? sql`and batch = 'test'` : sql``}
      order by (batch = 'test') desc, id
      limit ${n}
      for update skip locked
    )
    returning id`);
  const ids = ((res as { rows?: { id: number }[] }).rows ?? (res as unknown as { id: number }[])).map((r) => Number(r.id));
  return ids.length ? ctx.db.select().from(recips).where(inArray(recips.id, ids)).orderBy(asc(recips.id)) : [];
}

async function sendBatch(ctx: Ctx, b: Broadcast, batch: "test" | null) {
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, b.workspaceId) });
  const limits = await limitsFor(ctx, acct!);
  const since = new Date(ctx.now().getTime() - 60_000);
  const [recent] = await ctx.db.select({ n: count() }).from(recips).where(and(eq(recips.broadcastId, b.id), gt(recips.sentAt, since)));
  const allowance = Math.min(MAX_PER_TICK, Math.min(b.rate, limits.messages_per_minute) - (recent?.n ?? 0));
  if (allowance <= 0) return { sent: 0, stop: null as string | null };
  const metaPn = await metaPhoneId(ctx, b);
  if (!metaPn) return { sent: 0, stop: "The number was disconnected." as string | null };
  const rows = await claim(ctx, b, allowance, batch);
  const actor: Actor = { workspaceId: b.workspaceId, via: "broadcast", credentialId: b.id, scopes: ["messages.send"] };
  let sent = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const p = r.params as Omit<RecipientInput, "wa_id">;
    try {
      const m = await sendMessage(ctx, actor, {
        phone_number_id: metaPn,
        to: r.address,
        broadcast_id: b.id,
        idempotency_key: `bc:${b.id}:${r.customerId}`,
        message: { type: "template", template_name: b.templateName, language: b.language, body_params: p.body_params, header_param: p.header_param as never, button_url_params: p.button_url_params },
      });
      await ctx.db.update(recips).set({ status: "sent", messageId: m.id, wamid: m.wamid, sentAt: ctx.now(), updatedAt: ctx.now() }).where(eq(recips.id, r.id));
      sent++;
    } catch (e) {
      const code = e instanceof AppError ? e.code : "internal_error";
      const release = () => ctx.db.update(recips).set({ status: "pending" }).where(inArray(recips.id, rows.slice(i).map((x) => x.id)));
      if (SKIP_CODES.has(code)) {
        await ctx.db.update(recips).set({ status: "skipped", reason: code, detail: (e as Error).message, updatedAt: ctx.now() }).where(eq(recips.id, r.id));
      } else if (code === "rate_limited" || code === "service_paused" || (e instanceof MetaApiError && (e.meta.code === 130429 || e.meta.code === 131056))) {
        await release();
        return { sent, stop: null, waitMs: 60_000, wait: "Sending at the account's per-minute limit." };
      } else if (code === "daily_limit_reached") {
        await release();
        return { sent, stop: null, waitMs: 30 * 60_000, wait: `Daily limit of new conversations reached (${(e as AppError).message}). Continues automatically as the 24h window frees up.` };
      } else if (PAUSE_CODES.has(code)) {
        await release();
        return { sent, stop: (e as Error).message };
      } else {
        await ctx.db.update(recips).set({ status: "failed", reason: code, detail: (e as Error).message.slice(0, 300), updatedAt: ctx.now() }).where(eq(recips.id, r.id));
      }
    }
  }
  return { sent, stop: null };
}

async function finishIfDone(ctx: Ctx, b: Broadcast) {
  const [left] = await ctx.db.select({ n: count() }).from(recips).where(and(eq(recips.broadcastId, b.id), inArray(recips.status, ["pending", "sending"])));
  if ((left?.n ?? 0) > 0) return false;
  const u = await update(ctx, b, { status: "completed", finishedAt: ctx.now(), waitReason: null });
  const s = await stats(ctx, u);
  await event(ctx, u, "broadcast.completed", { sent: s.sent, failed: s.failed, skipped: s.skipped, delivered: s.delivered, read: s.read, replied: s.replied, opted_out: s.opted_out });
  return true;
}

async function step(ctx: Ctx, b: Broadcast) {
  const now = ctx.now();
  const phone = await ctx.db.query.phoneNumbers.findFirst({ where: and(eq(phoneNumbers.id, b.phoneNumberId), eq(phoneNumbers.status, "connected")) });
  if (!phone) return autoPause(ctx, b, "The number was disconnected.");
  if (b.category === "MARKETING" && phone.marketingPausedReason) return autoPause(ctx, b, `Marketing is paused on this number: ${phone.marketingPausedReason}`);
  if (phone.metaQualityRating === "RED") return autoPause(ctx, b, "Meta rated this number's quality low (red). Sending more now risks a lower messaging limit or a block.");

  if (b.status === "testing") {
    const c = await counts(ctx, b.id);
    const testLeft = c.by("pending", "test") + c.by("sending", "test");
    if (testLeft) {
      const r = await sendBatch(ctx, b, "test");
      if (r.stop) return autoPause(ctx, b, r.stop);
      if ("waitMs" in r && r.waitMs) await update(ctx, b, { nextRunAt: new Date(now.getTime() + r.waitMs), waitReason: r.wait as string });
      else if (b.waitReason) await update(ctx, b, { waitReason: null });
      const after = await counts(ctx, b.id);
      if (!(after.by("pending", "test") + after.by("sending", "test")))
        await update(ctx, b, { nextRunAt: new Date(ctx.now().getTime() + b.testWaitMinutes * 60_000), waitReason: `Test batch sent. Waiting ${b.testWaitMinutes} minutes to see how it lands.` });
      return;
    }
    // Test done and the wait is over: decide.
    const s = await stats(ctx, b, "test");
    const bad = unhealthy({ ...b, rules: { ...b.rules, min_sample: Math.min(b.rules.min_sample, Math.max(1, s.attempted)) } }, s);
    const summary = { sent: s.sent, delivered: s.delivered, read: s.read, failed: s.failed, skipped: s.skipped, replied: s.replied, opted_out: s.opted_out, rates: s.rates };
    if (bad) {
      await event(ctx, b, "broadcast.test_completed", { ...summary, outcome: "paused" });
      return autoPause(ctx, b, `Test batch: ${bad}`);
    }
    if (b.approveAfterTest) {
      const u = await update(ctx, b, { status: "awaiting_approval", nextRunAt: null, waitReason: null });
      await event(ctx, u, "broadcast.test_completed", { ...summary, outcome: "awaiting_approval" });
      return;
    }
    const u = await update(ctx, b, { status: "running", nextRunAt: null, waitReason: null, rampedAt: ctx.now() });
    await event(ctx, u, "broadcast.test_completed", { ...summary, outcome: "continuing" });
    return;
  }

  // running
  const s = await stats(ctx, b);
  const bad = unhealthy(b, s);
  if (bad) return autoPause(ctx, b, bad);
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, b.workspaceId) });
  const limits = await limitsFor(ctx, acct!);
  if (b.rampedAt && now.getTime() - b.rampedAt.getTime() >= RAMP_EVERY_MS && b.rate < limits.messages_per_minute) {
    b = await update(ctx, b, { rate: Math.min(b.rate * 2, limits.messages_per_minute), rampedAt: now });
  }
  const r = await sendBatch(ctx, b, null);
  if (r.stop) return autoPause(ctx, b, r.stop);
  if ("waitMs" in r && r.waitMs) return void (await update(ctx, b, { nextRunAt: new Date(now.getTime() + r.waitMs), waitReason: r.wait as string }));
  if (b.waitReason) await update(ctx, b, { waitReason: null });
  await finishIfDone(ctx, b);
}

/** One pass over all active broadcasts. Returns how many it advanced. */
export async function tickBroadcasts(ctx: Ctx) {
  const now = ctx.now();
  // Recover recipients stuck in "sending" (a node died mid-send). The idempotency key prevents a double send.
  await ctx.db.update(recips).set({ status: "pending" }).where(and(eq(recips.status, "sending"), lt(recips.updatedAt, new Date(now.getTime() - STUCK_MS))));
  const due = await ctx.db.select().from(broadcasts).where(and(eq(broadcasts.status, "scheduled"), lte(broadcasts.scheduledAt, now)));
  for (const b of due) await begin(ctx, b);
  const active = await ctx.db
    .select()
    .from(broadcasts)
    .where(and(inArray(broadcasts.status, ["testing", "running"]), or(isNull(broadcasts.nextRunAt), lte(broadcasts.nextRunAt, now))));
  for (const b of active) {
    try {
      await step(ctx, b);
    } catch (e) {
      ctx.log.error({ err: e, broadcast: b.id }, "broadcast step failed");
    }
  }
  return active.length + due.length;
}

export function startBroadcaster(ctx: Ctx, intervalMs = 5000) {
  let stopped = false;
  let running: Promise<unknown> = Promise.resolve();
  const loop = async () => {
    while (!stopped) {
      running = tickBroadcasts(ctx).catch((e) => ctx.log.error({ err: e }, "broadcast tick failed"));
      await running;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  };
  void loop();
  return async () => {
    stopped = true;
    await running;
  };
}
