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
import { audit, actorLabel } from "./accounts.js";
import { emitEvent } from "./events.js";
import { allIds, idsWhere, isBsuid, isValidRecipient, recipientKey } from "./identity.js";

const { suppressions, contacts, messages, events, apiRequests, metaWebhookLog, wabas } = schema;

export type Suppression = typeof suppressions.$inferSelect;
export type SuppressionScope = Suppression["scope"];
export type SuppressionReason = Suppression["reason"];
export const REASONS: SuppressionReason[] = ["opted_out", "blocked", "complaint", "imported", "erased", "manual"];
/** Reasons that come from the customer themselves; they count toward the opt-out rate. */
export const CUSTOMER_REASONS: SuppressionReason[] = ["opted_out", "blocked", "complaint"];
export const MAX_BATCH = 1000;

/** Phone numbers become digits only; business-scoped user ids (BSUIDs) are kept exactly. */
export const normRecipient = recipientKey;

// Replies that mean "stop", in the languages our customers most often see. Whole message only,
// so "please don't stop the order" never opts anyone out. Deliberately not "cancel" or "end":
// customers send those about orders and appointments.
const STOP_RE =
  /^\s*(stop|stop all|stop promotions|unsubscribe|unsub|opt[\s-]?out|remove me|baja|darme de baja|parar|descadastrar|arrêter|arret|stopp|abmelden|berhenti|band karo|बंद करो|रोकें|توقف|إلغاء)\s*[.!]*\s*$/i;
const START_RE = /^\s*(start|unstop|subscribe|opt[\s-]?in|resume|alta|volver)\s*[.!]*\s*$/i;

export const isStopReply = (text: string) => STOP_RE.test(text);
export const isStartReply = (text: string) => START_RE.test(text);

/** The person's active entry, matching their phone number or their WhatsApp user id (and any id linked to either). */
export async function activeSuppression(ctx: Ctx, accountId: string, waId: string) {
  const ids = await allIds(ctx, accountId, recipientKey(waId));
  return ctx.db.query.suppressions.findFirst({ where: and(eq(suppressions.accountId, accountId), idsWhere(ids), isNull(suppressions.liftedAt)) });
}

/** Whether a suppression stops this send. Replies inside a window the customer opened are always allowed. */
export function suppressionBlocks(s: Suppression, send: { marketing: boolean; businessInitiated: boolean }) {
  return s.scope === "all" ? send.marketing || send.businessInitiated : send.marketing;
}

