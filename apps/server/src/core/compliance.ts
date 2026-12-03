/**
 * Do-not-contact list, opt-in import and erasure.
 *
 * One list per workspace, shared by all its numbers. Sends to people on it are refused unless the
 * caller gives an override reason; overrides are allowed (the business decides) but logged and
 * warned about, because messaging people who asked to stop is what gets numbers blocked by Meta.
 */
import { and, desc, eq, inArray, isNull, lt, or, sql, count, gt } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { audit, actorLabel } from "./access.js";
import { emitEvent } from "./events.js";
import { findCustomer, identitiesOf, isValidAddress, normAddress, resolveMany } from "./customers.js";
import { grantConsent } from "./messages.js";

const { suppressions, customers, customerIdentities, consents, messages, events, apiRequests, metaWebhooks } = schema;

export type Suppression = typeof suppressions.$inferSelect;
export type SuppressionScope = Suppression["scope"];
export type SuppressionReason = Suppression["reason"];
export const REASONS: SuppressionReason[] = ["opted_out", "blocked", "complaint", "imported", "erased", "manual"];
/** Reasons that come from the customer themselves; they count toward the opt-out rate. */
export const CUSTOMER_REASONS: SuppressionReason[] = ["opted_out", "blocked", "complaint"];
export const MAX_BATCH = 1000;

/** Phone numbers become digits only; business-scoped user ids (BSUIDs) are kept exactly. */
export const normRecipient = normAddress;

// Replies that mean "stop", in the languages our customers most often see. Whole message only,
// so "please don't stop the order" never opts anyone out. Deliberately not "cancel" or "end":
// customers send those about orders and appointments.
const STOP_RE =
  /^\s*(stop|stop all|stop promotions|unsubscribe|unsub|opt[\s-]?out|remove me|baja|darme de baja|parar|descadastrar|arrêter|arret|stopp|abmelden|berhenti|band karo|बंद करो|रोकें|توقف|إلغاء)\s*[.!]*\s*$/i;
const START_RE = /^\s*(start|unstop|subscribe|opt[\s-]?in|resume|alta|volver)\s*[.!]*\s*$/i;

export const isStopReply = (text: string) => STOP_RE.test(text);
export const isStartReply = (text: string) => START_RE.test(text);

/** The active entry for a person, given their customer id or any of their addresses (phone or user id). */
export async function activeSuppression(ctx: Ctx, workspaceId: string, addressOrCustomerId: string) {
  const customerId = addressOrCustomerId.startsWith("cus_") ? addressOrCustomerId : (await findCustomer(ctx, workspaceId, addressOrCustomerId))?.id;
  if (!customerId) return undefined;
  return ctx.db.query.suppressions.findFirst({ where: and(eq(suppressions.workspaceId, workspaceId), eq(suppressions.customerId, customerId), isNull(suppressions.liftedAt)) });
}

/** Whether a suppression stops this send. Replies inside a window the customer opened are always allowed. */
export function suppressionBlocks(s: Suppression, send: { marketing: boolean; businessInitiated: boolean }) {
  return s.scope === "all" ? send.marketing || send.businessInitiated : send.marketing;
}

/** ids: the person's identities, so wa_id shows their current id (phone once known) and user_id alongside. */
export const publicSuppression = (s: Suppression, ids: Array<{ kind: string; value: string }> = []) => ({
  wa_id: ids.find((i) => i.kind === "phone")?.value ?? ids.find((i) => i.kind === "bsuid")?.value ?? s.address,
  user_id: ids.find((i) => i.kind === "bsuid")?.value ?? null,
  address: s.address,
  customer_id: s.customerId,
  scope: s.scope,
  reason: s.reason,
  source: s.source,
  since: s.createdAt.toISOString(),
  added_by: s.createdBy,
  ...(s.liftedAt ? { lifted_at: s.liftedAt.toISOString(), lifted_by: s.liftedBy, lifted_reason: s.liftedReason } : {}),
});

const SCOPE_TEXT: Record<SuppressionScope, string> = {
  marketing: "no marketing messages",
  all: "no messages the business starts (replies within 24h of their message are still allowed)",
};

