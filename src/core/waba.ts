import { and, eq, desc } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newOtp, newSecret, sha256 } from "../lib/ids.js";
import { checkOnboarding } from "./safety.js";
import { AppError } from "../lib/errors.js";
import { MetaApiError } from "../meta/graph.js";
import { emitEvent } from "./events.js";
import { audit, actorLabel } from "./accounts.js";

const { onboardingSessions, wabas, phoneNumbers } = schema;
const ONBOARDING_TTL_MS = 24 * 3600_000;

export type Mode = "cloud_api" | "coexistence";

// ───────────────────────────── Onboarding ─────────────────────────────

/**
 * Creates a hosted onboarding link. The agent hands this to its human: Meta requires the business
 * owner to log into Facebook and approve access themselves.
 */
export async function startOnboarding(ctx: Ctx, actor: Actor, input: { mode: Mode }) {
  await checkOnboarding(ctx);
  if (!ctx.cfg.META_APP_ID || !ctx.cfg.META_ES_CONFIG_ID) {
    throw new AppError("not_configured", "Connecting numbers is not available on this server yet.", "The operator has not finished the Meta app setup. Try again later.", 503);
  }
  if (input.mode === "coexistence" && !ctx.cfg.META_ES_COEX_CONFIG_ID && !ctx.cfg.META_ES_CONFIG_ID) {
    throw new AppError("not_configured", "Coexistence onboarding is not configured on this server.", "Contact support.", 503);
  }
  const token = newSecret("onb");
  const [s] = await ctx.db
    .insert(onboardingSessions)
    .values({
      id: newId("onb"),
      accountId: actor.accountId,
      tokenHash: sha256(token),
      mode: input.mode,
      expiresAt: new Date(ctx.now().getTime() + ONBOARDING_TTL_MS),
    })
    .returning();
  await audit(ctx, actor.accountId, actorLabel(actor), "onboarding.started", s!.id, { mode: input.mode });
  return {
    onboarding_id: s!.id,
    mode: s!.mode,
    url: new URL(`/onboard/${token}`, ctx.cfg.PUBLIC_URL).toString(),
    expires_at: s!.expiresAt.toISOString(),
    human_steps:
      input.mode === "coexistence"
        ? [
            "Open the link on a computer and log in with the Facebook account that manages the business.",
            "Choose 'Connect your existing WhatsApp Business app' and enter the business phone number.",
            "On the phone, open the WhatsApp Business app (v2.24.17+) and approve the request / scan the QR code.",
            "Choose whether to share chat history. Keep the WhatsApp Business app installed and open it at least every 14 days.",
          ]
        : [
            "Open the link and log in with the Facebook account that manages the business.",
            "Create or pick a business portfolio and WhatsApp Business Account.",
            "Add the phone number (it must not be registered on another WhatsApp account) and enter the SMS/voice code.",
            "Afterwards, add a payment method in WhatsApp Manager so you can send templates.",
          ],
    next: "Give the url to the human. Then call onboarding_status with this onboarding_id every 30–60s (or watch for the onboarding.completed event).",
  };
}

const publicSession = (s: typeof onboardingSessions.$inferSelect) => ({
  onboarding_id: s.id,
  mode: s.mode,
  status: s.status,
  waba_id: s.wabaId,
  phone_number_id: s.phoneNumberId,
  steps: s.steps,
  error: s.error,
  expires_at: s.expiresAt.toISOString(),
  completed_at: s.completedAt?.toISOString() ?? null,
});

