import { and, eq, desc, lt, inArray, isNull } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { apiOrigin } from "../config.js";
import { newId } from "../lib/ids.js";
import { checkSend } from "./safety.js";
import { AppError } from "../lib/errors.js";
import { assertPublicUrl, fetchPublic } from "./outbound.js";
import { MetaApiError, metaHint } from "../meta/graph.js";
import { defaultPhone, phoneFor } from "./waba.js";
import { findTemplate } from "./templates.js";
import { audit, actorLabel } from "./access.js";
import { chatFor, customerIdsFor, findCustomer, identitiesOf, isBsuid, isValidAddress, normAddress, publicCustomer, resolveCustomer, sendAddress, addressKind } from "./customers.js";
import { CLOUD_MARKETING_DISABLED, noteCloudMarketingDisabled, useMarketingApi } from "./marketing.js";
import { activeSuppression, addSuppressions, checkSuppression, liftSuppression, publicSuppression } from "./compliance.js";

const { messages, chats, consents, workspaces, phoneNumbers } = schema;
export const SERVICE_WINDOW_MS = 24 * 3600_000;

/** Phone numbers become digits; business-scoped user ids (BSUIDs) are kept exactly. */
export const normalizeWaId = normAddress;

export type OutboundMessage =
  | { type: "text"; text: string; preview_url?: boolean }
  | {
      type: "template";
      template_name: string;
      language: string;
      /** Body variables: an array for positional ({{1}}, {{2}}) or an object for named ({{first_name}}). */
      body_params?: string[] | Record<string, string>;
      header_param?: string | { type: "image" | "video" | "document"; link?: string; id?: string; filename?: string };
      /** Dynamic suffixes for URL buttons, by button index. */
      button_url_params?: Record<string, string>;
      /** Raw Meta components; overrides the convenience fields above. */
      components?: unknown[];
    }
  | { type: "image" | "video" | "audio" | "document" | "sticker"; media_id?: string; link?: string; caption?: string; filename?: string }
  | { type: "interactive"; interactive: Record<string, unknown> }
  | { type: "location"; latitude: number; longitude: number; name?: string; address?: string }
  | { type: "reaction"; message_id: string; emoji: string }
  | { type: "contacts"; contacts: unknown[] };

export interface SendInput {
  phone_number_id?: string;
  to: string;
  message: OutboundMessage;
  /** Reply in-thread to a specific message. */
  reply_to?: string;
  /** Same key → same result, no duplicate send. Strongly recommended for agents that may retry. */
  idempotency_key?: string;
  /** Send even though the contact is on the do-not-contact list. Logged; the human must have asked for it. */
  override_suppression_reason?: string;
  /** Set by the broadcast engine. */
  broadcast_id?: string;
  /** Marketing Messages API only: share message activity (reads, clicks) with Meta for optimisation. Default: the WABA's setting. */
  message_activity_sharing?: boolean;
}

function templateComponents(m: Extract<OutboundMessage, { type: "template" }>): unknown[] | undefined {
  if (m.components) return m.components;
  const comps: Record<string, unknown>[] = [];
  if (m.header_param) {
    comps.push({
      type: "header",
      parameters: [
        typeof m.header_param === "string"
          ? { type: "text", text: m.header_param }
          : { type: m.header_param.type, [m.header_param.type]: { link: m.header_param.link, id: m.header_param.id, filename: m.header_param.filename } },
      ],
    });
  }
  if (m.body_params) {
    const params = Array.isArray(m.body_params)
      ? m.body_params.map((text) => ({ type: "text", text }))
      : Object.entries(m.body_params).map(([parameter_name, text]) => ({ type: "text", parameter_name, text }));
    comps.push({ type: "body", parameters: params });
  }
  for (const [index, text] of Object.entries(m.button_url_params ?? {})) {
    comps.push({ type: "button", sub_type: "url", index, parameters: [{ type: "text", text }] });
  }
  return comps.length ? comps : undefined;
}