export const publicSuppression = (s: Suppression) => ({
  wa_id: s.waId,
  ...(s.userId && s.userId !== s.waId ? { user_id: s.userId } : {}),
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
  waId: string,
  send: { marketing: boolean; businessInitiated: boolean; overrideReason?: string },
): Promise<string | null> {
  const s = await activeSuppression(ctx, actor.accountId, waId);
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
  await audit(ctx, actor.accountId, actorLabel(actor), "suppression.overridden", waId, { reason: send.overrideReason, suppression_reason: s.reason, scope: s.scope });
  return `Sent despite the do-not-contact list (${s.reason}). This override is in the activity log. Repeated overrides lower the number's quality rating and can get it blocked.`;
}

/** Add people to the list. Re-adding widens scope (marketing → all) but never narrows it. */
export async function addSuppressions(
  ctx: Ctx,
  accountId: string,
  by: string,
  input: { wa_ids: string[]; scope: SuppressionScope; reason: SuppressionReason; source: string },
) {
  if (input.wa_ids.length > MAX_BATCH) throw new AppError("too_many", `At most ${MAX_BATCH} numbers per call.`, "Split the list into batches.");
  const ids = [...new Set(input.wa_ids.map(normRecipient))];
  const invalid = ids.filter((w) => !isValidRecipient(w));
  const valid = ids.filter((w) => w && !invalid.includes(w));
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  const existing = valid.length ? await ctx.db.select().from(suppressions).where(and(eq(suppressions.accountId, accountId), inArray(suppressions.waId, valid))) : [];
  const now = ctx.now();
  for (const waId of valid) {
    const e = existing.find((x) => x.waId === waId);
    if (!e) {
      const linked = (await allIds(ctx, accountId, waId)).find((x) => x !== waId && isBsuid(x)) ?? (isBsuid(waId) ? waId : null);
      await ctx.db
        .insert(suppressions)
        .values({ id: newId("sup"), accountId, waId, userId: linked, scope: input.scope, reason: input.reason, source: input.source, createdBy: by, createdAt: now, updatedAt: now })
        .onConflictDoNothing();
      added++;
    } else if (e.liftedAt) {
      await ctx.db
        .update(suppressions)
        .set({ scope: input.scope, reason: input.reason, source: input.source, createdBy: by, createdAt: now, updatedAt: now, liftedAt: null, liftedBy: null, liftedReason: null })
        .where(eq(suppressions.id, e.id));
      added++;
    } else if (e.scope === "marketing" && input.scope === "all") {
      await ctx.db.update(suppressions).set({ scope: "all", reason: input.reason, source: input.source, updatedAt: now }).where(eq(suppressions.id, e.id));
      updated++;
    } else unchanged++;
  }
  if (added || updated) await audit(ctx, accountId, by, "suppression.added", undefined, { count: added + updated, reason: input.reason, scope: input.scope, source: input.source });
  return { added, widened: updated, already_listed: unchanged, invalid };
}

export async function liftSuppression(ctx: Ctx, accountId: string, by: string, waIdRaw: string, reason: string) {
  const waId = normRecipient(waIdRaw);
  const s = await activeSuppression(ctx, accountId, waId);
  if (!s) throw new AppError("not_found", `${waIdRaw} isn't on the do-not-contact list.`, undefined, 404);
  await ctx.db.update(suppressions).set({ liftedAt: ctx.now(), liftedBy: by, liftedReason: reason, updatedAt: ctx.now() }).where(eq(suppressions.id, s.id));
  await audit(ctx, accountId, by, "suppression.removed", waId, { reason, was: s.reason });
  return {
    wa_id: waId,
    removed: true,
    ...(CUSTOMER_REASONS.includes(s.reason) || s.reason === "erased"
      ? { warning: `This person asked not to be contacted (${s.reason}: ${s.source}). Only remove them if they asked to hear from you again.` }
      : {}),
  };
}

export async function listSuppressions(
  ctx: Ctx,
  accountId: string,
  q: { reason?: SuppressionReason; wa_id?: string; include_lifted?: boolean; before?: string; limit?: number },
) {
  const conds = [eq(suppressions.accountId, accountId)];
  if (!q.include_lifted) conds.push(isNull(suppressions.liftedAt));
  if (q.reason) conds.push(eq(suppressions.reason, q.reason));
  if (q.wa_id) conds.push(idsWhere(await allIds(ctx, accountId, normRecipient(q.wa_id)))!);
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(suppressions.createdAt, new Date(q.before)));
  const limit = Math.min(q.limit ?? 100, 1000);
  const rows = await ctx.db.select().from(suppressions).where(and(...conds)).orderBy(desc(suppressions.createdAt)).limit(limit);
  return { entries: rows.map(publicSuppression), next_before: rows.length === limit ? rows.at(-1)!.createdAt.toISOString() : null };
}

export async function suppressionCounts(ctx: Ctx, accountId: string) {
  const rows = await ctx.db
    .select({ reason: suppressions.reason, n: count() })
    .from(suppressions)
    .where(and(eq(suppressions.accountId, accountId), isNull(suppressions.liftedAt)))
    .groupBy(suppressions.reason);
  return Object.fromEntries(rows.map((r) => [r.reason, r.n])) as Partial<Record<SuppressionReason, number>>;
}

/** Customer-originated opt-outs in a window; feeds the account health check. */
export async function optOutsSince(ctx: Ctx, accountId: string, since: Date) {
  const [r] = await ctx.db
    .select({ n: count() })
    .from(suppressions)
    .where(and(eq(suppressions.accountId, accountId), inArray(suppressions.reason, CUSTOMER_REASONS), gt(suppressions.createdAt, since)));
  return r?.n ?? 0;
}

/**
 * Inbound text from a customer: STOP-style replies add them (marketing scope); START-style replies
 * lift a STOP they sent themselves. Returns what happened, for the caller to re-check health.
 */