/**
 * Called by sendMessage once the template category and service window are known. Throws unless an
 * override reason was given; returns a warning to include in the send result when overridden.
 */
export async function checkSuppression(
  ctx: Ctx,
  actor: Actor,
  customerId: string,
  send: { marketing: boolean; businessInitiated: boolean; overrideReason?: string },
): Promise<string | null> {
  const s = await activeSuppression(ctx, actor.workspaceId, customerId);
  if (!s || !suppressionBlocks(s, send)) return null;
  if (!send.overrideReason?.trim()) {
    throw new AppError(
      "do_not_contact",
      `This contact is on the do-not-contact list (${s.reason}: ${s.source}, since ${s.createdAt.toISOString().slice(0, 10)}): ${SCOPE_TEXT[s.scope]}.`,
      "Don't message them. If the human insists, they can override for this one send with override_suppression_reason, but messaging people who asked to stop gets numbers blocked by Meta. Tell the human that first.",
      403,
      { suppression: publicSuppression(s) },
    );
  }
  await audit(ctx, actor.workspaceId, actorLabel(actor), "suppression.overridden", customerId, { reason: send.overrideReason, suppression_reason: s.reason, scope: s.scope });
  return `Sent despite the do-not-contact list (${s.reason}). This override is in the activity log. Repeated overrides lower the number's quality rating and can get it blocked.`;
}

/** Add people to the list. Re-adding widens scope (marketing → all) but never narrows it. */
export async function addSuppressions(
  ctx: Ctx,
  workspaceId: string,
  by: string,
  input: { wa_ids: string[]; scope: SuppressionScope; reason: SuppressionReason; source: string },
) {
  if (input.wa_ids.length > MAX_BATCH) throw new AppError("too_many", `At most ${MAX_BATCH} numbers per call.`, "Split the list into batches.");
  const ids = [...new Set(input.wa_ids.map(normRecipient))];
  const invalid = ids.filter((w) => !isValidAddress(w));
  const valid = ids.filter((w) => w && !invalid.includes(w));
  const byAddress = await resolveMany(ctx, workspaceId, valid);
  const customerIds = [...new Set(byAddress.values())];
  const existing = customerIds.length
    ? await ctx.db.select().from(suppressions).where(and(eq(suppressions.workspaceId, workspaceId), inArray(suppressions.customerId, customerIds), isNull(suppressions.liftedAt)))
    : [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  const now = ctx.now();
  const done = new Set<string>();
  for (const address of valid) {
    const customerId = byAddress.get(address)!;
    if (done.has(customerId)) continue;
    done.add(customerId);
    const e = existing.find((x) => x.customerId === customerId);
    if (!e) {
      await ctx.db
        .insert(suppressions)
        .values({ id: newId("sup"), workspaceId, customerId, address, scope: input.scope, reason: input.reason, source: input.source, createdBy: by, createdAt: now, updatedAt: now })
        .onConflictDoNothing();
      added++;
    } else if (e.scope === "marketing" && input.scope === "all") {
      await ctx.db.update(suppressions).set({ scope: "all", reason: input.reason, source: input.source, updatedAt: now }).where(eq(suppressions.id, e.id));
      updated++;
    } else unchanged++;
  }
  if (added || updated) await audit(ctx, workspaceId, by, "suppression.added", undefined, { count: added + updated, reason: input.reason, scope: input.scope, source: input.source });
  return { added, widened: updated, already_listed: unchanged, invalid };
}

/** Take someone off the list. The entry stays as history (lifted_at). */
export async function liftSuppression(ctx: Ctx, workspaceId: string, by: string, addressRaw: string, reason: string) {
  const address = normRecipient(addressRaw);
  const s = await activeSuppression(ctx, workspaceId, address);
  if (!s) throw new AppError("not_found", `${addressRaw} isn't on the do-not-contact list.`, undefined, 404);
  await ctx.db.update(suppressions).set({ liftedAt: ctx.now(), liftedBy: by, liftedReason: reason, updatedAt: ctx.now() }).where(eq(suppressions.id, s.id));
  await audit(ctx, workspaceId, by, "suppression.removed", s.customerId, { reason, was: s.reason, address });
  return {
    wa_id: s.address,
    removed: true,
    ...(CUSTOMER_REASONS.includes(s.reason) || s.reason === "erased"
      ? { warning: `This person asked not to be contacted (${s.reason}: ${s.source}). Only remove them if they asked to hear from you again.` }
      : {}),
  };
}

export async function listSuppressions(
  ctx: Ctx,
  workspaceId: string,
  q: { reason?: SuppressionReason; wa_id?: string; include_lifted?: boolean; before?: string; limit?: number },
) {
  const conds = [eq(suppressions.workspaceId, workspaceId)];
  if (!q.include_lifted) conds.push(isNull(suppressions.liftedAt));
  if (q.reason) conds.push(eq(suppressions.reason, q.reason));
  if (q.wa_id) {
    const c = await findCustomer(ctx, workspaceId, normRecipient(q.wa_id));
    if (!c) return { entries: [], next_before: null };
    conds.push(eq(suppressions.customerId, c.id));
  }
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(suppressions.createdAt, new Date(q.before)));
  const limit = Math.min(q.limit ?? 100, 1000);
  const rows = await ctx.db.select().from(suppressions).where(and(...conds)).orderBy(desc(suppressions.createdAt)).limit(limit);
  const ids = rows.length ? await ctx.db.select().from(customerIdentities).where(inArray(customerIdentities.customerId, rows.map((r) => r.customerId))) : [];
  return { entries: rows.map((r) => publicSuppression(r, ids.filter((i) => i.customerId === r.customerId))), next_before: rows.length === limit ? rows.at(-1)!.createdAt.toISOString() : null };
}

