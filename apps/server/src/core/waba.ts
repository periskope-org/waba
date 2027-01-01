import { and, count, eq, desc, ne } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId, newOtp, newSecret, sha256 } from "../lib/ids.js";
import { checkOnboarding } from "./safety.js";
import { AppError } from "../lib/errors.js";
import { MetaApiError } from "../meta/graph.js";
import { emitEvent } from "./events.js";
import { audit, actorLabel } from "./access.js";

const { onboardingSessions, whatsappAccounts, phoneNumbers } = schema;
const ONBOARDING_TTL_MS = 24 * 3600_000;

/** How many numbers the workspace may connect, and how many it has (disconnected ones don't count). */
export async function numberAllowance(ctx: Ctx, workspaceId: string) {
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, workspaceId) });
  const n = Number((acct?.policy as Record<string, unknown> | undefined)?.numbers);
  const limit = Number.isInteger(n) && n > 0 ? n : ctx.cfg.MAX_NUMBERS_PER_WORKSPACE;
  const [r] = await ctx.db
    .select({ n: count() })
    .from(phoneNumbers)
    .where(and(eq(phoneNumbers.workspaceId, workspaceId), ne(phoneNumbers.status, "disconnected")));
  return { used: r?.n ?? 0, limit };
}

async function checkNumberAllowance(ctx: Ctx, workspaceId: string) {
  const a = await numberAllowance(ctx, workspaceId);
  if (a.used >= a.limit) {
    throw new AppError(
      "number_limit",
      `This workspace already has ${a.used} of its ${a.limit} numbers.`,
      "Disconnect a number first, or contact support@waba.cloud about Enterprise for more.",
      409,
    );
  }
}

export type Mode = "cloud_api" | "coexistence";

// ───────────────────────────── Onboarding ─────────────────────────────

/**
 * Creates a hosted onboarding link. The agent hands this to its human: Meta requires the business
 * owner to log into Facebook and approve access themselves.
 */
export async function startOnboarding(ctx: Ctx, actor: Actor | { workspaceId: string; label: string }, input: { mode: Mode }) {
  await checkOnboarding(ctx);
  if (!ctx.cfg.META_APP_ID || !ctx.cfg.META_ES_CONFIG_ID) {
    throw new AppError("not_configured", "Connecting numbers is not available on this server yet.", "The operator has not finished the Meta app setup. Try again later.", 503);
  }
  if (input.mode === "coexistence" && !ctx.cfg.META_COEX_ENABLED) {
    throw new AppError(
      "coexistence_unavailable",
      "Connecting a number that stays on the WhatsApp Business app is coming soon: Meta is still reviewing waba.cloud for it.",
      "Use a new number (mode=cloud_api) for now: one that isn't on WhatsApp or the WhatsApp Business app.",
      409,
    );
  }
  await checkNumberAllowance(ctx, actor.workspaceId);
  const token = newSecret("onb");
  const [s] = await ctx.db
    .insert(onboardingSessions)
    .values({
      id: newId("onb"),
      workspaceId: actor.workspaceId,
      tokenHash: sha256(token),
      mode: input.mode,
      expiresAt: new Date(ctx.now().getTime() + ONBOARDING_TTL_MS),
    })
    .returning();
  await audit(ctx, actor.workspaceId, "label" in actor ? actor.label : actorLabel(actor), "onboarding.started", s!.id, { mode: input.mode });
  return {
    onboarding_id: s!.id,
    mode: s!.mode,
    // Embedded Signup page: stays on PUBLIC_URL (mcp.waba.cloud), the host registered with Meta for the JS SDK.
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
  waba_id: s.metaWabaId,
  phone_number_id: s.metaPhoneNumberId,
  steps: s.steps,
  error: s.error,
  expires_at: s.expiresAt.toISOString(),
  completed_at: s.completedAt?.toISOString() ?? null,
});

