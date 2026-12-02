import { and, eq, desc, lt, or } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { checkSend } from "./safety.js";
import { AppError } from "../lib/errors.js";
import { MetaApiError } from "../meta/graph.js";
import { defaultPhone, phoneFor } from "./waba.js";
import { findTemplate } from "./templates.js";
import { audit, actorLabel } from "./accounts.js";
import { isBsuid, isValidRecipient, linkIdentity, recipientKey } from "./identity.js";
import { CLOUD_MARKETING_DISABLED, noteCloudMarketingDisabled, useMarketingApi } from "./marketing.js";
import { activeSuppression, addSuppressions, checkSuppression, liftSuppression, publicSuppression } from "./compliance.js";

const { messages, contacts, accounts } = schema;
export const SERVICE_WINDOW_MS = 24 * 3600_000;

/** Phone numbers become digits; business-scoped user ids (BSUIDs) are kept exactly. */
export const normalizeWaId = recipientKey;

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

async function contactFor(ctx: Ctx, accountId: string, phoneNumberId: string, waId: string) {
  return ctx.db.query.contacts.findFirst({ where: and(eq(contacts.phoneNumberId, phoneNumberId), or(eq(contacts.waId, waId), eq(contacts.userId, waId))) });
}

export async function upsertContact(
  ctx: Ctx,
  accountId: string,
  phoneNumberId: string,
  waId: string,
  patch: Partial<Pick<typeof contacts.$inferInsert, "profileName" | "lastInboundAt" | "optInAt" | "optInSource" | "userId" | "username">>,
) {
  await ctx.db
    .insert(contacts)
    .values({ id: newId("ct"), accountId, phoneNumberId, waId, ...patch })
    .onConflictDoUpdate({ target: [contacts.phoneNumberId, contacts.waId], set: { ...patch, updatedAt: ctx.now() } });
}

const publicMessage = (m: typeof messages.$inferSelect) => ({
  id: m.id,
  wamid: m.wamid,
  direction: m.direction,
  phone_number_id: m.phoneNumberId,
  wa_id: m.waId,
  ...(m.userId && m.userId !== m.waId ? { user_id: m.userId } : {}),
  type: m.type,
  ...(m.api === "marketing_messages" ? { sent_via: "marketing_messages_api" } : {}),
  status: m.status,
  content: m.payload,
  error: m.error,
  pricing: m.pricing,
  created_at: m.createdAt.toISOString(),
  updated_at: m.updatedAt.toISOString(),
});

/**
 * Send a message, enforcing WhatsApp policy server-side so an agent can't get a customer's
 * number banned:
 *  - free-form messages only inside the 24h customer-service window, otherwise an approved template;
 *  - marketing templates only to contacts with a recorded opt-in (unless the account policy turns this off);
 *  - marketing pauses while the number is flagged for quality;
 *  - idempotency keys make retries safe.
 */
