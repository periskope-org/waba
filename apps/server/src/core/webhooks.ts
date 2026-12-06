import { and, eq, desc, inArray, isNull, lte, or, lt, gte, sql } from "drizzle-orm";
import { lookup } from "node:dns/promises";
import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { EVENT_TYPES, emitEvent, toPublic } from "./events.js";

const { webhookEndpoints, webhookDeliveries, webhookAttempts, events } = schema;

/** Retry schedule after each failed attempt (≈ 3 days total), then the delivery is marked failed. */
export const RETRY_SCHEDULE_S = [10, 60, 5 * 60, 30 * 60, 2 * 3600, 5 * 3600, 10 * 3600, 24 * 3600, 24 * 3600];
/** Disable an endpoint after this many consecutive failed attempts with no success in DISABLE_AFTER_DAYS. */
export const DISABLE_AFTER_FAILURES = 50;
export const DISABLE_AFTER_DAYS = 3;
const ROTATION_OVERLAP_MS = 24 * 3600_000;
const DELIVERY_TIMEOUT_MS = 10_000;

// ───────────────────────────── Signing (Standard Webhooks) ─────────────────────────────

/** Secrets use the Standard Webhooks format `whsec_<base64>`, so receivers can use off-the-shelf verifiers. */
export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64")}`;

export function signPayload(secret: string, msgId: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return "v1," + createHmac("sha256", key).update(`${msgId}.${timestamp}.${body}`).digest("base64");
}

// ───────────────────────────── URL safety ─────────────────────────────

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]!) : false;
  }
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/** Reject non-HTTPS and private/internal targets (SSRF). Dev/test allow http://localhost for local receivers. */
export async function assertDeliverableUrl(ctx: Ctx, raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("invalid_url", `Not a valid URL: ${raw}`);
  }
  const prod = ctx.cfg.NODE_ENV === "production";
  if (url.protocol !== "https:" && (prod || url.protocol !== "http:")) {
    throw new AppError("invalid_url", "Webhook URLs must use https.", "Provide an https:// URL.");
  }
  if (url.username || url.password) throw new AppError("invalid_url", "Webhook URLs must not contain credentials.");
  if (!prod) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new AppError("invalid_url", `Cannot resolve ${host}.`, "Check the hostname.");
  if (addrs.some((a) => isPrivateAddress(a.address))) {
    throw new AppError("invalid_url", "Webhook URLs must resolve to a public address.", "Use a publicly reachable https endpoint.");
  }
  return url;
}

// ───────────────────────────── Endpoint management ─────────────────────────────

function validateEventTypes(types: string[]) {
  const known = Object.keys(EVENT_TYPES);
  const bad = types.filter((t) => t !== "*" && !known.includes(t) && !(t.endsWith(".*") && known.some((k) => k.startsWith(t.slice(0, -1)))));
  if (bad.length) throw new AppError("invalid_event_types", `Unknown event types: ${bad.join(", ")}`, "Call webhook_event_types for the catalog.");
}

const publicEndpoint = (e: typeof webhookEndpoints.$inferSelect) => ({
  id: e.id,
  url: e.url,
  description: e.description,
  event_types: e.eventTypes.length ? e.eventTypes : ["*"],
  phone_number_ids: e.metaPhoneNumberIds,
  status: e.status,
  disabled_reason: e.disabledReason,
  consecutive_failures: e.consecutiveFailures,
  last_success_at: e.lastSuccessAt?.toISOString() ?? null,
  created_at: e.createdAt.toISOString(),
});