export async function getOnboarding(ctx: Ctx, accountId: string, id: string) {
  const s = await ctx.db.query.onboardingSessions.findFirst({ where: and(eq(onboardingSessions.id, id), eq(onboardingSessions.accountId, accountId)) });
  if (!s) throw new AppError("not_found", `Onboarding ${id} not found`, "Call onboarding_start to create one.", 404);
  if (s.status === "pending" && s.expiresAt < ctx.now()) {
    await ctx.db.update(onboardingSessions).set({ status: "expired" }).where(eq(onboardingSessions.id, id));
    s.status = "expired";
  }
  const out = publicSession(s);
  const next: Record<string, string> = {
    pending: "The human has not finished yet. Check again in 30–60 seconds.",
    in_progress: "Meta signup finished; we are connecting the number. Check again in a few seconds.",
    completed: "Done. Call phone_list to see the number, then template_list / message_send.",
    failed: "Read `error`. Usually the fix is to call onboarding_start again and have the human retry.",
    cancelled: "The human closed the signup window. Call onboarding_start again if they want to retry.",
    expired: "The link expired. Call onboarding_start for a fresh link.",
  };
  return { ...out, next: next[s.status] };
}

/** Looked up by the hosted page (public, token-authenticated). */
export async function sessionByToken(ctx: Ctx, token: string) {
  const s = await ctx.db.query.onboardingSessions.findFirst({ where: eq(onboardingSessions.tokenHash, sha256(token)) });
  if (!s) return null;
  if (s.expiresAt < ctx.now() && s.status === "pending") return { ...s, status: "expired" as const };
  return s;
}

export async function cancelOnboardingByToken(ctx: Ctx, token: string, info: { currentStep?: string; error?: string }) {
  const s = await sessionByToken(ctx, token);
  if (!s || s.status !== "pending") return;
  await ctx.db
    .update(onboardingSessions)
    .set({
      status: info.error ? "failed" : "cancelled",
      error: info.error ?? `Cancelled by the user at step ${info.currentStep ?? "unknown"}`,
      steps: [...s.steps, { at: ctx.now().toISOString(), step: info.error ? "meta_error" : "cancelled", ok: false, detail: info.error ?? info.currentStep }],
    })
    .where(eq(onboardingSessions.id, s.id));
}

/**
 * Called by the hosted page when Embedded Signup finishes. Must run fast: Meta's `code` expires
 * in 5 minutes. Exchanges the code, stores the business token, subscribes our app to the WABA,
 * then registers the number (Cloud API) or starts the contact/history sync (Coexistence).
 */