export async function suppressionCounts(ctx: Ctx, workspaceId: string) {
  const rows = await ctx.db
    .select({ reason: suppressions.reason, n: count() })
    .from(suppressions)
    .where(and(eq(suppressions.workspaceId, workspaceId), isNull(suppressions.liftedAt)))
    .groupBy(suppressions.reason);
  return Object.fromEntries(rows.map((r) => [r.reason, r.n])) as Partial<Record<SuppressionReason, number>>;
}

/** Customer-originated opt-outs in a window; feeds the workspace health check. */
export async function optOutsSince(ctx: Ctx, workspaceId: string, since: Date) {
  const [r] = await ctx.db
    .select({ n: count() })
    .from(suppressions)
    .where(and(eq(suppressions.workspaceId, workspaceId), inArray(suppressions.reason, CUSTOMER_REASONS), gt(suppressions.createdAt, since)));
  return r?.n ?? 0;
}

type Inbound = { workspaceId: string; metaWabaId: string; metaPhoneNumberId: string; customerId: string; address: string; wamid: string };

/**
 * Inbound text from a customer: STOP-style replies add them (marketing scope); START-style replies
 * lift a STOP they sent themselves. Returns what happened, for the caller to re-check health.
 */
export async function handleInboundKeyword(ctx: Ctx, a: Inbound & { text: string }) {
  if (isStopReply(a.text)) {
    const r = await addSuppressions(ctx, a.workspaceId, "customer", { wa_ids: [a.address], scope: "marketing", reason: "opted_out", source: `replied "${a.text.trim().slice(0, 40)}"` });
    if (r.added || r.widened)
      await emitEvent(ctx, {
        workspaceId: a.workspaceId,
        type: "contact.opted_out",
        metaWabaId: a.metaWabaId,
        metaPhoneNumberId: a.metaPhoneNumberId,
        customerId: a.customerId,
        data: { wa_id: a.address, customer_id: a.customerId, scope: "marketing", source: "reply", wamid: a.wamid },
        dedupeKey: `optout:${a.wamid}`,
      });
    return "stop" as const;
  }
  if (isStartReply(a.text)) {
    const s = await activeSuppression(ctx, a.workspaceId, a.customerId);
    if (s && s.reason === "opted_out" && s.createdBy === "customer") {
      await liftSuppression(ctx, a.workspaceId, "customer", a.customerId, `replied "${a.text.trim().slice(0, 40)}"`);
      await emitEvent(ctx, {
        workspaceId: a.workspaceId,
        type: "contact.opted_in",
        metaWabaId: a.metaWabaId,
        metaPhoneNumberId: a.metaPhoneNumberId,
        customerId: a.customerId,
        data: { wa_id: a.address, customer_id: a.customerId, source: "reply", wamid: a.wamid },
        dedupeKey: `optin:${a.wamid}`,
      });
      return "start" as const;
    }
  }
  return null;
}

