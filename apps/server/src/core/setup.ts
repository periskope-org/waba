/**
 * Guided setup. setup_status works out, from real data, which step comes next, who has to do it
 * (the agent, the human, or Meta), and how. The agent follows `next` until everything is done;
 * the human only ever gets the steps an agent cannot do (Facebook login, payment, verification).
 *
 * Steps are derived, not stored: if a number disconnects or a template is rejected, the checklist
 * goes back to "todo" by itself. Only things we cannot observe (a payment method, a profile the
 * human set in the app) can be confirmed or skipped by hand, and that is recorded in workspaces.setup.
 */
import { and, count, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import type { SetupState } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { audit } from "./access.js";
import { APP_NUMBER_INACTIVE_FIX } from "./waba.js";

const { workspaces, whatsappAccounts, phoneNumbers, onboardingSessions, webhookEndpoints, apiRequests, auditLog, templates, consents, suppressions, messages } = schema;

export type SetupProfile = NonNullable<SetupState["profile"]>;
export type StepId =
  | "profile"
  | "connect_whatsapp"
  | "number_ready"
  | "receive_events"
  | "business_profile"
  | "payment_method"
  | "business_verification"
  | "display_name"
  | "contacts"
  | "templates"
  | "test_message";
export type StepStatus = "done" | "todo" | "waiting" | "skipped" | "not_needed";
type Who = "agent" | "human" | "meta";

export interface Step {
  id: StepId;
  title: string;
  who: Who;
  status: StepStatus;
  required: boolean;
  /** Why this step matters, in a sentence the agent can repeat to the human. */
  why: string;
  /** What to do now: tool calls for the agent, or exact words to tell the human. */
  how?: string;
  detail?: Record<string, unknown>;
}

/** Steps a person can mark done/skipped by hand: the ones we can't observe through the API. */
export const CONFIRMABLE: StepId[] = ["business_profile", "payment_method", "business_verification", "contacts", "receive_events", "test_message"];

export const USE_CASES = ["support", "notifications", "marketing", "sales", "other"] as const;
export const NUMBER_SITUATIONS = ["new_number", "on_business_app", "on_personal_app", "on_other_provider"] as const;

const WA_MANAGER = "https://business.facebook.com/wa/manage/home/";
const SECURITY_CENTER = "https://business.facebook.com/settings/security";

export async function getSetup(ctx: Ctx, workspaceId: string): Promise<SetupState> {
  const a = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId), columns: { setup: true } });
  if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
  return a.setup ?? {};
}

export async function setProfile(ctx: Ctx, workspaceId: string, by: string, patch: SetupProfile) {
  const cur = await getSetup(ctx, workspaceId);
  const profile = { ...cur.profile, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== "")) } as SetupProfile;
  if (profile.test_wa_id) profile.test_wa_id = profile.test_wa_id.replace(/[^\d]/g, "");
  await ctx.db.update(workspaces).set({ setup: { ...cur, profile } }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, by, "setup.profile_updated", undefined, { fields: Object.keys(patch) });
  return setupStatus(ctx, workspaceId);
}

export async function confirmStep(ctx: Ctx, workspaceId: string, by: string, step: StepId, status: "done" | "skipped" | "reset", note?: string) {
  if (!CONFIRMABLE.includes(step)) {
    throw new AppError(
      "not_confirmable",
      `'${step}' is checked automatically from WhatsApp data and can't be marked by hand.`,
      `Steps you can confirm or skip: ${CONFIRMABLE.join(", ")}. Call setup_status to see what's missing for '${step}'.`,
    );
  }
  const cur = await getSetup(ctx, workspaceId);
  const steps = { ...cur.steps };
  if (status === "reset") delete steps[step];
  else steps[step] = { status, at: ctx.now().toISOString(), by, ...(note ? { note } : {}) };
  await ctx.db.update(workspaces).set({ setup: { ...cur, steps } }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, by, `setup.step_${status}`, step, note ? { note } : {});
  return setupStatus(ctx, workspaceId);
}