export async function sendMessage(ctx: Ctx, actor: Actor, input: SendInput) {
  const { phone, waba, token } = await defaultPhone(ctx, actor.accountId, input.phone_number_id);
  let to = normalizeWaId(input.to);
  if (!isValidRecipient(to))
    throw new AppError("invalid_recipient", `'${input.to}' is not a valid phone number or WhatsApp user id.`, "Use the full international number (e.g. +14155550123) or the user_id from their message (e.g. US.13491208655302741918), exactly as received.");

  if (input.idempotency_key) {
    const prior = await ctx.db.query.messages.findFirst({ where: and(eq(messages.accountId, actor.accountId), eq(messages.idempotencyKey, input.idempotency_key)) });
    if (prior) return { ...publicMessage(prior), idempotent_replay: true };
  }

  const m = input.message;
  const contact = await contactFor(ctx, actor.accountId, phone.phoneNumberId, to);
  // Sending to someone's user id when we know their phone: use the phone (Meta's advice, and authentication templates need it).
  if (contact && contact.waId !== to && !isBsuid(contact.waId)) to = contact.waId;
  let warning: string | null = null;

  let marketing = false;
  let businessInitiated = false;
  const windowOpen = ctx.now().getTime() - (contact?.lastInboundAt?.getTime() ?? 0) <= SERVICE_WINDOW_MS;
  if (m.type === "template") {
    const t = await findTemplate(ctx, actor.accountId, waba.id, waba.wabaId, token, m.template_name, m.language);
    if (!t) throw new AppError("template_not_found", `No template '${m.template_name}' in ${m.language}.`, "Call template_list to see available templates and languages.");
    if (t.status !== "APPROVED") throw new AppError("template_not_approved", `Template '${m.template_name}' is ${t.status}.`, "Only APPROVED templates can be sent. Check template_get for the reason.");
    marketing = t.category === "MARKETING";
    if (t.category === "AUTHENTICATION" && isBsuid(to))
      throw new AppError("phone_required", "Authentication templates can only go to a phone number, and this person is only known by their WhatsApp user id.", "Ask them for their number, or send a template with a request-contact-info button so they can share it.", 400);
    businessInitiated = !windowOpen;
    // Account-level restrictions and limits first: they explain more than a per-contact rule would.
    await checkSend(ctx, actor.accountId, { phoneNumberId: phone.phoneNumberId, waId: to, marketing, businessInitiated });
    warning = await checkSuppression(ctx, actor, to, { marketing, businessInitiated, overrideReason: input.override_suppression_reason });
    if (t.category === "MARKETING") {
      if (phone.sendingPausedReason) throw new AppError("marketing_paused", `Marketing is paused on this number: ${phone.sendingPausedReason}`, "Wait for quality to recover (phone_get) before sending marketing.");
      const acct = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, actor.accountId) });
      const requireOptIn = (acct?.policy?.require_opt_in_for_marketing ?? true) !== false;
      if (requireOptIn && !contact?.optInAt) {
        throw new AppError(
          "opt_in_required",
          "Marketing templates need a recorded opt-in for this contact.",
          "If the person agreed to receive WhatsApp marketing from this business, record it with contact_record_opt_in (with the source), then send again.",
          403,
        );
      }
    }
  } else if (m.type !== "reaction") {
    const last = contact?.lastInboundAt?.getTime() ?? 0;
    if (ctx.now().getTime() - last > SERVICE_WINDOW_MS) {
      throw new AppError(
        "window_closed",
        last ? "More than 24h since this customer last messaged; free-form messages are blocked." : "This customer has never messaged this number; free-form messages are blocked.",
        "Send an approved template instead (message_send with message.type=template). Free-form is allowed for 24h after they reply.",
        409,
        { last_inbound_at: contact?.lastInboundAt?.toISOString() ?? null },
      );
    }
  }

  if (m.type !== "template") await checkSend(ctx, actor.accountId, { phoneNumberId: phone.phoneNumberId, waId: to, marketing, businessInitiated });

  const payload = toMetaPayload(input, to);
  // Marketing templates go through the Marketing Messages API once the WABA is onboarded.
  const mmBody = () => ({ ...payload, product_policy: "CLOUD_API_FALLBACK", ...(input.message_activity_sharing !== undefined ? { message_activity_sharing: input.message_activity_sharing } : {}) });
  let api: "cloud" | "marketing_messages" = marketing && useMarketingApi(waba) ? "marketing_messages" : "cloud";
  const [row] = await ctx.db
    .insert(messages)
    .values({
      id: newId("msg"),
      accountId: actor.accountId,
      phoneNumberId: phone.phoneNumberId,
      waId: to,
      userId: isBsuid(to) ? to : (contact?.userId ?? null),
      direction: "out",
      type: m.type,
      payload,
      status: "queued",
      idempotencyKey: input.idempotency_key,
      businessInitiated,
      api,
      createdAt: ctx.now(),
    })
    .returning();
  try {
    let res;
    if (api === "marketing_messages") res = await ctx.graph.sendMarketingMessage(phone.phoneNumberId, token, mmBody());
    else {
      try {
        res = await ctx.graph.sendMessage(phone.phoneNumberId, token, payload);
      } catch (e) {
        // Meta turned off marketing on Cloud API for this WABA: send it through the Marketing Messages API instead.
        if (!(marketing && e instanceof MetaApiError && e.meta.code === CLOUD_MARKETING_DISABLED)) throw e;
        await noteCloudMarketingDisabled(ctx, waba);
        api = "marketing_messages";
        await ctx.db.update(messages).set({ api }).where(eq(messages.id, row!.id));
        res = await ctx.graph.sendMarketingMessage(phone.phoneNumberId, token, mmBody());
      }
    }
    const wamid = res.messages[0]?.id ?? null;
    const who = res.contacts?.[0];
    if (who?.user_id) await linkIdentity(ctx, actor.accountId, phone.phoneNumberId, { waId: who.wa_id ?? (isBsuid(to) ? null : to), userId: who.user_id });
    const [upd] = await ctx.db.update(messages).set({ wamid, status: "accepted", updatedAt: ctx.now() }).where(eq(messages.id, row!.id)).returning();
    await audit(ctx, actor.accountId, actorLabel(actor), "message.sent", wamid ?? row!.id, { to, type: m.type, ...(api === "marketing_messages" ? { api } : {}) });
    return { ...publicMessage(upd!), ...(warning ? { warning } : {}), next: "Delivery updates arrive as message.sent / delivered / read / failed events." };
  } catch (e) {
    const error = e instanceof MetaApiError ? e.toJSON() : { message: (e as Error).message };
    await ctx.db.update(messages).set({ status: "failed", error, updatedAt: ctx.now() }).where(eq(messages.id, row!.id));
    throw e;
  }
}