/** Accepts Meta's own shape for text ({ text: { body, preview_url } }) as well as ours, since callers often know Meta's. */
function normalizeText(m: OutboundMessage): OutboundMessage {
  if (m.type !== "text") return m;
  const raw = m.text as unknown;
  const meta = raw && typeof raw === "object" ? (raw as { body?: unknown; preview_url?: boolean }) : null;
  const text = meta ? meta.body : raw;
  if (typeof text !== "string" || !text.trim()) throw new AppError("invalid_message", "message.text must be a non-empty string.", "Send { type: 'text', text: 'Your message' }.");
  return { ...m, text, preview_url: m.preview_url ?? meta?.preview_url };
}

function toMetaPayload(input: SendInput, to: string): Record<string, unknown> {
  const m = input.message;
  // A BSUID goes in `recipient`; a phone number in `to`.
  const base: Record<string, unknown> = { recipient_type: "individual", ...(isBsuid(to) ? { recipient: to } : { to }), type: m.type };
  if (input.reply_to) base.context = { message_id: input.reply_to };
  switch (m.type) {
    case "text":
      return { ...base, text: { body: m.text, preview_url: m.preview_url ?? false } };
    case "template":
      return { ...base, template: { name: m.template_name, language: { code: m.language }, components: templateComponents(m) } };
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      if (!m.media_id && !m.link) throw new AppError("invalid_message", "Media messages need media_id or link.", "Upload with media_upload first, or pass a public https link.");
      const media: Record<string, unknown> = m.media_id ? { id: m.media_id } : { link: m.link };
      if (m.caption && m.type !== "audio" && m.type !== "sticker") media.caption = m.caption;
      if (m.filename && m.type === "document") media.filename = m.filename;
      return { ...base, [m.type]: media };
    }
    case "interactive":
      return { ...base, interactive: m.interactive };
    case "location":
      return { ...base, location: { latitude: m.latitude, longitude: m.longitude, name: m.name, address: m.address } };
    case "reaction":
      return { ...base, reaction: { message_id: m.message_id, emoji: m.emoji } };
    case "contacts":
      return { ...base, contacts: m.contacts };
  }
}

/** The customer's active marketing consent, if any. */
export async function activeConsent(ctx: Ctx, customerId: string) {
  return ctx.db.query.consents.findFirst({ where: and(eq(consents.customerId, customerId), eq(consents.kind, "marketing"), isNull(consents.withdrawnAt)) });
}

type MessageRow = typeof messages.$inferSelect;

/** API shape. phone_number_id is Meta's id (what agents use); wa_id is the address used (phone or user id). */
async function publicMessages(ctx: Ctx, rows: MessageRow[]) {
  const pnIds = [...new Set(rows.map((r) => r.phoneNumberId))];
  const pns = pnIds.length ? await ctx.db.select({ id: phoneNumbers.id, meta: phoneNumbers.metaPhoneNumberId }).from(phoneNumbers).where(inArray(phoneNumbers.id, pnIds)) : [];
  const meta = new Map(pns.map((p) => [p.id, p.meta]));
  // wa_id is the person's current id (phone once known), so a thread reads as one person even if it
  // began under their user id. `address` is what this particular message was sent to or from.
  const cIds = [...new Set(rows.map((r) => r.customerId).filter((c): c is string => !!c))];
  const ids = cIds.length ? await ctx.db.select().from(schema.customerIdentities).where(inArray(schema.customerIdentities.customerId, cIds)) : [];
  const current = (cid: string | null) => ids.find((i) => i.customerId === cid && i.kind === "phone")?.value ?? ids.find((i) => i.customerId === cid && i.kind === "bsuid")?.value;
  return rows.map((m) => ({
    id: m.id,
    wamid: m.wamid,
    direction: m.direction,
    phone_number_id: meta.get(m.phoneNumberId) ?? null,
    customer_id: m.customerId,
    wa_id: current(m.customerId) ?? m.address,
    address: m.address,
    type: m.type,
    ...(m.api === "marketing_messages" ? { sent_via: "marketing_messages_api" } : {}),
    ...(m.broadcastId ? { broadcast_id: m.broadcastId } : {}),
    status: m.status,
    content: m.payload,
    ...(m.contentPurgedAt ? { content_removed_at: m.contentPurgedAt.toISOString() } : {}),
    error: m.error,
    ...(m.status === "failed" ? { error_hint: metaHint((m.error as { errors?: { code?: number }[] } | null)?.errors?.[0]?.code) ?? null } : {}),
    pricing: m.pricing,
    sent_at: m.sentAt?.toISOString() ?? null,
    delivered_at: m.deliveredAt?.toISOString() ?? null,
    read_at: m.readAt?.toISOString() ?? null,
    failed_at: m.failedAt?.toISOString() ?? null,
    created_at: m.createdAt.toISOString(),
    updated_at: m.updatedAt.toISOString(),
  }));
}
const publicMessage = async (ctx: Ctx, m: MessageRow) => (await publicMessages(ctx, [m]))[0]!;