export async function completeOnboarding(
  ctx: Ctx,
  token: string,
  input: { code: string; event: string; wabaId: string; phoneNumberId: string; businessId?: string },
) {
  const s = await sessionByToken(ctx, token);
  if (!s) throw new AppError("not_found", "Unknown onboarding link", undefined, 404);
  if (s.status !== "pending") throw new AppError("invalid_state", `This onboarding is already ${s.status}.`);

  const steps = [...s.steps];
  const step = async (name: string, ok: boolean, detail?: string) => {
    steps.push({ at: ctx.now().toISOString(), step: name, ok, detail });
    await ctx.db.update(onboardingSessions).set({ steps }).where(eq(onboardingSessions.id, s.id));
  };
  await ctx.db
    .update(onboardingSessions)
    .set({ status: "in_progress", wabaId: input.wabaId, phoneNumberId: input.phoneNumberId, businessId: input.businessId })
    .where(eq(onboardingSessions.id, s.id));

  const mode: Mode = input.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" ? "coexistence" : "cloud_api";
  try {
    const { access_token } = await ctx.graph.exchangeCode(input.code);
    await step("token_exchanged", true);

    const existing = await ctx.db.query.wabas.findFirst({ where: eq(wabas.wabaId, input.wabaId) });
    if (existing && existing.accountId !== s.accountId) {
      throw new AppError("waba_taken", "This WhatsApp Business Account is already connected to a different account on our service.");
    }
    const info = await ctx.graph.getWaba(input.wabaId, access_token).catch(() => ({}) as Record<string, any>);
    const wabaRow = existing
      ? (
          await ctx.db
            .update(wabas)
            .set({ accessTokenSealed: ctx.sealer.seal(access_token), status: "connected", name: info.name ?? existing.name, raw: info, updatedAt: ctx.now() })
            .where(eq(wabas.id, existing.id))
            .returning()
        )[0]!
      : (
          await ctx.db
            .insert(wabas)
            .values({
              id: newId("waba"),
              accountId: s.accountId,
              wabaId: input.wabaId,
              businessId: input.businessId,
              name: info.name,
              accessTokenSealed: ctx.sealer.seal(access_token),
              reviewStatus: info.account_review_status,
              raw: info,
            })
            .returning()
        )[0]!;
    await step("waba_saved", true, info.name);

    await ctx.graph.subscribeApp(input.wabaId, access_token);
    await step("app_subscribed", true);

    const pn = await ctx.graph.getPhoneNumber(input.phoneNumberId, access_token);
    const pnRow = await upsertPhone(ctx, s.accountId, wabaRow.id, pn, mode);
    await step("phone_saved", true, pn.display_phone_number);

    const warnings: string[] = [];
    if (mode === "cloud_api") {
      const pin = newOtp(6);
      try {
        await ctx.graph.register(input.phoneNumberId, access_token, pin);
        await ctx.db.update(phoneNumbers).set({ pinSealed: ctx.sealer.seal(pin) }).where(eq(phoneNumbers.id, pnRow.id));
        await step("phone_registered", true);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        warnings.push(`Number not registered yet: ${msg}. Call phone_request_code / phone_verify_code, then phone_register.`);
        await step("phone_registered", false, msg);
      }
    } else {
      const sync: Record<string, unknown> = { started_at: ctx.now().toISOString(), deadline: new Date(ctx.now().getTime() + 24 * 3600_000).toISOString() };
      for (const t of ["smb_app_state_sync", "history"] as const) {
        try {
          const r = await ctx.graph.smbAppData(input.phoneNumberId, access_token, t);
          sync[t] = { status: "requested", request_id: r.request_id ?? null };
          await step(`coex_${t}_requested`, true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          sync[t] = { status: "error", error: msg };
          warnings.push(`Could not start ${t}: ${msg}. Retry with coex_sync within 24h of onboarding.`);
          await step(`coex_${t}_requested`, false, msg);
        }
      }
      await ctx.db.update(phoneNumbers).set({ coexSync: sync }).where(eq(phoneNumbers.id, pnRow.id));
    }

    await ctx.db
      .update(onboardingSessions)
      .set({ status: "completed", completedAt: ctx.now(), error: warnings.join(" ") || null, steps })
      .where(eq(onboardingSessions.id, s.id));
    await audit(ctx, s.accountId, "onboarding", "onboarding.completed", s.id, { waba_id: input.wabaId, phone_number_id: input.phoneNumberId, mode });
    await emitEvent(ctx, {
      accountId: s.accountId,
      type: "onboarding.completed",
      wabaId: input.wabaId,
      phoneNumberId: input.phoneNumberId,
      dedupeKey: `onboarding:${s.id}`,
      data: { onboarding_id: s.id, mode, display_phone_number: pn.display_phone_number, verified_name: pn.verified_name, warnings },
    });
    return { ok: true, mode, warnings };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    steps.push({ at: ctx.now().toISOString(), step: "failed", ok: false, detail: msg });
    await ctx.db.update(onboardingSessions).set({ status: "failed", error: msg, steps }).where(eq(onboardingSessions.id, s.id));
    await emitEvent(ctx, {
      accountId: s.accountId,
      type: "onboarding.failed",
      wabaId: input.wabaId,
      phoneNumberId: input.phoneNumberId,
      dedupeKey: `onboarding_failed:${s.id}`,
      data: { onboarding_id: s.id, error: msg },
    });
    throw e;
  }
}

async function upsertPhone(ctx: Ctx, accountId: string, wabaRef: string, pn: Record<string, any>, mode?: Mode) {
  const values = {
    displayPhoneNumber: pn.display_phone_number,
    verifiedName: pn.verified_name,
    status: pn.status,
    qualityRating: pn.quality_rating,
    messagingLimit: pn.whatsapp_business_manager_messaging_limit ?? null,
    nameStatus: pn.name_status,
    raw: pn,
    updatedAt: ctx.now(),
  };
  const existing = await ctx.db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.phoneNumberId, pn.id) });
  if (existing) {
    const [row] = await ctx.db
      .update(phoneNumbers)
      .set({ ...values, ...(mode ? { mode } : {}), accountId, wabaRef })
      .where(eq(phoneNumbers.id, existing.id))
      .returning();
    return row!;
  }
  const inferred: Mode = mode ?? (pn.is_on_biz_app ? "coexistence" : "cloud_api");
  const [row] = await ctx.db
    .insert(phoneNumbers)
    .values({ id: newId("pn"), accountId, wabaRef, phoneNumberId: pn.id, mode: inferred, ...values })
    .returning();
  return row!;
}