const sendsFirst = (p: SetupProfile) => (p.use_cases ?? []).some((u) => u === "notifications" || u === "marketing" || u === "sales");

function modeAdvice(p: SetupProfile): { mode?: "cloud_api" | "coexistence"; say: string } {
  switch (p.number_situation) {
    case "on_business_app":
      return {
        mode: "coexistence",
        say: "Use mode=coexistence: they keep the WhatsApp Business app on their phone, and the last 6 months of chats and contacts are copied in. They must open the app at least every 14 days.",
      };
    case "new_number":
      return { mode: "cloud_api", say: "Use mode=cloud_api. The number must be able to receive an SMS or voice call for the verification code, and must not be on WhatsApp now." };
    case "on_personal_app":
      return {
        mode: "cloud_api",
        say: "This number is on personal WhatsApp. Either they first move it to the WhatsApp Business app (then use coexistence and keep their chats), or delete the personal WhatsApp account on that number (chats are lost unless backed up) and use cloud_api. Ask which they prefer; don't decide for them.",
      };
    case "on_other_provider":
      return {
        mode: "cloud_api",
        say: "The number is on another API provider. Ask them to turn off two-step verification for it at that provider first; then onboarding with mode=cloud_api migrates it. Their templates and quality rating stay with the WhatsApp Business Account if they reuse it.",
      };
    default:
      return { say: "Ask the human whether this number is new, on the WhatsApp Business app, on personal WhatsApp, or with another provider (setup_profile_set number_situation), then pick the mode." };
  }
}