/**
 * Send a message, enforcing WhatsApp policy server-side so an agent can't get a customer's
 * number banned:
 *  - free-form messages only inside the 24h customer-service window, otherwise an approved template;
 *  - marketing templates only to contacts with a recorded opt-in (unless the account policy turns this off);
 *  - marketing pauses while the number is flagged for quality;
 *  - idempotency keys make retries safe.
 */
export async function sendMessage(ctx: Ctx, actor: Actor, input: SendInput) {
  input = { ...input, message: normalizeText(input.message) };
  const { phone, waba, token } = await defaultPhone(ctx, actor.workspaceId, input.phone_number_id);
  let to = normalizeWaId(input.to);
  if (!isValidAddress(to))
    throw new AppError("invalid_recipient", `'${input.to}' is not a valid phone number or WhatsApp user id.`, "Use the full international number (e.g. +14155550123) or the user_id from their message (e.g. US.13491208655302741918), exactly as received.");

  if (input.idempotency_key) {
    const prior = await ctx.db.query.messages.findFirst({ where: and(eq(messages.workspaceId, actor.workspaceId), eq(messages.idempotencyKey, input.idempotency_key)) });
    if (prior) return { ...(await publicMessage(ctx, prior)), idempotent_replay: true };
  }

  const m = input.message;
  const kind = addressKind(to);
  const customer = await resolveCustomer(ctx, actor.workspaceId, kind === "phone" ? { phone: to } : kind === "bsuid" ? { bsuid: to } : { parentBsuid: to });
  // Sending to someone's user id when we know their phone: use the phone (Meta's advice, and authentication templates need it).
  to = await sendAddress(ctx, customer.id, to);
  const chat = await chatFor(ctx, actor.workspaceId, phone.id, customer.id);
  let warning: string | null = null;

  let marketing = false;
  let businessInitiated = false;
  const windowOpen = ctx.now().getTime() - (chat.lastInboundAt?.getTime() ?? 0) <= SERVICE_WINDOW_MS;
  if (m.type === "template") {
    const t = await findTemplate(ctx, actor.workspaceId, waba.id, waba.metaWabaId, token, m.template_name, m.language);
    if (!t) throw new AppError("template_not_found", `No template '${m.template_name}' in ${m.language}.`, "Call template_list to see available templates and languages.");
    if (t.metaStatus !== "APPROVED") throw new AppError("template_not_approved", `Template '${m.template_name}' is ${t.metaStatus}.`, "Only APPROVED templates can be sent. Check template_get for the reason.");
    marketing = t.category === "MARKETING";
    if (t.category === "AUTHENTICATION" && isBsuid(to))
      throw new AppError("phone_required", "Authentication templates can only go to a phone number, and this person is only known by their WhatsApp user id.", "Ask them for their number, or send a template with a request-contact-info button so they can share it.", 400);
    businessInitiated = !windowOpen;
    // Account-level restrictions and limits first: they explain more than a per-contact rule would.
    await checkSend(ctx, actor.workspaceId, { phone, customerId: customer.id, marketing, businessInitiated });
    warning = await checkSuppression(ctx, actor, customer.id, { marketing, businessInitiated, overrideReason: input.override_suppression_reason });
    if (t.category === "MARKETING") {
      if (phone.marketingPausedReason) throw new AppError("marketing_paused", `Marketing is paused on this number: ${phone.marketingPausedReason}`, "Wait for quality to recover (phone_get) before sending marketing.");
      const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, actor.workspaceId) });
      const requireOptIn = (acct?.policy?.require_opt_in_for_marketing ?? true) !== false;
      if (requireOptIn && !(await activeConsent(ctx, customer.id))) {
        throw new AppError(
          "opt_in_required",
          "Marketing templates need a recorded opt-in for this contact.",
          "If the person agreed to receive WhatsApp marketing from this business, record it with contact_record_opt_in (with the source), then send again.",
          403,
        );
      }
    }
  } else if (m.type !== "reaction") {
    const last = chat.lastInboundAt?.getTime() ?? 0;
    if (ctx.now().getTime() - last > SERVICE_WINDOW_MS) {
      throw new AppError(
        "window_closed",
        last ? "More than 24h since this customer last messaged; free-form messages are blocked." : "This customer has never messaged this number; free-form messages are blocked.",
        "Send an approved template instead (message_send with message.type=template). Free-form is allowed for 24h after they reply.",
        409,
        { last_inbound_at: chat.lastInboundAt?.toISOString() ?? null },
      );
    }
  }

  if (m.type !== "template") await checkSend(ctx, actor.workspaceId, { phone, customerId: customer.id, marketing, businessInitiated });

  const payload = toMetaPayload(input, to);
  // Marketing templates go through the Marketing Messages API once the WABA is onboarded.
  // Name the Messaging account to bill. A number can belong to several (e.g. the business's own app and ours);
  // left out, Meta may pick one our token can't use: "(#10) Viewer cannot access the provided Paid Message Account".
  const account = { messaging_account_id: waba.metaWabaId };
  const mmBody = () => ({ ...payload, ...account, product_policy: "CLOUD_API_FALLBACK", ...(input.message_activity_sharing !== undefined ? { message_activity_sharing: input.message_activity_sharing } : {}) });
  let api: "cloud" | "marketing_messages" = marketing && useMarketingApi(waba) ? "marketing_messages" : "cloud";
  const [row] = await ctx.db
    .insert(messages)
    .values({
      id: newId("msg"),
      workspaceId: actor.workspaceId,
      phoneNumberId: phone.id,
      chatId: chat.id,
      customerId: customer.id,
      address: to,
      direction: "out",
      type: m.type,
      payload,
      status: "queued",
      idempotencyKey: input.idempotency_key,
      businessInitiated,
      api,
      broadcastId: input.broadcast_id ?? null,
      sentBy: actorLabel(actor),
      createdAt: ctx.now(),
    })
    .returning();
  try {
    let res;
    if (api === "marketing_messages") res = await ctx.graph.sendMarketingMessage(phone.metaPhoneNumberId, token, mmBody());
    else {
      try {
        res = await ctx.graph.sendMessage(phone.metaPhoneNumberId, token, { ...payload, ...account });
      } catch (e) {
        // Meta turned off marketing on Cloud API for this WABA: send it through the Marketing Messages API instead.
        if (!(marketing && e instanceof MetaApiError && e.meta.code === CLOUD_MARKETING_DISABLED)) throw e;
        await noteCloudMarketingDisabled(ctx, waba);
        api = "marketing_messages";
        await ctx.db.update(messages).set({ api }).where(eq(messages.id, row!.id));
        res = await ctx.graph.sendMarketingMessage(phone.metaPhoneNumberId, token, mmBody());
      }
    }
    const wamid = res.messages[0]?.id ?? null;
    const who = res.contacts?.[0];
    if (who?.user_id) await resolveCustomer(ctx, actor.workspaceId, { phone: who.wa_id ?? (isBsuid(to) ? null : to), bsuid: who.user_id, metaBusinessId: waba.metaBusinessId });
    const [upd] = await ctx.db.update(messages).set({ wamid, status: "accepted", updatedAt: ctx.now() }).where(eq(messages.id, row!.id)).returning();
    await ctx.db.update(chats).set({ lastMessageAt: ctx.now(), updatedAt: ctx.now() }).where(eq(chats.id, chat.id));
    await audit(ctx, actor.workspaceId, actorLabel(actor), "message.sent", wamid ?? row!.id, { to, type: m.type, ...(api === "marketing_messages" ? { api } : {}) });
    return { ...(await publicMessage(ctx, upd!)), ...(warning ? { warning } : {}), next: "Delivery updates arrive as message.sent / delivered / read / failed events." };
  } catch (e) {
    const error = e instanceof MetaApiError ? e.toJSON() : { message: (e as Error).message };
    await ctx.db.update(messages).set({ status: "failed", error, failedAt: ctx.now(), updatedAt: ctx.now() }).where(eq(messages.id, row!.id));
    throw e;
  }
}