// ───────────────────────────── Tokens & lookups ─────────────────────────────

export async function wabaFor(ctx: Ctx, accountId: string, wabaId: string) {
  const w = await ctx.db.query.wabas.findFirst({ where: and(eq(wabas.wabaId, wabaId), eq(wabas.accountId, accountId)) });
  if (!w) throw new AppError("not_found", `WABA ${wabaId} is not connected to this account`, "Call waba_list to see connected WABAs.", 404);
  if (w.status !== "connected") throw new AppError("waba_disconnected", `WABA ${wabaId} is disconnected.`, "Call onboarding_start to reconnect it.", 409);
  return { waba: w, token: ctx.sealer.open(w.accessTokenSealed) };
}

export async function phoneFor(ctx: Ctx, accountId: string, phoneNumberId: string) {
  const p = await ctx.db.query.phoneNumbers.findFirst({ where: and(eq(phoneNumbers.phoneNumberId, phoneNumberId), eq(phoneNumbers.accountId, accountId)) });
  if (!p) throw new AppError("not_found", `Phone number ${phoneNumberId} is not on this account`, "Call phone_list to get phone_number_id values.", 404);
  const w = await ctx.db.query.wabas.findFirst({ where: eq(wabas.id, p.wabaRef) });
  if (!w || w.status !== "connected") throw new AppError("waba_disconnected", "This number's WABA is disconnected.", "Call onboarding_start to reconnect.", 409);
  return { phone: p, waba: w, token: ctx.sealer.open(w.accessTokenSealed) };
}

/** Resolve which number to use when the agent did not say. Fails clearly when it's ambiguous. */
export async function defaultPhone(ctx: Ctx, accountId: string, phoneNumberId?: string) {
  if (phoneNumberId) return phoneFor(ctx, accountId, phoneNumberId);
  const all = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.accountId, accountId));
  if (all.length === 1) return phoneFor(ctx, accountId, all[0]!.phoneNumberId);
  if (!all.length) throw new AppError("no_numbers", "This account has no WhatsApp numbers yet.", "Call onboarding_start to connect one.", 409);
  throw new AppError("ambiguous_number", "This account has several numbers.", `Pass phone_number_id (one of: ${all.map((p) => p.phoneNumberId).join(", ")}).`);
}

// ───────────────────────────── WABAs ─────────────────────────────

export async function listWabas(ctx: Ctx, accountId: string) {
  const ws = await ctx.db.select().from(wabas).where(eq(wabas.accountId, accountId)).orderBy(desc(wabas.createdAt));
  const pns = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.accountId, accountId));
  return ws.map((w) => ({
    waba_id: w.wabaId,
    name: w.name,
    business_id: w.businessId,
    status: w.status,
    review_status: w.reviewStatus,
    marketing_messages_api: w.marketingMessages?.status ?? "UNKNOWN",
    phone_numbers: pns.filter((p) => p.wabaRef === w.id).map(publicPhone),
    connected_at: w.createdAt.toISOString(),
  }));
}