/** Meta error 131050: the person turned off marketing from this business inside WhatsApp. */
export async function handleMarketingStopped(ctx: Ctx, a: Inbound) {
  const r = await addSuppressions(ctx, a.workspaceId, "customer", { wa_ids: [a.address], scope: "marketing", reason: "opted_out", source: "turned off marketing in WhatsApp (Meta error 131050)" });
  if (r.added || r.widened)
    await emitEvent(ctx, {
      workspaceId: a.workspaceId,
      type: "contact.opted_out",
      metaWabaId: a.metaWabaId,
      metaPhoneNumberId: a.metaPhoneNumberId,
      customerId: a.customerId,
      data: { wa_id: a.address, customer_id: a.customerId, scope: "marketing", source: "whatsapp_setting", wamid: a.wamid },
      dedupeKey: `optout:${a.wamid}`,
    });
}

/**
 * Record marketing opt-ins collected elsewhere (checkout box, form, SMS). People on the
 * do-not-contact list are skipped: a later opt-in elsewhere doesn't silently undo a STOP.
 */
export async function importOptIns(ctx: Ctx, actor: Actor, rows: Array<{ wa_id: string; source: string; opted_in_at?: string }>) {
  if (rows.length > MAX_BATCH) throw new AppError("too_many", `At most ${MAX_BATCH} contacts per call.`, "Split the list into batches.");
  const now = ctx.now();
  const by = actorLabel(actor);
  const out = { recorded: 0, skipped_do_not_contact: [] as string[], invalid: [] as Array<{ wa_id: string; why: string }> };
  const ok: Array<{ address: string; source: string; at: Date }> = [];
  for (const r of rows) {
    const address = normRecipient(r.wa_id);
    if (!isValidAddress(address)) {
      out.invalid.push({ wa_id: r.wa_id, why: "not an international phone number or WhatsApp user id" });
      continue;
    }
    if (!r.source || r.source.trim().length < 3) {
      out.invalid.push({ wa_id: r.wa_id, why: "source is required (where consent was collected)" });
      continue;
    }
    const at = r.opted_in_at ? new Date(r.opted_in_at) : now;
    if (Number.isNaN(at.getTime()) || at > now) {
      out.invalid.push({ wa_id: r.wa_id, why: "opted_in_at must be a past ISO date" });
      continue;
    }
    ok.push({ address, source: r.source.trim(), at });
  }
  const byAddress = await resolveMany(ctx, actor.workspaceId, ok.map((o) => o.address));
  const ids = [...new Set(byAddress.values())];
  const listed = new Set(
    ids.length
      ? (await ctx.db.select({ c: suppressions.customerId }).from(suppressions).where(and(eq(suppressions.workspaceId, actor.workspaceId), isNull(suppressions.liftedAt), inArray(suppressions.customerId, ids)))).map((r) => r.c)
      : [],
  );
  for (const o of ok) {
    const customerId = byAddress.get(o.address)!;
    if (listed.has(customerId)) {
      out.skipped_do_not_contact.push(o.address);
      continue;
    }
    await grantConsent(ctx, actor.workspaceId, customerId, { source: o.source, at: o.at, by });
    out.recorded++;
  }
  if (out.recorded) await audit(ctx, actor.workspaceId, by, "contacts.opt_ins_imported", undefined, { count: out.recorded });
  return {
    ...out,
    ...(out.skipped_do_not_contact.length
      ? { note: "Skipped people are on the do-not-contact list. Don't add them back unless they asked to hear from you again (then use suppression_remove)." }
      : {}),
  };
}