/** Meta answers 400 (code 100) when an id doesn't exist or isn't visible to this number: the caller's input, not an outage. */
const missingAtMeta = (e: unknown) => e instanceof MetaApiError && e.httpStatus === 400 && e.meta.code === 100 && (e.meta.error_subcode === 33 || /does not exist/i.test(e.message));

export async function markRead(ctx: Ctx, actor: Actor, phoneNumberId: string, wamid: string, showTyping = false) {
  const { token, waba } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  await ctx.graph.markRead(phoneNumberId, token, wamid, showTyping, waba.metaWabaId).catch((e) => {
    if (missingAtMeta(e)) throw new AppError("not_found", `Meta has no message ${wamid} on this number.`, "Use the wamid of an inbound message received on this phone_number_id. Messages Meta delivered as 'errors' (unavailable) can't be marked read.", 404);
    throw e;
  });
  return { ok: true };
}

/** q.phoneNumberId is Meta's phone number id; q.waId a phone, user id or customer id. */
export async function listMessages(ctx: Ctx, workspaceId: string, q: { phoneNumberId?: string; waId?: string; before?: string; limit?: number }) {
  const conds = [eq(messages.workspaceId, workspaceId)];
  if (q.phoneNumberId) conds.push(eq(messages.phoneNumberId, (await phoneFor(ctx, workspaceId, q.phoneNumberId)).phone.id));
  if (q.waId) {
    const ids = await customerIdsFor(ctx, workspaceId, q.waId);
    if (!ids.length) return [];
    conds.push(inArray(messages.customerId, ids));
  }
  if (q.before) conds.push(lt(messages.createdAt, new Date(q.before)));
  const rows = await ctx.db.select().from(messages).where(and(...conds)).orderBy(desc(messages.createdAt)).limit(Math.min(q.limit ?? 30, 100));
  return publicMessages(ctx, rows);
}