export async function getWaba(ctx: Ctx, accountId: string, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, accountId, wabaId);
  const info = await ctx.graph.getWaba(wabaId, token);
  await ctx.db.update(wabas).set({ name: info.name ?? waba.name, reviewStatus: info.account_review_status, raw: info, updatedAt: ctx.now() }).where(eq(wabas.id, waba.id));
  return { waba_id: wabaId, ...info };
}

export async function disconnectWaba(ctx: Ctx, actor: Actor, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, actor.accountId, wabaId);
  try {
    await ctx.graph.unsubscribeApp(wabaId, token);
  } catch (e) {
    if (!(e instanceof MetaApiError)) throw e; // token already revoked is fine
  }
  await ctx.db.update(wabas).set({ status: "disconnected", updatedAt: ctx.now() }).where(eq(wabas.id, waba.id));
  await audit(ctx, actor.accountId, actorLabel(actor), "waba.disconnected", wabaId);
  await emitEvent(ctx, { accountId: actor.accountId, type: "waba.disconnected", wabaId, data: { reason: "disconnected_by_customer" } });
  return { waba_id: wabaId, status: "disconnected" };
}

// ───────────────────────────── Phone numbers ─────────────────────────────

export const publicPhone = (p: typeof phoneNumbers.$inferSelect) => ({
  phone_number_id: p.phoneNumberId,
  display_phone_number: p.displayPhoneNumber,
  verified_name: p.verifiedName,
  mode: p.mode,
  status: p.status,
  quality_rating: p.qualityRating,
  messaging_limit: p.messagingLimit,
  name_status: p.nameStatus,
  sending_paused_reason: p.sendingPausedReason,
  registered: !!p.pinSealed || p.mode === "coexistence",
  coexistence_sync: p.coexSync ?? undefined,
  updated_at: p.updatedAt.toISOString(),
});

export async function listPhones(ctx: Ctx, accountId: string, opts: { refresh?: boolean } = {}) {
  if (opts.refresh) {
    const ws = await ctx.db.select().from(wabas).where(and(eq(wabas.accountId, accountId), eq(wabas.status, "connected")));
    for (const w of ws) {
      const res = await ctx.graph.listPhoneNumbers(w.wabaId, ctx.sealer.open(w.accessTokenSealed));
      for (const pn of res.data) await upsertPhone(ctx, accountId, w.id, pn);
    }
  }
  const rows = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.accountId, accountId)).orderBy(desc(phoneNumbers.createdAt));
  const ws = await ctx.db.select().from(wabas).where(eq(wabas.accountId, accountId));
  return rows.map((p) => ({ ...publicPhone(p), waba_id: ws.find((w) => w.id === p.wabaRef)?.wabaId }));
}

export async function getPhone(ctx: Ctx, accountId: string, phoneNumberId: string) {
  const { phone, waba, token } = await phoneFor(ctx, accountId, phoneNumberId);
  const pn = await ctx.graph.getPhoneNumber(phoneNumberId, token);
  const row = await upsertPhone(ctx, accountId, phone.wabaRef, pn);
  return { ...publicPhone(row), waba_id: waba.wabaId, throughput: pn.throughput, code_verification_status: pn.code_verification_status, platform_type: pn.platform_type };
}