export async function markRead(ctx: Ctx, actor: Actor, phoneNumberId: string, wamid: string, showTyping = false) {
  const { token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  await ctx.graph.markRead(phoneNumberId, token, wamid, showTyping);
  return { ok: true };
}

export async function listMessages(ctx: Ctx, accountId: string, q: { phoneNumberId?: string; waId?: string; before?: string; limit?: number }) {
  const conds = [eq(messages.accountId, accountId)];
  if (q.phoneNumberId) conds.push(eq(messages.phoneNumberId, q.phoneNumberId));
  if (q.waId) conds.push(or(eq(messages.waId, normalizeWaId(q.waId)), eq(messages.userId, normalizeWaId(q.waId)))!);
  if (q.before) conds.push(lt(messages.createdAt, new Date(q.before)));
  const rows = await ctx.db.select().from(messages).where(and(...conds)).orderBy(desc(messages.createdAt)).limit(Math.min(q.limit ?? 30, 100));
  return rows.map(publicMessage);
}

export async function getMessage(ctx: Ctx, accountId: string, idOrWamid: string) {
  const m =
    (await ctx.db.query.messages.findFirst({ where: and(eq(messages.accountId, accountId), eq(messages.id, idOrWamid)) })) ??
    (await ctx.db.query.messages.findFirst({ where: and(eq(messages.accountId, accountId), eq(messages.wamid, idOrWamid)) }));
  if (!m) throw new AppError("not_found", `Message ${idOrWamid} not found`, "Use message_list to find messages.", 404);
  return publicMessage(m);
}

export async function contactInfo(ctx: Ctx, accountId: string, phoneNumberId: string | undefined, waId: string) {
  const { phone } = await defaultPhone(ctx, accountId, phoneNumberId);
  const c = await contactFor(ctx, accountId, phone.phoneNumberId, normalizeWaId(waId));
  const last = c?.lastInboundAt?.getTime();
  const open = !!last && ctx.now().getTime() - last < SERVICE_WINDOW_MS;
  const dnc = await activeSuppression(ctx, accountId, normalizeWaId(waId));
  return {
    phone_number_id: phone.phoneNumberId,
    wa_id: c?.waId ?? normalizeWaId(waId),
    user_id: c?.userId ?? (isBsuid(normalizeWaId(waId)) ? normalizeWaId(waId) : null),
    username: c?.username ?? null,
    phone_known: !!c && !isBsuid(c.waId) ? true : !isBsuid(normalizeWaId(waId)),
    profile_name: c?.profileName ?? null,
    last_inbound_at: c?.lastInboundAt?.toISOString() ?? null,
    service_window_open: open,
    service_window_expires_at: open ? new Date(last! + SERVICE_WINDOW_MS).toISOString() : null,
    marketing_opt_in: c?.optInAt ? { at: c.optInAt.toISOString(), source: c.optInSource } : null,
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

export async function recordOptIn(ctx: Ctx, actor: Actor, input: { phone_number_id?: string; wa_id: string; source: string; opted_in?: boolean }) {
  const { phone } = await defaultPhone(ctx, actor.accountId, input.phone_number_id);
  const waId = normalizeWaId(input.wa_id);
  const by = actorLabel(actor);
  let note: string | undefined;
  if (input.opted_in === false) {
    await addSuppressions(ctx, actor.accountId, by, { wa_ids: [waId], scope: "marketing", reason: "opted_out", source: input.source });
  } else {
    await upsertContact(ctx, actor.accountId, phone.phoneNumberId, waId, { optInAt: ctx.now(), optInSource: input.source });
    const dnc = await activeSuppression(ctx, actor.accountId, waId);
    if (dnc?.reason === "opted_out" && dnc.scope === "marketing") {
      await liftSuppression(ctx, actor.accountId, by, waId, `new opt-in: ${input.source}`);
      note = "They had opted out before; this new opt-in takes them off the do-not-contact list.";
    } else if (dnc) {
      note = `Opt-in recorded, but they stay on the do-not-contact list (${dnc.reason}: ${dnc.source}). Remove them with suppression_remove only if they asked to hear from you again.`;
    }
  }
  await audit(ctx, actor.accountId, by, input.opted_in === false ? "contact.opted_out" : "contact.opted_in", waId, { source: input.source });
  return { ...(await contactInfo(ctx, actor.accountId, phone.phoneNumberId, waId)), ...(note ? { note } : {}) };
}

// ───────────────────────────── Media ─────────────────────────────

export async function uploadMediaFromUrl(ctx: Ctx, actor: Actor, input: { phone_number_id?: string; url: string; filename?: string }) {
  const { phone, token } = await defaultPhone(ctx, actor.accountId, input.phone_number_id);
  const res = await ctx.fetch(input.url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new AppError("fetch_failed", `Could not download ${input.url}: HTTP ${res.status}`);
  const type = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
  const blob = await res.blob();
  if (blob.size > 100 * 1024 * 1024) throw new AppError("too_large", "Media must be under 100MB.");
  const filename = input.filename ?? (new URL(input.url).pathname.split("/").pop() || "file");
  const up = await ctx.graph.uploadMedia(phone.phoneNumberId, token, blob, filename, type);
  return { media_id: up.id, mime_type: type, size_bytes: blob.size, note: "Media IDs expire after 30 days." };
}

export async function getMediaInfo(ctx: Ctx, actor: Actor, phoneNumberId: string | undefined, mediaId: string) {
  const { token } = await defaultPhone(ctx, actor.accountId, phoneNumberId);
  const m = await ctx.graph.getMedia(mediaId, token);
  return {
    media_id: m.id,
    mime_type: m.mime_type,
    sha256: m.sha256,
    size_bytes: m.file_size,
    download_url: new URL(`/v1/media/${mediaId}`, ctx.cfg.PUBLIC_URL).toString(),
    note: "download_url needs the same bearer credential; it streams the file from Meta.",
  };
}
