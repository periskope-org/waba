/**
 * Marketing Messages API for WhatsApp (formerly "MM Lite"). Same templates, numbers and billing as
 * Cloud API, sent to /<PHONE_NUMBER_ID>/marketing_messages: Meta optimises delivery by engagement and
 * reports clicks and conversions. Only MARKETING templates go there; everything else stays on /messages.
 *
 * Meta is retiring marketing on Cloud API: WABAs created on or after 2027-04-13 can't send marketing via
 * /messages, and from 2027-10-13 it returns an error everywhere. So once a WABA is onboarded we route
 * marketing templates to the new endpoint, and if /messages refuses marketing (131063) we retry there.
 *
 * Source: developers.facebook.com/documentation/business-messaging/whatsapp/marketing-messages/
 */
import { eq } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import type { MarketingMessagesState } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { MetaApiError } from "../meta/graph.js";
import { audit, actorLabel } from "./access.js";
import { emitEvent } from "./events.js";
import { wabaFor } from "./waba.js";

const { whatsappAccounts } = schema;
type Waba = typeof whatsappAccounts.$inferSelect;

export const CLOUD_API_MARKETING_ENDS = { new_wabas: "2027-04-13", all_wabas: "2027-10-13" };
/** Meta: marketing is turned off on Cloud API for this WABA; send through /marketing_messages. */
export const CLOUD_MARKETING_DISABLED = 131063;

const KNOWN = new Set(["ONBOARDED", "ELIGIBLE", "REQUEST_SENT", "NOT_STARTED"]);

/** Whether marketing templates for this WABA should go through the Marketing Messages API. */
export const useMarketingApi = (w: Pick<Waba, "marketingMessages">) =>
  w.marketingMessages?.status === "ONBOARDED" || w.marketingMessages?.cloud_api_marketing_disabled === true;

async function save(ctx: Ctx, w: Waba, patch: Partial<MarketingMessagesState>) {
  const next: MarketingMessagesState = { status: "UNKNOWN", ...(w.marketingMessages ?? {}), ...patch };
  await ctx.db.update(whatsappAccounts).set({ marketingMessages: next, updatedAt: ctx.now() }).where(eq(whatsappAccounts.id, w.id));
  return next;
}

const describe = (w: Waba, s: MarketingMessagesState) => {
  const onboarded = useMarketingApi({ marketingMessages: s });
  return {
    waba_id: w.metaWabaId,
    status: s.status,
    marketing_templates_sent_via: onboarded ? "marketing_messages_api" : "cloud_api",
    cloud_api_marketing_disabled: s.cloud_api_marketing_disabled ?? false,
    ...(s.requested_at ? { requested_at: s.requested_at } : {}),
    ...(s.onboarded_at ? { onboarded_at: s.onboarded_at } : {}),
    checked_at: s.checked_at ?? null,
    what_it_means: onboarded
      ? "Marketing templates go through the Marketing Messages API: Meta optimises delivery and reports clicks. Other messages use Cloud API."
      : s.status === "REQUEST_SENT"
        ? "We asked Meta to onboard this business. A full-control admin got an email and must accept the Marketing Messages API terms in WhatsApp Manager."
        : "Marketing templates go through Cloud API. Onboard to the Marketing Messages API before Meta retires Cloud API marketing.",
    next: onboarded
      ? null
      : s.status === "REQUEST_SENT"
        ? "Ask the human to open the email from Meta (or WhatsApp Manager > Account tools) and accept the Marketing Messages API terms. whatsapp_account.marketing_messages_onboarded fires when done."
        : "Call marketing_messages_onboard to send the business admins the request to accept the terms.",
    deadlines: {
      [CLOUD_API_MARKETING_ENDS.new_wabas]: "WABAs created from this date can't send marketing through Cloud API.",
      [CLOUD_API_MARKETING_ENDS.all_wabas]: "Marketing through Cloud API returns an error for every WABA.",
    },
  };
};

/** Current status from Meta (stored), with what to do next. */
export async function marketingStatus(ctx: Ctx, workspaceId: string, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, workspaceId, wabaId);
  let patch: Partial<MarketingMessagesState> = { checked_at: ctx.now().toISOString() };
  try {
    const info = await ctx.graph.getMarketingMessagesStatus(wabaId, token);
    const st = String(info.marketing_messages_onboarding_status ?? "").toUpperCase();
    if (KNOWN.has(st)) patch.status = st as MarketingMessagesState["status"];
    else if (!waba.marketingMessages?.status || waba.marketingMessages.status === "UNKNOWN") patch.status = "NOT_STARTED";
    if (st === "ONBOARDED" && !waba.marketingMessages?.onboarded_at) patch.onboarded_at = ctx.now().toISOString();
    if (typeof info.disable_marketing_messages_on_cloud_api === "boolean") patch.cloud_api_marketing_disabled = info.disable_marketing_messages_on_cloud_api;
  } catch (e) {
    if (!(e instanceof MetaApiError)) throw e;
    patch = { ...patch, status: waba.marketingMessages?.status ?? "UNKNOWN" };
  }
  return describe(waba, await save(ctx, waba, patch));
}

/** Ask Meta to email the business's admins the Marketing Messages API terms. */
export async function requestOnboarding(ctx: Ctx, actor: Actor, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, actor.workspaceId, wabaId);
  if (useMarketingApi(waba)) return { ...describe(waba, waba.marketingMessages!), already_onboarded: true };
  if (!waba.metaBusinessId) throw new AppError("business_unknown", "We don't know the Meta business that owns this WABA.", "Reconnect the number (onboarding_start) so we learn the business id, then try again.", 409);
  const res = await ctx.graph.requestMarketingMessagesOnboarding(waba.metaBusinessId, token);
  const s = await save(ctx, waba, { status: "REQUEST_SENT", request_id: res.request_id, requested_at: ctx.now().toISOString() });
  await audit(ctx, actor.workspaceId, actorLabel(actor), "marketing_messages.requested", wabaId, { request_id: res.request_id ?? null });
  return describe(waba, s);
}

/** account_update MM_LITE_TERMS_SIGNED: the business accepted the terms for this WABA. */
export async function markOnboarded(ctx: Ctx, w: Waba) {
  await save(ctx, w, { status: "ONBOARDED", onboarded_at: ctx.now().toISOString(), checked_at: ctx.now().toISOString() });
  await emitEvent(ctx, {
    workspaceId: w.workspaceId,
    type: "whatsapp_account.marketing_messages_onboarded",
    metaWabaId: w.metaWabaId,
    data: { waba_id: w.metaWabaId, note: "Marketing templates now go through the Marketing Messages API." },
    dedupeKey: `mm:${w.metaWabaId}`,
  });
}

/** /messages refused marketing (131063): remember it, so later sends go straight to the new endpoint. */
export async function noteCloudMarketingDisabled(ctx: Ctx, w: Waba) {
  if (w.marketingMessages?.cloud_api_marketing_disabled) return;
  await save(ctx, w, { cloud_api_marketing_disabled: true });
}
