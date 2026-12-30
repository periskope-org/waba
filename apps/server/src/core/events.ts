import { and, eq, gt, asc, inArray, isNull, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema, type Db } from "../db/client.js";
import { newId } from "../lib/ids.js";

const { events, eventDedupeKeys, webhookEndpoints, webhookDeliveries } = schema;

/**
 * Event catalog. Customers subscribe webhook endpoints to these (wildcards like `message.*` work),
 * and agents read them with events_poll.
 */
export const EVENT_TYPES = {
  "message.received": "A customer sent a message to one of your numbers.",
  "message.sent": "Meta accepted an outbound message for delivery.",
  "message.delivered": "An outbound message reached the customer's device.",
  "message.read": "The customer read an outbound message.",
  "message.played": "The customer played an outbound voice message.",
  "message.failed": "An outbound message could not be delivered (see data.errors).",
  "message.echo": "Coexistence: the business sent a message from the WhatsApp Business app.",
  "template.status_updated": "A template was approved, rejected, paused, disabled, …",
  "template.category_updated": "Meta changed (or will change) a template's category.",
  "template.quality_updated": "A template's quality score changed.",
  "phone_number.quality_updated": "A number's quality rating or messaging limit changed.",
  "phone_number.name_updated": "A display name review finished.",
  "whatsapp_account.updated": "Account-level update from Meta (review, restrictions, offboarding, …).",
  "whatsapp_account.disconnected": "The customer removed our access, or the coexistence link broke.",
  "whatsapp_account.alert": "Meta sent an account alert (e.g. messaging limit request denied).",
  "workspace.restricted": "This service restricted part of the account (sending, marketing or templates), automatically or by an operator. data.until says when it lifts.",
  "contact.opted_out": "A customer asked to stop (replied STOP or turned off marketing in WhatsApp). They're on the do-not-contact list for marketing.",
  "contact.opted_in": "A customer who had replied STOP replied START; they're off the do-not-contact list.",
  "whatsapp_account.marketing_messages_onboarded": "The business accepted the Marketing Messages API terms for this WABA; marketing templates now go through it.",
  "message.link_clicked": "A customer tapped a link or button in a marketing message sent through the Marketing Messages API. data.click has Meta's click details (component, click_id, tracking_token).",
  "contact.identity_changed": "WhatsApp gave a customer a new business-scoped user id (they changed number, or their id was regenerated). data.previous_user_id and data.user_id; after a number change, data.wa_id is the new number and data.previous_wa_id the old one. History, sends and the do-not-contact list follow them.",
  "contact.phone_shared": "A customer who uses a username shared their phone number (tapped a request-contact-info button). data.wa_id and data.user_id are now linked.",
  "broadcast.started": "A broadcast started sending (test batch first when it has one).",
  "broadcast.test_completed": "A broadcast's test batch finished; data.outcome is continuing, awaiting_approval or paused, with the test results.",
  "broadcast.paused": "A broadcast paused, by request or automatically (data.by = system) because failures or opt-outs spiked or the number was flagged. data.reason says why.",
  "broadcast.completed": "A broadcast finished; data has the final counts.",
  "broadcast.cancelled": "A broadcast was cancelled; unsent recipients were skipped.",
  "quality.warning": "An early sign that a number or template's quality is slipping (opt-outs, undeliverable numbers, Meta holding back marketing, medium/low rating). data has what to do. At most once per signal per day.",
  "onboarding.completed": "A number finished onboarding and is ready to use.",
  "onboarding.failed": "Onboarding failed (see data.error).",
  "coexistence.contacts_synced": "Coexistence: contacts from the WhatsApp Business app were synced.",
  "coexistence.history_synced": "Coexistence: a chunk of chat history was imported.",
  "webhook.test": "Test event sent by webhook_test.",
  "meta.unhandled": "A Meta webhook field we do not normalise yet; raw value in data.",
} as const;
export type EventType = keyof typeof EVENT_TYPES;

export interface PublicEvent {
  id: string;
  cursor: string;
  type: string;
  created_at: string;
  account_id: string;
  waba_id: string | null;
  phone_number_id: string | null;
  data: Record<string, unknown>;
}

export const toPublic = (e: typeof events.$inferSelect): PublicEvent => ({
  id: e.id,
  cursor: String(e.seq),
  type: e.type,
  created_at: e.createdAt.toISOString(),
  account_id: e.workspaceId,
  waba_id: e.metaWabaId,
  phone_number_id: e.metaPhoneNumberId,
  data: e.data,
});