export async function createEndpoint(
  ctx: Ctx,
  workspaceId: string,
  input: { url: string; eventTypes?: string[]; phoneNumberIds?: string[]; description?: string; createdBy?: string },
) {
  await assertDeliverableUrl(ctx, input.url);
  const eventTypes = (input.eventTypes ?? []).filter((t) => t !== "*");
  validateEventTypes(eventTypes);
  const count = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), isNull(webhookEndpoints.deletedAt)));
  if ((count[0]?.n ?? 0) >= 20) throw new AppError("limit_reached", "An account can have at most 20 webhook endpoints.", "Delete an unused endpoint first.");
  const secret = newWebhookSecret();
  const [row] = await ctx.db
    .insert(webhookEndpoints)
    .values({
      id: newId("whk"),
      workspaceId,
      url: input.url,
      description: input.description,
      eventTypes,
      metaPhoneNumberIds: input.phoneNumberIds ?? [],
      createdBy: input.createdBy,
      secretSealed: ctx.sealer.seal(secret),
    })
    .returning();
  return { ...publicEndpoint(row!), secret };
}

async function loadEndpoint(ctx: Ctx, workspaceId: string, id: string) {
  const ep = await ctx.db.query.webhookEndpoints.findFirst({
    where: and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId), isNull(webhookEndpoints.deletedAt)),
  });
  if (!ep) throw new AppError("not_found", `Webhook endpoint ${id} not found`, "Call webhook_list to see endpoints.", 404);
  return ep;
}

export async function listEndpoints(ctx: Ctx, workspaceId: string) {
  const rows = await ctx.db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), isNull(webhookEndpoints.deletedAt)))
    .orderBy(desc(webhookEndpoints.createdAt));
  return rows.map(publicEndpoint);
}

export async function getEndpoint(ctx: Ctx, workspaceId: string, id: string) {
  const ep = await loadEndpoint(ctx, workspaceId, id);
  const stats = await ctx.db
    .select({ status: webhookDeliveries.status, n: sql<number>`count(*)::int` })
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.endpointId, id), gte(webhookDeliveries.createdAt, new Date(ctx.now().getTime() - 7 * 86400_000))))
    .groupBy(webhookDeliveries.status);
  return { ...publicEndpoint(ep), deliveries_last_7d: Object.fromEntries(stats.map((s) => [s.status, s.n])) };
}

export async function updateEndpoint(
  ctx: Ctx,
  workspaceId: string,
  id: string,
  patch: { url?: string; eventTypes?: string[]; phoneNumberIds?: string[]; description?: string; status?: "active" | "paused" },
) {
  const ep = await loadEndpoint(ctx, workspaceId, id);
  if (patch.url) await assertDeliverableUrl(ctx, patch.url);
  if (patch.eventTypes) validateEventTypes(patch.eventTypes.filter((t) => t !== "*"));
  const reenabling = patch.status === "active" && ep.status !== "active";
  const [row] = await ctx.db
    .update(webhookEndpoints)
    .set({
      url: patch.url ?? ep.url,
      eventTypes: patch.eventTypes ? patch.eventTypes.filter((t) => t !== "*") : ep.eventTypes,
      metaPhoneNumberIds: patch.phoneNumberIds ?? ep.metaPhoneNumberIds,
      description: patch.description ?? ep.description,
      status: patch.status ?? ep.status,
      ...(reenabling ? { disabledReason: null, consecutiveFailures: 0 } : {}),
      updatedAt: ctx.now(),
    })
    .where(eq(webhookEndpoints.id, id))
    .returning();
  return publicEndpoint(row!);
}

export async function deleteEndpoint(ctx: Ctx, workspaceId: string, id: string) {
  await loadEndpoint(ctx, workspaceId, id);
  await ctx.db.transaction(async (tx) => {
    await tx.update(webhookEndpoints).set({ deletedAt: ctx.now(), status: "disabled", disabledReason: "deleted" }).where(eq(webhookEndpoints.id, id));
    await tx
      .update(webhookDeliveries)
      .set({ status: "cancelled" })
      .where(and(eq(webhookDeliveries.endpointId, id), eq(webhookDeliveries.status, "pending")));
  });
  return { deleted: id };
}