export async function getMessage(ctx: Ctx, workspaceId: string, idOrWamid: string) {
  const m =
    (await ctx.db.query.messages.findFirst({ where: and(eq(messages.workspaceId, workspaceId), eq(messages.id, idOrWamid)) })) ??
    (await ctx.db.query.messages.findFirst({ where: and(eq(messages.workspaceId, workspaceId), eq(messages.wamid, idOrWamid)) }));
  if (!m) throw new AppError("not_found", `Message ${idOrWamid} not found`, "Use message_list to find messages.", 404);
  return publicMessage(ctx, m);
}

/** What we know about a person and what can be sent to them from this number. */
export async function contactInfo(ctx: Ctx, workspaceId: string, phoneNumberId: string | undefined, address: string) {
  const { phone } = await defaultPhone(ctx, workspaceId, phoneNumberId);
  const key = normalizeWaId(address);
  const c = key.startsWith("cus_") ? await ctx.db.query.customers.findFirst({ where: eq(schema.customers.id, key) }) : await findCustomer(ctx, workspaceId, key);
  const ids = c ? await identitiesOf(ctx, c.id) : [{ kind: addressKind(key), value: key }];
  const chat = c ? await ctx.db.query.chats.findFirst({ where: and(eq(chats.phoneNumberId, phone.id), eq(chats.customerId, c.id)) }) : undefined;
  const consent = c ? await activeConsent(ctx, c.id) : undefined;
  const last = chat?.lastInboundAt?.getTime();
  const open = !!last && ctx.now().getTime() - last < SERVICE_WINDOW_MS;
  const dnc = c ? await activeSuppression(ctx, workspaceId, c.id) : undefined;
  const who = c ? publicCustomer(c, ids) : { customer_id: null, wa_id: key, phone: isBsuid(key) ? null : key, user_id: isBsuid(key) ? key : null, parent_user_id: null, username: null, profile_name: null };
  return {
    phone_number_id: phone.metaPhoneNumberId,
    ...who,
    phone_known: !!who.phone,
    last_inbound_at: chat?.lastInboundAt?.toISOString() ?? null,
    service_window_open: open,
    service_window_expires_at: open ? new Date(last! + SERVICE_WINDOW_MS).toISOString() : null,
    marketing_opt_in: consent ? { at: consent.grantedAt.toISOString(), source: consent.source } : null,
    do_not_contact: dnc ? publicSuppression(dnc) : null,
    can_send: dnc
      ? dnc.scope === "all"
        ? open
          ? "replies only (no marketing): they're on the do-not-contact list"
          : "nothing: they're on the do-not-contact list"
        : open
          ? "any message except marketing templates (do-not-contact list)"
          : "approved utility/authentication templates only (do-not-contact list for marketing)"
      : open
        ? "any message type"
        : "approved templates only",
  };
}