export async function handleInboundKeyword(ctx: Ctx, a: { accountId: string; wabaId: string; phoneNumberId: string; waId: string; text: string; wamid: string }) {
  if (isStopReply(a.text)) {
    const r = await addSuppressions(ctx, a.accountId, "customer", { wa_ids: [a.waId], scope: "marketing", reason: "opted_out", source: `replied "${a.text.trim().slice(0, 40)}"` });
    if (r.added || r.widened)
      await emitEvent(ctx, {
        accountId: a.accountId,
        type: "contact.opted_out",
        wabaId: a.wabaId,
        phoneNumberId: a.phoneNumberId,
        data: { wa_id: a.waId, scope: "marketing", source: "reply", wamid: a.wamid },
        dedupeKey: `optout:${a.wamid}`,
      });
    return "stop" as const;
  }
  if (isStartReply(a.text)) {
    const s = await activeSuppression(ctx, a.accountId, a.waId);
    if (s && s.reason === "opted_out" && s.createdBy === "customer") {
      await liftSuppression(ctx, a.accountId, "customer", a.waId, `replied "${a.text.trim().slice(0, 40)}"`);
      await emitEvent(ctx, {
        accountId: a.accountId,
        type: "contact.opted_in",
        wabaId: a.wabaId,
        phoneNumberId: a.phoneNumberId,
        data: { wa_id: a.waId, source: "reply", wamid: a.wamid },
        dedupeKey: `optin:${a.wamid}`,
      });
      return "start" as const;
    }
  }
  return null;
}

/** Meta error 131050: the person turned off marketing from this business inside WhatsApp. */
export async function handleMarketingStopped(ctx: Ctx, a: { accountId: string; wabaId: string; phoneNumberId: string; waId: string; wamid: string }) {
  const r = await addSuppressions(ctx, a.accountId, "customer", { wa_ids: [a.waId], scope: "marketing", reason: "opted_out", source: "turned off marketing in WhatsApp (Meta error 131050)" });
  if (r.added || r.widened)
    await emitEvent(ctx, {
      accountId: a.accountId,
      type: "contact.opted_out",
      wabaId: a.wabaId,
      phoneNumberId: a.phoneNumberId,
      data: { wa_id: a.waId, scope: "marketing", source: "whatsapp_setting", wamid: a.wamid },
      dedupeKey: `optout:${a.wamid}`,
    });
}

/**
 * Record marketing opt-ins collected elsewhere (checkout box, form, SMS). People on the
 * do-not-contact list are skipped: a later opt-in elsewhere doesn't silently undo a STOP.
 */