export async function requestCode(ctx: Ctx, actor: Actor, phoneNumberId: string, method: "SMS" | "VOICE", language = "en_US") {
  const { token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  await ctx.graph.requestCode(phoneNumberId, token, method, language);
  return { sent: true, method, next: "Ask the human for the code they received, then call phone_verify_code." };
}

export async function verifyCode(ctx: Ctx, actor: Actor, phoneNumberId: string, code: string) {
  const { token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  await ctx.graph.verifyCode(phoneNumberId, token, code.replace(/\D/g, ""));
  await audit(ctx, actor.accountId, actorLabel(actor), "phone.verified", phoneNumberId);
  return { verified: true, next: "Call phone_register to activate the number on Cloud API." };
}

export async function registerPhone(ctx: Ctx, actor: Actor, phoneNumberId: string, pin?: string) {
  const { phone, token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  if (phone.mode === "coexistence") {
    throw new AppError("not_applicable", "Coexistence numbers must not be registered; they stay on the WhatsApp Business app.", "Nothing to do; the number is already live.");
  }
  const usePin = pin ?? (phone.pinSealed ? ctx.sealer.open(phone.pinSealed) : newOtp(6));
  if (!/^\d{6}$/.test(usePin)) throw new AppError("invalid_pin", "PIN must be 6 digits.");
  await ctx.graph.register(phoneNumberId, token, usePin);
  await ctx.db.update(phoneNumbers).set({ pinSealed: ctx.sealer.seal(usePin), updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  await audit(ctx, actor.accountId, actorLabel(actor), "phone.registered", phoneNumberId);
  return { registered: true, two_step_pin_set: true, note: "We store the two-step verification PIN encrypted; you can retrieve it with phone_get_pin if the human needs it." };
}

export async function revealPin(ctx: Ctx, actor: Actor, phoneNumberId: string) {
  const { phone } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  if (!phone.pinSealed) throw new AppError("no_pin", "No PIN stored for this number.", "Register the number with phone_register first.");
  await audit(ctx, actor.accountId, actorLabel(actor), "phone.pin_revealed", phoneNumberId);
  return { pin: ctx.sealer.open(phone.pinSealed) };
}

export async function deregisterPhone(ctx: Ctx, actor: Actor, phoneNumberId: string) {
  const { phone, token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  await ctx.graph.deregister(phoneNumberId, token);
  await ctx.db.update(phoneNumbers).set({ status: "DEREGISTERED", updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  await audit(ctx, actor.accountId, actorLabel(actor), "phone.deregistered", phoneNumberId);
  return { deregistered: true };
}

export async function getProfile(ctx: Ctx, accountId: string, phoneNumberId: string) {
  const { token } = await phoneFor(ctx, accountId, phoneNumberId);
  const r = await ctx.graph.getProfile(phoneNumberId, token);
  return r.data[0] ?? {};
}

export async function updateProfile(ctx: Ctx, actor: Actor, phoneNumberId: string, profile: Record<string, unknown>) {
  const { phone, token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  if (phone.mode === "coexistence") {
    throw new AppError("not_supported_in_coexistence", "Business profile edits are not available for coexistence numbers.", "Ask the human to edit the profile in the WhatsApp Business app.");
  }
  await ctx.graph.updateProfile(phoneNumberId, token, profile);
  await audit(ctx, actor.accountId, actorLabel(actor), "phone.profile_updated", phoneNumberId, profile);
  return getProfile(ctx, actor.accountId, phoneNumberId);
}

/** Coexistence: (re)request contact/history sync. Meta allows each once, within 24h of onboarding. */
export async function coexSync(ctx: Ctx, actor: Actor, phoneNumberId: string, which: Array<"contacts" | "history">) {
  const { phone, token } = await phoneFor(ctx, actor.accountId, phoneNumberId);
  if (phone.mode !== "coexistence") throw new AppError("not_applicable", "Only coexistence numbers have app sync.");
  const sync = { ...(phone.coexSync ?? {}) } as Record<string, any>;
  if (sync.deadline && new Date(sync.deadline) < ctx.now()) {
    throw new AppError("sync_window_closed", "The 24h sync window after onboarding has passed.", "The customer must offboard and onboard again to sync.");
  }
  for (const w of which) {
    const t = w === "contacts" ? "smb_app_state_sync" : "history";
    if (sync[t]?.status === "requested" || sync[t]?.status === "completed") continue;
    const r = await ctx.graph.smbAppData(phoneNumberId, token, t);
    sync[t] = { status: "requested", request_id: r.request_id ?? null };
  }
  await ctx.db.update(phoneNumbers).set({ coexSync: sync, updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  return sync;
}