export async function setupStatus(ctx: Ctx, workspaceId: string) {
  const setup = await getSetup(ctx, workspaceId);
  const p = setup.profile ?? {};
  const manual = setup.steps ?? {};
  const now = ctx.now();
  const weekAgo = new Date(now.getTime() - 7 * 86400_000);

  const ws = await ctx.db.select().from(whatsappAccounts).where(and(eq(whatsappAccounts.workspaceId, workspaceId), eq(whatsappAccounts.status, "connected")));
  const phones = ws.length
    ? await ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), inArray(phoneNumbers.whatsappAccountId, ws.map((w) => w.id)), eq(phoneNumbers.status, "connected")))
    : [];
  const openOnboarding = await ctx.db.query.onboardingSessions.findFirst({
    where: and(eq(onboardingSessions.workspaceId, workspaceId), inArray(onboardingSessions.status, ["pending", "in_progress"]), gt(onboardingSessions.expiresAt, now)),
  });
  const [hooks] = await ctx.db
    .select({ n: count() })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), isNull(webhookEndpoints.deletedAt), eq(webhookEndpoints.status, "active")));
  const [polls] = await ctx.db
    .select({ n: count() })
    .from(apiRequests)
    .where(and(eq(apiRequests.workspaceId, workspaceId), eq(apiRequests.operation, "events_poll"), eq(apiRequests.ok, true), gt(apiRequests.createdAt, weekAgo)));
  const [profileSet] = await ctx.db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.workspaceId, workspaceId), eq(auditLog.action, "phone.profile_updated")));
  const tpl = await ctx.db.select({ status: templates.metaStatus, n: count() }).from(templates).where(eq(templates.workspaceId, workspaceId)).groupBy(templates.metaStatus);
  const tplN = (s: string) => tpl.find((x) => x.status === s)?.n ?? 0;
  const [optIns] = await ctx.db.select({ n: count() }).from(consents).where(and(eq(consents.workspaceId, workspaceId), isNull(consents.withdrawnAt)));
  const [dnc] = await ctx.db.select({ n: count() }).from(suppressions).where(and(eq(suppressions.workspaceId, workspaceId), isNull(suppressions.liftedAt)));
  const [billable] = await ctx.db
    .select({ n: count() })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.direction, "out"), inArray(messages.status, ["delivered", "read"]), eq(messages.billable, true)));
  const delivered = await ctx.db
    .select({ waId: messages.address })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.direction, "out"), inArray(messages.status, ["delivered", "read"])))
    .limit(200);

  const steps: Step[] = [];
  const withManual = (s: Step): Step => {
    const m = manual[s.id];
    if (s.status !== "done" && m) return { ...s, status: m.status, detail: { ...s.detail, marked_by: m.by, marked_at: m.at, ...(m.note ? { note: m.note } : {}) } };
    return s;
  };
  const outbound = sendsFirst(p);

  // 1. Setup interview
  const missing = [!p.use_cases?.length && "use_cases", !p.number_situation && "number_situation", !p.country && "country"].filter(Boolean) as string[];
  steps.push({
    id: "profile",
    title: "Learn what the business needs",
    who: "agent",
    status: missing.length ? "todo" : "done",
    required: true,
    why: "The answers decide how the number is connected, which templates to draft and which rules apply.",
    how: missing.length
      ? `Ask the human, conversationally: what they'll use WhatsApp for (support, notifications like order updates, marketing, sales), which phone number and whether it's new / on the WhatsApp Business app / on personal WhatsApp / with another provider, which country their customers are in, their business name and website, and where their customer list and marketing consent come from. Save with setup_profile_set. Missing: ${missing.join(", ")}.`
      : undefined,
    detail: { profile: p },
  });

  // 2. Facebook login + number (human)
  const advice = modeAdvice(p);
  steps.push({
    id: "connect_whatsapp",
    title: "Connect a WhatsApp number through Meta",
    who: "human",
    status: phones.length ? "done" : openOnboarding ? "waiting" : "todo",
    required: true,
    why: "Meta requires the business owner to log into Facebook and approve access themselves. No one can do this for them.",
    how: phones.length
      ? undefined
      : openOnboarding
        ? "The human has a signup link open. Poll onboarding_status every 15-30s; if they're stuck, ask which screen they're on and explain it. If the link expired, call onboarding_start again."
        : `${advice.say} Call onboarding_start${advice.mode ? ` with mode=${advice.mode}` : ""} and give the human the link. Tell them: they'll log into Facebook, choose or create their business portfolio and WhatsApp Business Account, then add and verify the number. Never ask for their Facebook password.`,
    detail: { numbers: phones.length, recommended_mode: advice.mode ?? null, ...(openOnboarding ? { onboarding_id: openOnboarding.id, onboarding_status: openOnboarding.status } : {}) },
  });

  // 3. Number registered and connected
  const notReady = phones.filter((ph) => ph.metaStatus && ph.metaStatus !== "CONNECTED");
  steps.push({
    id: "number_ready",
    title: "Numbers registered and able to send",
    who: "agent",
    status: !phones.length ? "todo" : notReady.length ? "todo" : "done",
    required: true,
    why: "A number must be registered with the Cloud API before it can send or receive.",
    how: notReady.length
      ? `Not connected: ${notReady.map((ph) => `${ph.displayPhoneNumber ?? ph.metaPhoneNumberId} (${ph.mode}, Meta status ${ph.metaStatus})`).join(", ")}. Call phone_get for each to refresh it.${
          notReady.some((ph) => ph.mode !== "coexistence") ? " For cloud_api numbers run phone_register. If it says the number needs verifying, use phone_request_code then phone_verify_code with the code the human receives." : ""
        }${notReady.some((ph) => ph.mode === "coexistence") ? ` For coexistence numbers: ${APP_NUMBER_INACTIVE_FIX}` : ""}`
      : phones.length
        ? undefined
        : "Waits for connect_whatsapp.",
    detail: { numbers: phones.map((ph) => ({ phone_number_id: ph.metaPhoneNumberId, display: ph.displayPhoneNumber, mode: ph.mode, status: ph.status, meta_status: ph.metaStatus })) },
  });

  // 4. Receiving
  steps.push(
    withManual({
      id: "receive_events",
      title: "Receive replies and delivery updates",
      who: "agent",
      status: (hooks?.n ?? 0) > 0 || (polls?.n ?? 0) > 0 ? "done" : "todo",
      required: true,
      why: "Without this, customer replies and STOP requests go unseen.",
      how: "If the business has a server, register it with webhook_create (verify signatures; see waba://guide). Otherwise read events with events_poll on a schedule and keep the cursor.",
    }),
  );

  // 5. Business profile
  steps.push(
    withManual({
      id: "business_profile",
      title: "Business profile (about, description, website, picture)",
      who: "agent",
      status: (profileSet?.n ?? 0) > 0 ? "done" : "todo",
      required: false,
      why: "Customers see it when they tap the business name; a complete profile builds trust and helps quality.",
      how:
        phones.some((ph) => ph.mode === "coexistence")
          ? "Coexistence numbers keep the profile from the WhatsApp Business app; the API can't edit it. Ask the human to check it in the app, then setup_step_confirm business_profile."
          : `Draft an about line and description from what you know${p.website ? ` (${p.website})` : ""}, show the human, then profile_update.`,
    }),
  );

  // 6. Payment method (human, in WhatsApp Manager)
  steps.push(
    withManual({
      id: "payment_method",
      title: "Add a payment method in WhatsApp Manager",
      who: "human",
      status: (billable?.n ?? 0) > 0 ? "done" : outbound ? "todo" : "not_needed",
      required: outbound,
      why: "Meta bills the business directly for templates (marketing, utility outside a customer's 24h window, authentication). waba.cloud never handles payment. Replies inside 24h are free.",
      how: `Tell the human: open ${WA_MANAGER}, choose the WhatsApp Business Account, go to Payment methods / Billing and add a card. Then call setup_step_confirm payment_method.`,
    }),
  );

  // 7. Business verification (human, Meta review)
  const verif = ws.map((w) => (w.raw as { business_verification_status?: string }).business_verification_status).filter(Boolean);
  const verified = verif.includes("verified");
  steps.push(
    withManual({
      id: "business_verification",
      title: "Verify the business with Meta",
      who: "human",
      status: verified ? "done" : verif.some((v) => v === "pending" || v === "pending_submission" || v === "pending_need_more_info") ? "waiting" : "todo",
      required: false,
      why: "Unverified businesses can start conversations with only a limited number of people a day. Verification is the main way to raise that limit, along with good quality.",
      how: `Tell the human: in ${SECURITY_CENTER}, start Business verification and upload a business document (registration certificate, utility bill or tax document with the legal name and address). Meta usually answers within a few working days. Skip if they only reply to customers.`,
      detail: { status: verif[0] ?? "unknown" },
    }),
  );

  // 8. Display name (Meta review)
  const names = phones.map((ph) => ({ phone_number_id: ph.metaPhoneNumberId, name: ph.verifiedName, status: ph.metaNameStatus }));
  const declined = names.filter((n) => n.status === "DECLINED");
  const pendingName = names.filter((n) => n.status && n.status !== "APPROVED" && n.status !== "AVAILABLE_WITHOUT_REVIEW" && n.status !== "DECLINED");
  steps.push({
    id: "display_name",
    title: "Display name approved",
    who: "meta",
    status: !phones.length ? "todo" : declined.length ? "todo" : pendingName.length ? "waiting" : "done",
    required: false,
    why: "Until the name is approved, sending limits stay low and customers may see the number instead of the name.",
    how: declined.length
      ? "Meta declined the display name. It must match the business (as on its website or documents). Ask the human for a compliant name and change it in WhatsApp Manager → Phone numbers → Settings."
      : pendingName.length
        ? "Meta is reviewing the name (usually 1-2 days). Nothing to do; a phone_number.name_updated event arrives when it's done."
        : undefined,
    detail: { names },
  });

  // 9. Contacts and consent
  steps.push(
    withManual({
      id: "contacts",
      title: "Import opt-ins and the do-not-contact list",
      who: "agent",
      status: !outbound ? "not_needed" : (optIns?.n ?? 0) > 0 || (dnc?.n ?? 0) > 0 ? "done" : "todo",
      required: (p.use_cases ?? []).includes("marketing"),
      why: "Marketing needs a recorded opt-in for each person, and people who asked not to be contacted must never get messages. Messaging people who didn't ask is the fastest way to get a number blocked.",
      how: `Ask the human where their customer list and consent records live${p.contacts_source ? ` (they said: ${p.contacts_source})` : ""}. Import consented people with contact_import_opt_ins (with the source of consent), and any unsubscribe or do-not-contact list with suppression_add. Don't import people without consent for marketing.`,
      detail: { opt_ins: optIns?.n ?? 0, do_not_contact: dnc?.n ?? 0 },
    }),
  );

  // 10. Templates
  steps.push({
    id: "templates",
    title: "First templates approved",
    who: "agent",
    status: !outbound ? "not_needed" : tplN("APPROVED") > 0 ? "done" : tplN("PENDING") > 0 ? "waiting" : "todo",
    required: outbound,
    why: "Messages the business starts (outside a customer's 24h window) must use templates Meta approved.",
    how:
      tplN("APPROVED") > 0
        ? undefined
        : tplN("PENDING") > 0
          ? "Templates are in review (minutes to 24h). Wait for template.status_updated events; fix and resubmit any that are rejected."
          : `Draft 1-3 templates for their use cases (${(p.use_cases ?? []).join(", ") || "ask first"}): e.g. order update or appointment reminder (UTILITY), a welcome offer (MARKETING). Show the human the wording, run template_validate, then template_create.`,
    detail: { approved: tplN("APPROVED"), pending: tplN("PENDING"), rejected: tplN("REJECTED") },
  });

  // 11. Test message
  const tested = p.test_wa_id ? delivered.some((d) => d.waId === p.test_wa_id) : delivered.length > 0;
  steps.push(
    withManual({
      id: "test_message",
      title: "Send a test and see it arrive",
      who: "agent",
      status: tested ? "done" : "todo",
      required: true,
      why: "Setup isn't done until the human has seen a real message arrive on their own phone.",
      how: p.test_wa_id
        ? `Ask the human to send "hi" to the business number from ${p.test_wa_id}, then reply with message_send (free-form is allowed for 24h after they write). Check message.delivered.`
        : "Ask the human for their personal WhatsApp number (setup_profile_set test_wa_id), ask them to send \"hi\" to the business number, then reply with message_send.",
    }),
  );

  const open = steps.filter((s) => s.status === "todo" || s.status === "waiting");
  const next = open.find((s) => s.status === "todo" && s.required) ?? open.find((s) => s.status === "todo") ?? open[0] ?? null;
  const human = open.filter((s) => s.who === "human");
  const requiredOpen = open.filter((s) => s.required);
  return {
    complete: requiredOpen.length === 0,
    progress: `${steps.filter((s) => s.status === "done" || s.status === "skipped" || s.status === "not_needed").length}/${steps.length}`,
    next: next ? { step: next.id, who: next.who, title: next.title, how: next.how ?? null } : null,
    waiting_on_human: human.map((s) => s.title),
    steps,
    note: requiredOpen.length
      ? "Work through `next`. Do the agent steps yourself; for human steps, give the exact instructions in `how` and wait. Human steps can run in parallel with agent steps."
      : "Setup is complete. Optional steps left: " + (open.map((s) => s.id).join(", ") || "none") + ".",
  };
}

export type SetupStatus = Awaited<ReturnType<typeof setupStatus>>;