/** New secret now; the old one keeps signing (as a second signature) for 24h so receivers can roll over. */
export async function rotateSecret(ctx: Ctx, workspaceId: string, id: string) {
  const ep = await loadEndpoint(ctx, workspaceId, id);
  const secret = newWebhookSecret();
  await ctx.db
    .update(webhookEndpoints)
    .set({
      secretSealed: ctx.sealer.seal(secret),
      previousSecretSealed: ep.secretSealed,
      previousSecretExpiresAt: new Date(ctx.now().getTime() + ROTATION_OVERLAP_MS),
      updatedAt: ctx.now(),
    })
    .where(eq(webhookEndpoints.id, id));
  return { id, secret, previous_secret_valid_until: new Date(ctx.now().getTime() + ROTATION_OVERLAP_MS).toISOString() };
}

/** Send a webhook.test event to one endpoint right now and report what the receiver said. */
export async function testEndpoint(ctx: Ctx, workspaceId: string, id: string) {
  await loadEndpoint(ctx, workspaceId, id);
  const ev = await emitEvent(ctx, {
    workspaceId,
    type: "webhook.test",
    data: { message: "This is a test event. If you can read this, your endpoint works." },
    onlyEndpointId: id,
  });
  const dlv = await ctx.db.query.webhookDeliveries.findFirst({
    where: and(eq(webhookDeliveries.endpointId, id), eq(webhookDeliveries.eventSeq, Number(ev!.cursor))),
  });
  // Take the lease first, or the delivery worker may send it too (seen in production: the receiver got it twice).
  const now = ctx.now();
  const mine = await ctx.db
    .update(webhookDeliveries)
    .set({ lockedUntil: new Date(now.getTime() + 60_000) })
    .where(and(eq(webhookDeliveries.id, dlv!.id), or(isNull(webhookDeliveries.lockedUntil), lt(webhookDeliveries.lockedUntil, now))))
    .returning({ id: webhookDeliveries.id });
  if (mine.length) return { event_id: ev!.id, delivery_id: dlv!.id, ...(await attemptDelivery(ctx, dlv!.id)) };
  // The worker got there first: report its attempt.
  for (let i = 0; i < 30; i++) {
    const d = await ctx.db.query.webhookDeliveries.findFirst({ where: eq(webhookDeliveries.id, dlv!.id) });
    if (d && (d.status !== "pending" || d.attemptCount > 0)) {
      return { event_id: ev!.id, delivery_id: dlv!.id, ok: d.status === "succeeded", status_code: d.lastStatusCode, error: d.lastError, duration_ms: 0 };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { event_id: ev!.id, delivery_id: dlv!.id, ok: false, status_code: null, error: "still sending; check the delivery log", duration_ms: 0 };
}

// ───────────────────────────── Delivery log & replay ─────────────────────────────

export async function listDeliveries(
  ctx: Ctx,
  workspaceId: string,
  q: { endpointId?: string; status?: "pending" | "succeeded" | "failed" | "cancelled"; eventId?: string; limit?: number },
) {
  let eventSeq: number | undefined;
  if (q.eventId) {
    const ev = await ctx.db.query.events.findFirst({ where: and(eq(events.workspaceId, workspaceId), eq(events.id, q.eventId)) });
    if (!ev) return [];
    eventSeq = ev.seq;
  }
  const rows = await ctx.db
    .select({ d: webhookDeliveries, eventId: events.id, eventType: events.type })
    .from(webhookDeliveries)
    .innerJoin(events, eq(events.seq, webhookDeliveries.eventSeq))
    .where(
      and(
        eq(webhookDeliveries.workspaceId, workspaceId),
        q.endpointId ? eq(webhookDeliveries.endpointId, q.endpointId) : sql`true`,
        q.status ? eq(webhookDeliveries.status, q.status) : sql`true`,
        eventSeq !== undefined ? eq(webhookDeliveries.eventSeq, eventSeq) : sql`true`,
      ),
    )
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(Math.min(q.limit ?? 50, 200));
  return rows.map(({ d, eventId, eventType }) => ({
    id: d.id,
    endpoint_id: d.endpointId,
    event_id: eventId,
    event_type: eventType,
    status: d.status,
    attempts: d.attemptCount,
    next_attempt_at: d.status === "pending" ? d.nextAttemptAt.toISOString() : null,
    last_status_code: d.lastStatusCode,
    last_error: d.lastError,
    is_replay: d.isReplay,
    delivered_at: d.deliveredAt?.toISOString() ?? null,
    created_at: d.createdAt.toISOString(),
  }));
}

export async function getDeliveryAttempts(ctx: Ctx, workspaceId: string, deliveryId: string) {
  const d = await ctx.db.query.webhookDeliveries.findFirst({
    where: and(eq(webhookDeliveries.id, deliveryId), eq(webhookDeliveries.workspaceId, workspaceId)),
  });
  if (!d) throw new AppError("not_found", `Delivery ${deliveryId} not found`, "Call webhook_deliveries to list deliveries.", 404);
  const attempts = await ctx.db.select().from(webhookAttempts).where(eq(webhookAttempts.deliveryId, deliveryId)).orderBy(desc(webhookAttempts.attemptedAt));
  return attempts.map((a) => ({
    at: a.attemptedAt.toISOString(),
    status_code: a.statusCode,
    duration_ms: a.durationMs,
    error: a.error,
    response_snippet: a.responseSnippet,
  }));
}

/**
 * Re-send stored events. Either specific events (`eventIds`), or everything that failed for an
 * endpoint (`onlyFailed`), optionally bounded by a time window. Creates fresh deliveries; history is kept.
 */
export async function replay(
  ctx: Ctx,
  workspaceId: string,
  input: { endpointId: string; eventIds?: string[]; since?: string; until?: string; onlyFailed?: boolean },
) {
  const ep = await loadEndpoint(ctx, workspaceId, input.endpointId);
  if (ep.status === "disabled") throw new AppError("endpoint_disabled", "This endpoint is disabled.", "Re-enable it with webhook_update status=active first.");
  let seqs: number[];
  if (input.eventIds?.length) {
    const rows = await ctx.db
      .select({ seq: events.seq })
      .from(events)
      .where(and(eq(events.workspaceId, workspaceId), inArray(events.id, input.eventIds)));
    seqs = rows.map((r) => r.seq);
  } else {
    const since = input.since ? new Date(input.since) : new Date(ctx.now().getTime() - 3 * 86400_000);
    const until = input.until ? new Date(input.until) : ctx.now();
    if (input.onlyFailed ?? true) {
      const rows = await ctx.db
        .selectDistinct({ seq: webhookDeliveries.eventSeq })
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.endpointId, ep.id),
            eq(webhookDeliveries.status, "failed"),
            gte(webhookDeliveries.createdAt, since),
            lte(webhookDeliveries.createdAt, until),
          ),
        );
      seqs = rows.map((r) => r.seq);
    } else {
      const rows = await ctx.db
        .select({ seq: events.seq, type: events.type })
        .from(events)
        .where(and(eq(events.workspaceId, workspaceId), gte(events.createdAt, since), lte(events.createdAt, until)));
      const { typeMatches } = await import("./events.js");
      seqs = rows.filter((r) => r.type !== "webhook.test" && typeMatches(ep.eventTypes, r.type)).map((r) => r.seq);
    }
  }
  if (seqs.length > 5000) throw new AppError("too_many", `That would replay ${seqs.length} events.`, "Narrow the time window (max 5000 per replay).");
  if (seqs.length) {
    await ctx.db.insert(webhookDeliveries).values(
      seqs.map((seq) => ({ id: newId("dlv"), workspaceId, endpointId: ep.id, eventSeq: seq, isReplay: true, nextAttemptAt: ctx.now() })),
    );
  }
  return { endpoint_id: ep.id, queued: seqs.length };
}