/** Record marketing consent (or its withdrawal). Consent is per workspace, kept as history. */
export async function recordOptIn(ctx: Ctx, actor: Actor, input: { phone_number_id?: string; wa_id: string; source: string; opted_in?: boolean; at?: Date }) {
  const { phone } = await defaultPhone(ctx, actor.workspaceId, input.phone_number_id);
  const key = normalizeWaId(input.wa_id);
  if (!isValidAddress(key)) throw new AppError("invalid_recipient", `'${input.wa_id}' is not a valid phone number or WhatsApp user id.`);
  const kind = addressKind(key);
  const customer = await resolveCustomer(ctx, actor.workspaceId, kind === "phone" ? { phone: key } : kind === "bsuid" ? { bsuid: key } : { parentBsuid: key });
  const by = actorLabel(actor);
  let note: string | undefined;
  if (input.opted_in === false) {
    await ctx.db.update(consents).set({ withdrawnAt: ctx.now(), withdrawnReason: input.source }).where(and(eq(consents.customerId, customer.id), isNull(consents.withdrawnAt)));
    await addSuppressions(ctx, actor.workspaceId, by, { wa_ids: [key], scope: "marketing", reason: "opted_out", source: input.source });
  } else {
    await grantConsent(ctx, actor.workspaceId, customer.id, { source: input.source, at: input.at ?? ctx.now(), by });
    const dnc = await activeSuppression(ctx, actor.workspaceId, customer.id);
    if (dnc?.reason === "opted_out" && dnc.scope === "marketing") {
      await liftSuppression(ctx, actor.workspaceId, by, key, `new opt-in: ${input.source}`);
      note = "They had opted out before; this new opt-in takes them off the do-not-contact list.";
    } else if (dnc) {
      note = `Opt-in recorded, but they stay on the do-not-contact list (${dnc.reason}: ${dnc.source}). Remove them with suppression_remove only if they asked to hear from you again.`;
    }
  }
  await audit(ctx, actor.workspaceId, by, input.opted_in === false ? "contact.opted_out" : "contact.opted_in", customer.id, { source: input.source, address: key });
  return { ...(await contactInfo(ctx, actor.workspaceId, phone.metaPhoneNumberId, customer.id)), ...(note ? { note } : {}) };
}