/**
 * "Forget me": removes what we store about a person (message content, events, logged request and raw
 * webhook bodies, profile and consent) and keeps them on the do-not-contact list (scope all) so they're
 * never messaged again. The customer row and its ids stay only for that.
 */
export async function eraseContact(ctx: Ctx, actor: Actor, addressRaw: string) {
  const address = normRecipient(addressRaw);
  const workspaceId = actor.workspaceId;
  const found = address.startsWith("cus_") ? await ctx.db.query.customers.findFirst({ where: and(eq(customers.workspaceId, workspaceId), eq(customers.id, address)) }) : await findCustomer(ctx, workspaceId, address);
  const by = actorLabel(actor);
  if (!found) {
    await addSuppressions(ctx, workspaceId, by, { wa_ids: [address], scope: "all", reason: "erased", source: "erasure request" });
    await audit(ctx, workspaceId, by, "contact.erased", undefined, { known: false });
    return { wa_id: address, messages_redacted: 0, events_redacted: 0, raw_webhooks_redacted: 0, do_not_contact: "added (all messages the business starts)", note: "We had nothing stored for this person." };
  }
  const ids = (await identitiesOf(ctx, found.id)).map((i) => i.value);
  const plus = ids.filter((x) => /^\d+$/.test(x)).map((x) => "+" + x);
  const now = ctx.now();
  const redacted = { redacted: true, at: now.toISOString() };
  const msgs = await ctx.db
    .update(messages)
    .set({ payload: null, error: null, contentPurgedAt: now, updatedAt: now })
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.customerId, found.id)))
    .returning({ id: messages.id });
  const evs = await ctx.db
    .update(events)
    .set({ data: redacted })
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        or(eq(events.customerId, found.id), inArray(sql`${events.data} ->> 'from'`, ids), inArray(sql`${events.data} ->> 'wa_id'`, ids), inArray(sql`${events.data} ->> 'recipient'`, ids)),
      ),
    )
    .returning({ id: events.id });
  await ctx.db
    .update(apiRequests)
    .set({ request: null, response: null })
    .where(and(eq(apiRequests.workspaceId, workspaceId), or(inArray(sql`${apiRequests.request} ->> 'to'`, [...ids, ...plus]), inArray(sql`${apiRequests.request} ->> 'wa_id'`, ids))));
  // Raw webhooks from Meta for this workspace that mention any of the person's ids.
  const raw = await ctx.db
    .update(metaWebhooks)
    .set({ body: redacted })
    .where(and(eq(metaWebhooks.workspaceId, workspaceId), or(...ids.map((x) => sql`${metaWebhooks.body}::text LIKE ${"%\"" + x.replace(/[%_\\]/g, (c) => "\\" + c) + "\"%"}`))))
    .returning({ id: metaWebhooks.id });
  await ctx.db.delete(consents).where(eq(consents.customerId, found.id));
  await ctx.db.update(customers).set({ profileName: null, username: null, updatedAt: now }).where(eq(customers.id, found.id));
  // Keep them listed under their phone number when we know it.
  const primary = ids.find((x) => /^\d+$/.test(x)) ?? ids[0] ?? address;
  const existing = await activeSuppression(ctx, workspaceId, found.id);
  if (existing) await ctx.db.update(suppressions).set({ scope: "all", reason: "erased", source: "erasure request", updatedAt: now }).where(eq(suppressions.id, existing.id));
  else await addSuppressions(ctx, workspaceId, by, { wa_ids: [primary], scope: "all", reason: "erased", source: "erasure request" });
  await audit(ctx, workspaceId, by, "contact.erased", found.id, { messages: msgs.length, events: evs.length });
  return {
    wa_id: primary,
    customer_id: found.id,
    messages_redacted: msgs.length,
    events_redacted: evs.length,
    raw_webhooks_redacted: raw.length,
    do_not_contact: "added (all messages the business starts)",
    note: "Copies already delivered to your webhooks, and chats in the WhatsApp app or on Meta's side, are not affected. Delete those yourself if needed.",
  };
}