export async function getOnboarding(ctx: Ctx, workspaceId: string, id: string) {
  const s = await ctx.db.query.onboardingSessions.findFirst({ where: and(eq(onboardingSessions.id, id), eq(onboardingSessions.workspaceId, workspaceId)) });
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

/**
 * The person left Meta's signup. With `error` (Meta refused something, e.g. 3441070 "number already on WhatsApp")
 * it's failed and the error is kept with Meta's code; otherwise cancelled, with the step they were on.
 */
export async function cancelOnboardingByToken(ctx: Ctx, token: string, info: { currentStep?: string; error?: string; errorCode?: string }) {
  const s = await sessionByToken(ctx, token);
  if (!s || s.status !== "pending") return;
  const error = info.error ? (info.errorCode ? `Meta error ${info.errorCode}: ${info.error}` : info.error) : undefined;
  await ctx.db
    .update(onboardingSessions)
    .set({
      status: error ? "failed" : "cancelled",
      error: error ?? `Closed before finishing${info.currentStep ? ` (at ${info.currentStep})` : ""}`,
      steps: [...s.steps, { at: ctx.now().toISOString(), step: error ? "meta_error" : "cancelled", ok: false, detail: error ?? info.currentStep }],
    })
    .where(eq(onboardingSessions.id, s.id));
  await audit(ctx, s.workspaceId, "system", error ? "onboarding.failed" : "onboarding.cancelled", s.id, { mode: s.mode, step: info.currentStep ?? null, error_code: info.errorCode ?? null });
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
  // Two signups started side by side can't take a workspace past its numbers; reconnecting one it has is fine.
  const known = await ctx.db.query.phoneNumbers.findFirst({
    where: and(eq(phoneNumbers.workspaceId, s.workspaceId), eq(phoneNumbers.metaPhoneNumberId, input.phoneNumberId)),
  });
  if (!known) await checkNumberAllowance(ctx, s.workspaceId);

  const steps = [...s.steps];
  const step = async (name: string, ok: boolean, detail?: string) => {
    steps.push({ at: ctx.now().toISOString(), step: name, ok, detail });
    await ctx.db.update(onboardingSessions).set({ steps }).where(eq(onboardingSessions.id, s.id));
  };
  await ctx.db
    .update(onboardingSessions)
    .set({ status: "in_progress", metaWabaId: input.wabaId, metaPhoneNumberId: input.phoneNumberId, metaBusinessId: input.businessId })
    .where(eq(onboardingSessions.id, s.id));

  const mode: Mode = input.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" ? "coexistence" : "cloud_api";
  try {
    // Meta answers 400 when the code from Facebook's window is malformed, expired or already used: that's the caller's
    // input, not an outage, so it's a 400 with a way forward rather than a 502.
    const { access_token } = await ctx.graph.exchangeCode(input.code).catch((e) => {
      if (e instanceof MetaApiError && e.httpStatus === 400)
        throw new AppError("invalid_code", `Meta didn't accept the sign-up code: ${e.message}`, "The code from Facebook's window works once and expires within minutes. Start onboarding again.");
      throw e;
    });
    await step("token_exchanged", true);

    // A WABA is connected to one workspace at a time. Reconnecting in the same workspace reuses its row;
    // after a disconnect, another workspace may connect it and gets a new row (history stays with the old one).
    const connectedElsewhere = await ctx.db.query.whatsappAccounts.findFirst({
      where: and(eq(whatsappAccounts.metaWabaId, input.wabaId), eq(whatsappAccounts.status, "connected"), ne(whatsappAccounts.workspaceId, s.workspaceId)),
    });
    if (connectedElsewhere) throw new AppError("waba_taken", "This WhatsApp Business Account is connected to a different workspace on our service.", "Disconnect it there first.");
    const existing = await ctx.db.query.whatsappAccounts.findFirst({ where: and(eq(whatsappAccounts.metaWabaId, input.wabaId), eq(whatsappAccounts.workspaceId, s.workspaceId)) });
    const info = await ctx.graph.getWaba(input.wabaId, access_token).catch(() => ({}) as Record<string, any>);
    const wabaRow = existing
      ? (
          await ctx.db
            .update(whatsappAccounts)
            .set({
              accessTokenSealed: ctx.sealer.seal(access_token),
              status: "connected",
              connectedAt: existing.status === "connected" ? existing.connectedAt : ctx.now(),
              disconnectedAt: null,
              metaBusinessId: input.businessId ?? existing.metaBusinessId,
              name: info.name ?? existing.name,
              raw: info,
              updatedAt: ctx.now(),
            })
            .where(eq(whatsappAccounts.id, existing.id))
            .returning()
        )[0]!
      : (
          await ctx.db
            .insert(whatsappAccounts)
            .values({
              id: newId("wab"),
              workspaceId: s.workspaceId,
              metaWabaId: input.wabaId,
              metaBusinessId: input.businessId,
              name: info.name,
              accessTokenSealed: ctx.sealer.seal(access_token),
              metaReviewStatus: info.account_review_status,
              raw: info,
            })
            .returning()
        )[0]!;
    await step("waba_saved", true, info.name);

    await ctx.graph.subscribeApp(input.wabaId, access_token);
    await step("app_subscribed", true);

    const pn = await ctx.graph.getPhoneNumber(input.phoneNumberId, access_token);
    const pnRow = await upsertPhone(ctx, s.workspaceId, wabaRow.id, pn, mode);
    await step("phone_saved", true, pn.display_phone_number);

    const warnings: string[] = [];
    let needsPin = false;
    if (mode === "cloud_api") {
      const pin = newOtp(6);
      try {
        await ctx.graph.register(input.phoneNumberId, access_token, pin);
        await ctx.db.update(phoneNumbers).set({ pinSealed: ctx.sealer.seal(pin) }).where(eq(phoneNumbers.id, pnRow.id));
        await step("phone_registered", true);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // A number already on the Cloud API elsewhere (the business's own app, another provider) keeps its two-step
        // PIN. That's expected when switching: the number works, it just needs that PIN to register with us.
        needsPin = e instanceof MetaApiError && e.meta.code === 133005;
        warnings.push(
          needsPin
            ? "This number already has a two-step verification PIN. Enter it to finish connecting (phone_register with pin)."
            : `Number not registered yet: ${msg}. Call phone_request_code / phone_verify_code, then phone_register.`,
        );
        await step(needsPin ? "phone_needs_pin" : "phone_registered", false, msg);
      }
    } else {
      const sync: Record<string, unknown> = { started_at: ctx.now().toISOString(), deadline: new Date(ctx.now().getTime() + 24 * 3600_000).toISOString() };
      let inactive = false;
      for (const t of ["smb_app_state_sync", "history"] as const) {
        try {
          const r = await ctx.graph.smbAppData(input.phoneNumberId, access_token, t);
          sync[t] = { status: "requested", request_id: r.request_id ?? null };
          await step(`coex_${t}_requested`, true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          sync[t] = { status: "error", error: msg };
          if (isNotRegistered(e)) inactive = true;
          else warnings.push(`Could not start ${t}: ${msg}. Retry with coex_sync within 24h of onboarding.`);
          await step(`coex_${t}_requested`, false, msg);
        }
      }
      if (inactive) warnings.push(`${APP_NUMBER_INACTIVE} ${APP_NUMBER_INACTIVE_FIX}`);
      await ctx.db.update(phoneNumbers).set({ coexSync: sync }).where(eq(phoneNumbers.id, pnRow.id));
    }

    await ctx.db
      .update(onboardingSessions)
      .set({ status: "completed", completedAt: ctx.now(), error: warnings.join(" ") || null, steps })
      .where(eq(onboardingSessions.id, s.id));
    await audit(ctx, s.workspaceId, "onboarding", "onboarding.completed", s.id, { waba_id: input.wabaId, phone_number_id: input.phoneNumberId, mode });
    await emitEvent(ctx, {
      workspaceId: s.workspaceId,
      type: "onboarding.completed",
      metaWabaId: input.wabaId,
      metaPhoneNumberId: input.phoneNumberId,
      dedupeKey: `onboarding:${s.id}`,
      data: { onboarding_id: s.id, mode, display_phone_number: pn.display_phone_number, verified_name: pn.verified_name, warnings },
    });
    return { ok: true, mode, warnings, needs_pin: needsPin, phone_number_id: input.phoneNumberId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    steps.push({ at: ctx.now().toISOString(), step: "failed", ok: false, detail: msg });
    await ctx.db.update(onboardingSessions).set({ status: "failed", error: msg, steps }).where(eq(onboardingSessions.id, s.id));
    await emitEvent(ctx, {
      workspaceId: s.workspaceId,
      type: "onboarding.failed",
      metaWabaId: input.wabaId,
      metaPhoneNumberId: input.phoneNumberId,
      dedupeKey: `onboarding_failed:${s.id}`,
      data: { onboarding_id: s.id, error: msg },
    });
    throw e;
  }
}

async function upsertPhone(ctx: Ctx, workspaceId: string, whatsappAccountId: string, pn: Record<string, any>, mode?: Mode) {
  const values = {
    displayPhoneNumber: pn.display_phone_number,
    verifiedName: pn.verified_name,
    metaStatus: pn.status,
    metaQualityRating: pn.quality_rating,
    metaMessagingLimit: pn.whatsapp_business_manager_messaging_limit ?? null,
    metaNameStatus: pn.name_status,
    raw: pn,
    updatedAt: ctx.now(),
  };
  // Same number under the same WABA row: update (and reconnect) it. Otherwise it's a new row.
  const existing = await ctx.db.query.phoneNumbers.findFirst({ where: and(eq(phoneNumbers.metaPhoneNumberId, pn.id), eq(phoneNumbers.whatsappAccountId, whatsappAccountId)) });
  if (existing) {
    const reconnect = existing.status !== "connected" ? { status: "connected" as const, connectedAt: ctx.now(), disconnectedAt: null } : {};
    const [row] = await ctx.db
      .update(phoneNumbers)
      .set({ ...values, ...reconnect, ...(mode ? { mode } : {}) })
      .where(eq(phoneNumbers.id, existing.id))
      .returning();
    return row!;
  }
  const inferred: Mode = mode ?? (pn.is_on_biz_app ? "coexistence" : "cloud_api");
  const [row] = await ctx.db
    .insert(phoneNumbers)
    .values({ id: newId("pn"), workspaceId, whatsappAccountId, metaPhoneNumberId: pn.id, mode: inferred, ...values })
    .returning();
  return row!;
}

// ───────────────────────────── Tokens & lookups ─────────────────────────────

export async function wabaFor(ctx: Ctx, workspaceId: string, wabaId: string) {
  const rows = await ctx.db.select().from(whatsappAccounts).where(and(eq(whatsappAccounts.metaWabaId, wabaId), eq(whatsappAccounts.workspaceId, workspaceId)));
  const w = rows.find((r) => r.status === "connected") ?? rows[0];
  if (!w) throw new AppError("not_found", `WABA ${wabaId} is not connected to this workspace`, "Call whatsapp_account_list to see connected WABAs.", 404);
  if (w.status !== "connected") throw new AppError("whatsapp_account_disconnected", `WABA ${wabaId} is disconnected.`, "Call onboarding_start to reconnect it.", 409);
  return { waba: w, token: ctx.sealer.open(w.accessTokenSealed) };
}

export async function phoneFor(ctx: Ctx, workspaceId: string, phoneNumberId: string) {
  const p = await ctx.db.query.phoneNumbers.findFirst({
    where: and(eq(phoneNumbers.metaPhoneNumberId, phoneNumberId), eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected")),
  });
  if (!p) throw new AppError("not_found", `Phone number ${phoneNumberId} is not connected to this workspace`, "Call phone_list to get phone_number_id values.", 404);
  const w = await ctx.db.query.whatsappAccounts.findFirst({ where: eq(whatsappAccounts.id, p.whatsappAccountId) });
  if (!w || w.status !== "connected") throw new AppError("whatsapp_account_disconnected", "This number's WABA is disconnected.", "Call onboarding_start to reconnect.", 409);
  return { phone: p, waba: w, token: ctx.sealer.open(w.accessTokenSealed) };
}

/** Resolve which number to use when the agent did not say. Fails clearly when it's ambiguous. */
export async function defaultPhone(ctx: Ctx, workspaceId: string, phoneNumberId?: string) {
  if (phoneNumberId) return phoneFor(ctx, workspaceId, phoneNumberId);
  const all = await ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected")));
  if (all.length === 1) return phoneFor(ctx, workspaceId, all[0]!.metaPhoneNumberId);
  if (!all.length) throw new AppError("no_numbers", "This workspace has no WhatsApp numbers yet.", "Call onboarding_start to connect one.", 409);
  throw new AppError("ambiguous_number", "This workspace has several numbers.", `Pass phone_number_id (one of: ${all.map((p) => p.metaPhoneNumberId).join(", ")}).`);
}

// ───────────────────────────── WABAs ─────────────────────────────

export async function listWabas(ctx: Ctx, workspaceId: string) {
  const ws = await ctx.db.select().from(whatsappAccounts).where(eq(whatsappAccounts.workspaceId, workspaceId)).orderBy(desc(whatsappAccounts.createdAt));
  const pns = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.workspaceId, workspaceId));
  return ws.map((w) => ({
    waba_id: w.metaWabaId,
    name: w.name,
    business_id: w.metaBusinessId,
    status: w.status,
    review_status: w.metaReviewStatus,
    marketing_messages_api: w.marketingMessages?.status ?? "UNKNOWN",
    phone_numbers: pns.filter((p) => p.whatsappAccountId === w.id).map(publicPhone),
    connected_at: w.createdAt.toISOString(),
  }));
}

export async function getWaba(ctx: Ctx, workspaceId: string, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, workspaceId, wabaId);
  const info = await ctx.graph.getWaba(wabaId, token);
  await ctx.db.update(whatsappAccounts).set({ name: info.name ?? waba.name, metaReviewStatus: info.account_review_status, raw: info, updatedAt: ctx.now() }).where(eq(whatsappAccounts.id, waba.id));
  return { waba_id: wabaId, ...info };
}

/** A WABA and its numbers stop being ours to manage (customer disconnect, or Meta says partner removed). */
export async function markDisconnected(ctx: Ctx, whatsappAccountId: string) {
  const now = ctx.now();
  await ctx.db.update(whatsappAccounts).set({ status: "disconnected", disconnectedAt: now, updatedAt: now }).where(eq(whatsappAccounts.id, whatsappAccountId));
  await ctx.db.update(phoneNumbers).set({ status: "disconnected", disconnectedAt: now, updatedAt: now }).where(and(eq(phoneNumbers.whatsappAccountId, whatsappAccountId), eq(phoneNumbers.status, "connected")));
}

export async function disconnectWaba(ctx: Ctx, actor: Actor, wabaId: string) {
  const { waba, token } = await wabaFor(ctx, actor.workspaceId, wabaId);
  try {
    await ctx.graph.unsubscribeApp(wabaId, token);
  } catch (e) {
    if (!(e instanceof MetaApiError)) throw e; // token already revoked is fine
  }
  await markDisconnected(ctx, waba.id);
  await audit(ctx, actor.workspaceId, actorLabel(actor), "whatsapp_account.disconnected", wabaId);
  await emitEvent(ctx, { workspaceId: actor.workspaceId, type: "whatsapp_account.disconnected", metaWabaId: wabaId, data: { reason: "disconnected_by_customer" } });
  return { waba_id: wabaId, status: "disconnected" };
}

// ───────────────────────────── Phone numbers ─────────────────────────────

/** Signup can finish while Meta still has an app number off the Cloud API (status DISCONNECTED). Registering it isn't the fix. */
export const APP_NUMBER_INACTIVE = "Meta hasn't activated this WhatsApp Business app number for the API, so it can't send or receive here yet.";
export const APP_NUMBER_INACTIVE_FIX =
  "Check phone_get: if meta_status is still not CONNECTED, ask the human to open the WhatsApp Business app, go to Settings > Account > Business Platform and disconnect if it's listed there, then connect the number again with onboarding_start.";
const isNotRegistered = (e: unknown) => e instanceof MetaApiError && e.meta.code === 133010;

export const publicPhone = (p: typeof phoneNumbers.$inferSelect) => ({
  phone_number_id: p.metaPhoneNumberId,
  display_phone_number: p.displayPhoneNumber,
  verified_name: p.verifiedName,
  mode: p.mode,
  status: p.status,
  /** Meta's own status. Anything but CONNECTED means the number can't send or receive yet, even when our connection is fine. */
  meta_status: p.metaStatus,
  quality_rating: p.metaQualityRating,
  messaging_limit: p.metaMessagingLimit,
  name_status: p.metaNameStatus,
  sending_paused_reason: p.marketingPausedReason,
  registered: !!p.pinSealed || p.mode === "coexistence",
  coexistence_sync: p.coexSync ?? undefined,
  updated_at: p.updatedAt.toISOString(),
});

export async function listPhones(ctx: Ctx, workspaceId: string, opts: { refresh?: boolean } = {}) {
  if (opts.refresh) {
    const ws = await ctx.db.select().from(whatsappAccounts).where(and(eq(whatsappAccounts.workspaceId, workspaceId), eq(whatsappAccounts.status, "connected")));
    for (const w of ws) {
      const res = await ctx.graph.listPhoneNumbers(w.metaWabaId, ctx.sealer.open(w.accessTokenSealed));
      for (const pn of res.data) await upsertPhone(ctx, workspaceId, w.id, pn);
    }
  }
  const rows = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.workspaceId, workspaceId)).orderBy(desc(phoneNumbers.createdAt));
  const ws = await ctx.db.select().from(whatsappAccounts).where(eq(whatsappAccounts.workspaceId, workspaceId));
  return rows.map((p) => ({ ...publicPhone(p), waba_id: ws.find((w) => w.id === p.whatsappAccountId)?.metaWabaId }));
}