/** A new consent replaces the active one (kept as history). */
export async function grantConsent(ctx: Ctx, workspaceId: string, customerId: string, c: { source: string; at: Date; by: string }) {
  await ctx.db.update(consents).set({ withdrawnAt: ctx.now(), withdrawnReason: "replaced by a newer consent" }).where(and(eq(consents.customerId, customerId), eq(consents.kind, "marketing"), isNull(consents.withdrawnAt)));
  await ctx.db.insert(consents).values({ id: newId("cns"), workspaceId, customerId, kind: "marketing", source: c.source, grantedAt: c.at, createdBy: c.by, createdAt: ctx.now() });
}

// ───────────────────────────── Media ─────────────────────────────

/** Download a customer's file, checking every redirect like the first URL. */
async function downloadPublic(ctx: Ctx, raw: string): Promise<Response> {
  const signal = AbortSignal.timeout(30_000);
  let url = raw;
  for (let hop = 0; hop <= 5; hop++) {
    await assertPublicUrl(ctx, url, "Media URLs", ["https:", "http:"]);
    const res = await fetchPublic(ctx, url, { signal, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return res;
    await res.body?.cancel();
    url = new URL(next, url).href;
  }
  throw new AppError("fetch_failed", `Could not download ${raw}: too many redirects`);
}

export async function uploadMediaFromUrl(ctx: Ctx, actor: Actor, input: { phone_number_id?: string; url: string; filename?: string }) {
  const { phone, token } = await defaultPhone(ctx, actor.workspaceId, input.phone_number_id);
  const res = await downloadPublic(ctx, input.url);
  if (!res.ok) throw new AppError("fetch_failed", `Could not download ${input.url}: HTTP ${res.status}`);
  const type = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
  const blob = await res.blob();
  if (blob.size > 100 * 1024 * 1024) throw new AppError("too_large", "Media must be under 100MB.");
  const filename = input.filename ?? (new URL(input.url).pathname.split("/").pop() || "file");
  const up = await ctx.graph.uploadMedia(phone.metaPhoneNumberId, token, blob, filename, type);
  return { media_id: up.id, mime_type: type, size_bytes: blob.size, note: "Media IDs expire after 30 days." };
}

export async function getMediaInfo(ctx: Ctx, actor: Actor, phoneNumberId: string | undefined, mediaId: string) {
  const { token } = await defaultPhone(ctx, actor.workspaceId, phoneNumberId);
  const m = await ctx.graph.getMedia(mediaId, token).catch((e) => {
    if (missingAtMeta(e)) throw new AppError("not_found", `Meta has no media ${mediaId} for this number.`, "Pass the phone_number_id of the number that received it. Media also expires, and can't be fetched once its number is disconnected.", 404);
    throw e;
  });
  return {
    media_id: m.id,
    mime_type: m.mime_type,
    sha256: m.sha256,
    size_bytes: m.file_size,
    download_url: new URL(`/v1/media/${mediaId}`, apiOrigin(ctx.cfg)).toString(),
    note: "download_url needs the same bearer credential; it streams the file from Meta.",
  };
}