// ───────────────────────────── Dispatcher ─────────────────────────────

/** Claim due deliveries (safe with many workers: SKIP LOCKED + a lease). */
export async function claimDue(ctx: Ctx, limit = 50): Promise<string[]> {
  const now = ctx.now();
  const lease = new Date(now.getTime() + 60_000);
  const due = ctx.db
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.status, "pending"),
        lte(webhookDeliveries.nextAttemptAt, now),
        or(isNull(webhookDeliveries.lockedUntil), lt(webhookDeliveries.lockedUntil, now)),
      ),
    )
    .orderBy(webhookDeliveries.nextAttemptAt)
    .limit(limit)
    .for("update", { skipLocked: true });
  const rows = await ctx.db
    .update(webhookDeliveries)
    .set({ lockedUntil: lease })
    .where(inArray(webhookDeliveries.id, due))
    .returning({ id: webhookDeliveries.id });
  return rows.map((r) => r.id);
}

export async function attemptDelivery(ctx: Ctx, deliveryId: string): Promise<{ ok: boolean; status_code: number | null; error: string | null; duration_ms: number }> {
  const d = await ctx.db.query.webhookDeliveries.findFirst({ where: eq(webhookDeliveries.id, deliveryId) });
  if (!d || d.status !== "pending") return { ok: false, status_code: null, error: "not pending", duration_ms: 0 };
  const ep = await ctx.db.query.webhookEndpoints.findFirst({ where: eq(webhookEndpoints.id, d.endpointId) });
  if (!ep || ep.deletedAt || ep.status === "disabled") {
    await ctx.db.update(webhookDeliveries).set({ status: "cancelled", lockedUntil: null }).where(eq(webhookDeliveries.id, d.id));
    return { ok: false, status_code: null, error: "endpoint disabled", duration_ms: 0 };
  }
  if (ep.status === "paused") {
    // Hold, don't burn retries. Check again in 5 minutes.
    await ctx.db
      .update(webhookDeliveries)
      .set({ nextAttemptAt: new Date(ctx.now().getTime() + 5 * 60_000), lockedUntil: null })
      .where(eq(webhookDeliveries.id, d.id));
    return { ok: false, status_code: null, error: "endpoint paused", duration_ms: 0 };
  }
  const ev = await ctx.db.query.events.findFirst({ where: eq(events.seq, d.eventSeq) });
  const body = JSON.stringify(toPublic(ev!));
  const ts = Math.floor(ctx.now().getTime() / 1000);
  const sigs = [signPayload(ctx.sealer.open(ep.secretSealed), ev!.id, ts, body)];
  if (ep.previousSecretSealed && ep.previousSecretExpiresAt && ep.previousSecretExpiresAt > ctx.now()) {
    sigs.push(signPayload(ctx.sealer.open(ep.previousSecretSealed), ev!.id, ts, body));
  }

  const started = Date.now();
  let statusCode: number | null = null;
  let error: string | null = null;
  let snippet: string | null = null;
  try {
    await assertDeliverableUrl(ctx, ep.url); // re-check at send time (DNS may have changed)
    const res = await ctx.fetch(ep.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        "user-agent": `${ctx.cfg.SERVICE_NAME.replace(/\s+/g, "-")}-Webhooks/1.0`,
        "webhook-id": ev!.id,
        "webhook-timestamp": String(ts),
        "webhook-signature": sigs.join(" "),
        "x-event-type": ev!.type,
        "x-delivery-id": d.id,
        "x-delivery-attempt": String(d.attemptCount + 1),
      },
      body,
    });
    statusCode = res.status;
    snippet = (await res.text().catch(() => "")).slice(0, 500) || null;
    if (res.status < 200 || res.status >= 300) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e instanceof AppError ? e.message : (e as Error).name === "TimeoutError" ? `timeout after ${DELIVERY_TIMEOUT_MS}ms` : (e as Error).message;
  }
  const duration = Date.now() - started;
  const ok = error === null;
  const attemptNo = d.attemptCount + 1;

  await ctx.db.transaction(async (tx) => {
    await tx.insert(webhookAttempts).values({ deliveryId: d.id, statusCode, durationMs: duration, error, responseSnippet: snippet });
    if (ok) {
      await tx
        .update(webhookDeliveries)
        .set({ status: "succeeded", attemptCount: attemptNo, lastStatusCode: statusCode, lastError: null, deliveredAt: ctx.now(), lockedUntil: null })
        .where(eq(webhookDeliveries.id, d.id));
      await tx.update(webhookEndpoints).set({ consecutiveFailures: 0, lastSuccessAt: ctx.now() }).where(eq(webhookEndpoints.id, ep.id));
      return;
    }
    const delay = RETRY_SCHEDULE_S[attemptNo - 1];
    const exhausted = delay === undefined;
    const jitter = delay ? Math.floor(Math.random() * Math.min(delay, 60) * 1000 * 0.2) : 0;
    await tx
      .update(webhookDeliveries)
      .set({
        status: exhausted ? "failed" : "pending",
        attemptCount: attemptNo,
        lastStatusCode: statusCode,
        lastError: error,
        nextAttemptAt: exhausted ? ctx.now() : new Date(ctx.now().getTime() + delay! * 1000 + jitter),
        lockedUntil: null,
      })
      .where(eq(webhookDeliveries.id, d.id));
    // Atomic increment: many deliveries to one endpoint fail concurrently.
    const [cur] = await tx
      .update(webhookEndpoints)
      .set({ consecutiveFailures: sql`${webhookEndpoints.consecutiveFailures} + 1` })
      .where(eq(webhookEndpoints.id, ep.id))
      .returning({ failures: webhookEndpoints.consecutiveFailures, lastSuccessAt: webhookEndpoints.lastSuccessAt, createdAt: webhookEndpoints.createdAt });
    const staleSince = cur!.lastSuccessAt ?? cur!.createdAt;
    if (cur!.failures >= DISABLE_AFTER_FAILURES && ctx.now().getTime() - staleSince.getTime() > DISABLE_AFTER_DAYS * 86400_000) {
      await tx
        .update(webhookEndpoints)
        .set({ status: "disabled", disabledReason: `Disabled after ${cur!.failures} consecutive failures (last: ${error})` })
        .where(and(eq(webhookEndpoints.id, ep.id), inArray(webhookEndpoints.status, ["active", "paused"])));
    }
  });
  if (!ok) ctx.log.info({ deliveryId: d.id, endpoint: ep.id, attempt: attemptNo, error }, "webhook delivery failed");
  return { ok, status_code: statusCode, error, duration_ms: duration };
}

/** One dispatcher tick. Returns how many deliveries were attempted. */
export async function dispatchOnce(ctx: Ctx, opts: { limit?: number; concurrency?: number } = {}) {
  const ids = await claimDue(ctx, opts.limit ?? 50);
  const conc = opts.concurrency ?? 10;
  for (let i = 0; i < ids.length; i += conc) {
    await Promise.all(ids.slice(i, i + conc).map((id) => attemptDelivery(ctx, id).catch((e) => ctx.log.error({ err: e, id }, "delivery crashed"))));
  }
  return ids.length;
}

export function startDispatcher(ctx: Ctx, intervalMs = 1000) {
  let stopped = false;
  let running: Promise<unknown> = Promise.resolve();
  const loop = async () => {
    while (!stopped) {
      running = dispatchOnce(ctx).catch((e) => ctx.log.error({ err: e }, "dispatcher tick failed"));
      const n = (await running) as number;
      if (!n) await new Promise((r) => setTimeout(r, intervalMs));
    }
  };
  void loop();
  return async () => {
    stopped = true;
    await running;
  };
}