export async function importOptIns(
  ctx: Ctx,
  actor: Actor,
  phoneNumberId: string,
  rows: Array<{ wa_id: string; source: string; opted_in_at?: string }>,
) {
  if (rows.length > MAX_BATCH) throw new AppError("too_many", `At most ${MAX_BATCH} contacts per call.`, "Split the list into batches.");
  const now = ctx.now();
  const listed = new Set(
    (
      await ctx.db
        .select({ waId: suppressions.waId })
        .from(suppressions)
        .where(and(eq(suppressions.accountId, actor.accountId), isNull(suppressions.liftedAt), inArray(suppressions.waId, rows.map((r) => normRecipient(r.wa_id)).concat("_"))))
    ).map((r) => r.waId),
  );
  const out = { recorded: 0, skipped_do_not_contact: [] as string[], invalid: [] as Array<{ wa_id: string; why: string }> };
  for (const r of rows) {
    const waId = normRecipient(r.wa_id);
    if (!isValidRecipient(waId)) {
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
    if (listed.has(waId)) {
      out.skipped_do_not_contact.push(waId);
      continue;
    }
    await ctx.db
      .insert(contacts)
      .values({ id: newId("ct"), accountId: actor.accountId, phoneNumberId, waId, optInAt: at, optInSource: r.source.trim() })
      .onConflictDoUpdate({ target: [contacts.phoneNumberId, contacts.waId], set: { optInAt: at, optInSource: r.source.trim(), updatedAt: now } });
    out.recorded++;
  }
  if (out.recorded) await audit(ctx, actor.accountId, actorLabel(actor), "contacts.opt_ins_imported", phoneNumberId, { count: out.recorded });
  return {
    ...out,
    ...(out.skipped_do_not_contact.length
      ? { note: "Skipped people are on the do-not-contact list. Don't add them back unless they asked to hear from you again (then use suppression_remove)." }
      : {}),
  };
}

/**
 * "Forget me": removes what we store about a person (message content, events, logged request bodies,
 * contact rows) and keeps only their number on the do-not-contact list so they're never messaged again.
 */
export async function eraseContact(ctx: Ctx, actor: Actor, waIdRaw: string) {
  const waId = normRecipient(waIdRaw);
  const accountId = actor.accountId;
  // Everything keyed by any of the person's ids: phone number and WhatsApp user id.
  const ids = await allIds(ctx, accountId, waId);
  const plus = ids.filter((x) => /^\d+$/.test(x)).map((x) => "+" + x);
  const redacted = { redacted: true, at: ctx.now().toISOString() };
  const msgs = await ctx.db
    .update(messages)
    .set({ payload: redacted, error: null, updatedAt: ctx.now() })
    .where(and(eq(messages.accountId, accountId), or(inArray(messages.waId, ids), inArray(messages.userId, ids))))
    .returning({ id: messages.id });
  const evs = await ctx.db
    .update(events)
    .set({ data: redacted })
    .where(
      and(
        eq(events.accountId, accountId),
        or(
          inArray(sql`${events.data} ->> 'from'`, ids),
          inArray(sql`${events.data} ->> 'recipient'`, ids),
          inArray(sql`${events.data} ->> 'wa_id'`, ids),
          inArray(sql`${events.data} ->> 'user_id'`, ids),
          inArray(sql`${events.data} ->> 'recipient_user_id'`, ids),
        ),
      ),
    )
    .returning({ id: events.id });
  await ctx.db
    .update(apiRequests)
    .set({ request: null, response: null })
    .where(and(eq(apiRequests.accountId, accountId), or(inArray(sql`${apiRequests.request} ->> 'to'`, [...ids, ...plus]), inArray(sql`${apiRequests.request} ->> 'wa_id'`, ids))));
  // Raw webhooks from Meta for this workspace's WABAs that mention any of the person's ids.
  const wabaIds = (await ctx.db.select({ id: wabas.wabaId }).from(wabas).where(eq(wabas.accountId, accountId))).map((w) => w.id);
  const raw = wabaIds.length
    ? await ctx.db
        .update(metaWebhookLog)
        .set({ body: redacted })
        .where(
          and(
            inArray(sql`${metaWebhookLog.body} -> 'entry' -> 0 ->> 'id'`, wabaIds),
            or(...ids.map((x) => sql`${metaWebhookLog.body}::text LIKE ${"%\"" + x.replace(/[%_\\]/g, (c) => "\\" + c) + "\"%"}`)),
          ),
        )
        .returning({ id: metaWebhookLog.id })
    : [];
  const cts = await ctx.db.delete(contacts).where(and(eq(contacts.accountId, accountId), or(inArray(contacts.waId, ids), inArray(contacts.userId, ids)))).returning({ id: contacts.id });
  // Keep them listed under their phone number when we know it, with their user id alongside.
  const primary = ids.find((x) => /^\d+$/.test(x)) ?? waId;
  await addSuppressions(ctx, accountId, actorLabel(actor), { wa_ids: [primary], scope: "all", reason: "erased", source: "erasure request" });
  const bsuid = ids.find((x) => x !== primary && isBsuid(x));
  if (bsuid) await ctx.db.update(suppressions).set({ userId: bsuid }).where(and(eq(suppressions.accountId, accountId), eq(suppressions.waId, primary)));
  await audit(ctx, accountId, actorLabel(actor), "contact.erased", waId, { messages: msgs.length, events: evs.length });
  return {
    wa_id: waId,
    messages_redacted: msgs.length,
    events_redacted: evs.length,
    contact_records_deleted: cts.length,
    raw_webhooks_redacted: raw.length,
    do_not_contact: "added (all messages the business starts)",
    note: "Copies already delivered to your webhooks, and chats in the WhatsApp app or on Meta's side, are not affected. Delete those yourself if needed.",
  };
}