export async function getPhone(ctx: Ctx, workspaceId: string, phoneNumberId: string) {
  const { phone, waba, token } = await phoneFor(ctx, workspaceId, phoneNumberId);
  const pn = await ctx.graph.getPhoneNumber(phoneNumberId, token);
  const row = await upsertPhone(ctx, workspaceId, phone.whatsappAccountId, pn);
  return { ...publicPhone(row), waba_id: waba.metaWabaId, throughput: pn.throughput, code_verification_status: pn.code_verification_status, platform_type: pn.platform_type };
}

export async function requestCode(ctx: Ctx, actor: Actor, phoneNumberId: string, method: "SMS" | "VOICE", language = "en_US") {
  const { token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  await ctx.graph.requestCode(phoneNumberId, token, method, language);
  return { sent: true, method, next: "Ask the human for the code they received, then call phone_verify_code." };
}

export async function verifyCode(ctx: Ctx, actor: Actor, phoneNumberId: string, code: string) {
  const { token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  await ctx.graph.verifyCode(phoneNumberId, token, code.replace(/\D/g, ""));
  await audit(ctx, actor.workspaceId, actorLabel(actor), "phone.verified", phoneNumberId);
  return { verified: true, next: "Call phone_register to activate the number on Cloud API." };
}

export async function registerPhone(ctx: Ctx, actor: Actor, phoneNumberId: string, pin?: string) {
  const { phone, token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  if (phone.mode === "coexistence") {
    const inactive = !!phone.metaStatus && phone.metaStatus !== "CONNECTED";
    throw new AppError("not_applicable", "Coexistence numbers must not be registered; they stay on the WhatsApp Business app.", inactive ? `${APP_NUMBER_INACTIVE} ${APP_NUMBER_INACTIVE_FIX}` : "Nothing to do; the number is already live.");
  }
  const usePin = pin ?? (phone.pinSealed ? ctx.sealer.open(phone.pinSealed) : newOtp(6));
  if (!/^\d{6}$/.test(usePin)) throw new AppError("invalid_pin", "PIN must be 6 digits.");
  try {
    await ctx.graph.register(phoneNumberId, token, usePin);
  } catch (e) {
    if (e instanceof MetaApiError && e.meta.code === 133005) {
      throw new AppError(
        "pin_mismatch",
        "That isn't this number's two-step verification PIN.",
        "Check the PIN with whoever set it up. If nobody has it, turn off two-step verification for the number in WhatsApp Manager, then try again without a PIN.",
        400,
      );
    }
    throw e;
  }
  await ctx.db.update(phoneNumbers).set({ pinSealed: ctx.sealer.seal(usePin), updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  await audit(ctx, actor.workspaceId, actorLabel(actor), "phone.registered", phoneNumberId);
  return { registered: true, two_step_pin_set: true, note: "We store the two-step verification PIN encrypted; you can retrieve it with phone_get_pin if the human needs it." };
}

export async function revealPin(ctx: Ctx, actor: Actor, phoneNumberId: string) {
  const { phone } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  if (!phone.pinSealed) throw new AppError("no_pin", "No PIN stored for this number.", "Register the number with phone_register first.");
  await audit(ctx, actor.workspaceId, actorLabel(actor), "phone.pin_revealed", phoneNumberId);
  return { pin: ctx.sealer.open(phone.pinSealed) };
}

export async function deregisterPhone(ctx: Ctx, actor: Actor, phoneNumberId: string) {
  const { phone, token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  await ctx.graph.deregister(phoneNumberId, token);
  await ctx.db.update(phoneNumbers).set({ metaStatus: "DEREGISTERED", updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  await audit(ctx, actor.workspaceId, actorLabel(actor), "phone.deregistered", phoneNumberId);
  return { deregistered: true };
}

export async function getProfile(ctx: Ctx, workspaceId: string, phoneNumberId: string) {
  const { token } = await phoneFor(ctx, workspaceId, phoneNumberId);
  const r = await ctx.graph.getProfile(phoneNumberId, token);
  return r.data[0] ?? {};
}

export async function updateProfile(ctx: Ctx, actor: Actor, phoneNumberId: string, profile: Record<string, unknown>) {
  const { phone, token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  if (phone.mode === "coexistence") {
    throw new AppError("not_supported_in_coexistence", "Business profile edits are not available for coexistence numbers.", "Ask the human to edit the profile in the WhatsApp Business app.");
  }
  await ctx.graph.updateProfile(phoneNumberId, token, profile);
  await audit(ctx, actor.workspaceId, actorLabel(actor), "phone.profile_updated", phoneNumberId, profile);
  return getProfile(ctx, actor.workspaceId, phoneNumberId);
}

/** Coexistence: (re)request contact/history sync. Meta allows each once, within 24h of onboarding. */
export async function coexSync(ctx: Ctx, actor: Actor, phoneNumberId: string, which: Array<"contacts" | "history">) {
  const { phone, token } = await phoneFor(ctx, actor.workspaceId, phoneNumberId);
  if (phone.mode !== "coexistence") throw new AppError("not_applicable", "Only coexistence numbers have app sync.");
  const sync = { ...(phone.coexSync ?? {}) } as Record<string, any>;
  if (sync.deadline && new Date(sync.deadline) < ctx.now()) {
    throw new AppError("sync_window_closed", "The 24h sync window after onboarding has passed.", "The customer must offboard and onboard again to sync.");
  }
  for (const w of which) {
    const t = w === "contacts" ? "smb_app_state_sync" : "history";
    if (sync[t]?.status === "requested" || sync[t]?.status === "completed") continue;
    const r = await ctx.graph.smbAppData(phoneNumberId, token, t).catch((e) => {
      throw isNotRegistered(e) ? new AppError("number_not_active", APP_NUMBER_INACTIVE, APP_NUMBER_INACTIVE_FIX, 409) : e;
    });
    sync[t] = { status: "requested", request_id: r.request_id ?? null };
  }
  await ctx.db.update(phoneNumbers).set({ coexSync: sync, updatedAt: ctx.now() }).where(eq(phoneNumbers.id, phone.id));
  return sync;
}