export function typeMatches(filters: string[], type: string): boolean {
  if (!filters.length) return true;
  return filters.some((f) => f === "*" || f === type || (f.endsWith(".*") && type.startsWith(f.slice(0, -1))));
}

/**
 * Persist an event and fan it out to every matching webhook endpoint in one transaction.
 * Idempotent on (account, dedupeKey): Meta retries webhooks for days, so the same source event
 * must never produce two customer deliveries.
 */
export async function emitEvent(
  ctx: Ctx,
  e: {
    workspaceId: string;
    type: EventType;
    data: Record<string, unknown>;
    /** Meta's ids, so events and webhook filters speak the ids agents use. */
    metaWabaId?: string | null;
    metaPhoneNumberId?: string | null;
    customerId?: string | null;
    /** Source key (e.g. `st:<wamid>:delivered`): the same key never fires twice (kept 7 days). */
    dedupeKey?: string;
    /** Deliver only to this endpoint (used by webhook_test). */
    onlyEndpointId?: string;
  },
  db: Db = ctx.db,
): Promise<PublicEvent | null> {
  return db.transaction(async (tx) => {
    if (e.dedupeKey) {
      const fresh = await tx.insert(eventDedupeKeys).values({ workspaceId: e.workspaceId, dedupeKey: e.dedupeKey, createdAt: ctx.now() }).onConflictDoNothing().returning();
      if (!fresh.length) return null; // duplicate
    }
    const inserted = await tx
      .insert(events)
      .values({
        id: newId("evt"),
        workspaceId: e.workspaceId,
        type: e.type,
        metaWabaId: e.metaWabaId ?? null,
        metaPhoneNumberId: e.metaPhoneNumberId ?? null,
        customerId: e.customerId ?? null,
        data: e.data,
        dedupeKey: e.dedupeKey ?? null,
        createdAt: ctx.now(),
      })
      .returning();
    const ev = inserted[0]!;

    const endpoints = await tx
      .select()
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.workspaceId, e.workspaceId),
          isNull(webhookEndpoints.deletedAt),
          inArray(webhookEndpoints.status, ["active", "paused"]),
          e.onlyEndpointId ? eq(webhookEndpoints.id, e.onlyEndpointId) : sql`true`,
        ),
      );
    // An event aimed at one endpoint (webhook_test) goes there whatever its event-type and number filters say.
    const targets = e.onlyEndpointId
      ? endpoints
      : endpoints.filter(
          (ep) =>
            e.type !== "webhook.test" &&
            typeMatches(ep.eventTypes, e.type) &&
            (!ep.metaPhoneNumberIds.length || (e.metaPhoneNumberId && ep.metaPhoneNumberIds.includes(e.metaPhoneNumberId))),
        );
    if (targets.length) {
      await tx.insert(webhookDeliveries).values(
        targets.map((ep) => ({ id: newId("dlv"), workspaceId: e.workspaceId, endpointId: ep.id, eventSeq: ev.seq, nextAttemptAt: ctx.now(), createdAt: ctx.now() })),
      );
    }
    return toPublic(ev);
  });
}

/** Cursor-based pull for agents that can't host a webhook URL. */
export async function pollEvents(ctx: Ctx, workspaceId: string, q: { after?: string; types?: string[]; phoneNumberId?: string; limit?: number }) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
  const after = q.after ? Number(q.after) : 0;
  // Over-fetch so type filtering in JS still fills the page; types are few, so this stays cheap.
  const rows = await ctx.db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        gt(events.seq, Number.isFinite(after) ? after : 0),
        q.phoneNumberId ? eq(events.metaPhoneNumberId, q.phoneNumberId) : sql`true`,
      ),
    )
    .orderBy(asc(events.seq))
    .limit(limit * 4);
  const out: PublicEvent[] = [];
  let lastSeen = after;
  for (const r of rows) {
    lastSeen = r.seq;
    if (typeMatches(q.types ?? [], r.type)) out.push(toPublic(r));
    if (out.length >= limit) break;
  }
  return { events: out, next_cursor: String(lastSeen), has_more: rows.length === limit * 4 || out.length >= limit };
}

export async function getEvent(ctx: Ctx, workspaceId: string, id: string) {
  const e = await ctx.db.query.events.findFirst({ where: and(eq(events.workspaceId, workspaceId), eq(events.id, id)) });
  return e ? toPublic(e) : null;
}
