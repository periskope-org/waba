/**
 * Abuse controls for the hosted service. A free, agent-driven WhatsApp platform is attractive to
 * spammers, and abuse through our Tech Provider app hurts every customer on it. So:
 *
 * - Limits: messages per minute, new conversations per day (lifted for workspaces Meta already trusts),
 *   templates per day.
 * - Automatic restrictions: when an account's recipients fail, block or opt out at high rates, or
 *   Meta keeps rejecting its templates, the matching capability is restricted for 24h. Three automatic
 *   restrictions in 7 days stop all sending until an operator reviews it.
 * - Kill switches: per-account suspension and restrictions, and service-wide flags, via the admin API.
 * - Signup gates: open / invite / closed, per-IP rate limit, disposable-email block.
 *
 * Everything the agent hits comes back as an AppError with a hint, and workspace_get shows the limits,
 * today's usage and any restriction, so a well-behaved agent can pace itself.
 */
import { and, count, countDistinct, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import type { Db } from "../db/client.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import { newId, newSecret, sha256 } from "../lib/ids.js";
import { audit } from "./access.js";
import { emitEvent } from "./events.js";
import { optOutsSince } from "./compliance.js";

const { workspaces, messages, events, phoneNumbers, workspaceMembers, users, systemFlags, signupInvites, auditLog, loginCodes } = schema;

const DAY_MS = 24 * 3600_000;
export const SCOPES = ["sending", "marketing", "templates"] as const;
export type RestrictionScope = (typeof SCOPES)[number];
type Restriction = { reason: string; until: string | null; by: string; at: string };

/** Meta raises a number past TIER_250 only for verified businesses with good quality. */
// whatsapp_business_manager_messaging_limit reports TIER_2K for the first step above 250 (verified businesses);
// TIER_1K is the old messaging_limit_tier name, kept for numbers last read before Meta's change.
const TRUSTED_TIERS = ["TIER_1K", "TIER_2K", "TIER_10K", "TIER_100K", "TIER_UNLIMITED"];
/** Meta errors that mean recipients didn't want the message (or the list is bad). */
export const SPAM_SIGNAL_CODES = [131049, 131050, 131026];

/** Automatic restriction thresholds. Only evaluated once an account has a meaningful sample. */
export const HEALTH = {
  minSample: 50,
  maxSpamFailureRate: 0.25,
  maxOptOutRate: 0.05,
  maxTemplateRejectionsPerDay: 5,
  restrictHours: 24,
  escalateAfter: 3,
  escalateWindowDays: 7,
};

// ───────────────────────────── Service-wide flags ─────────────────────────────

export const FLAG_KEYS = ["sending_disabled", "signups_disabled", "onboarding_disabled"] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export type Flags = Record<FlagKey, boolean>;

const flagCache = new WeakMap<object, { at: number; flags: Flags }>();
const FLAG_TTL_MS = 5_000;

export async function getFlags(ctx: Ctx, fresh = false): Promise<Flags> {
  const hit = flagCache.get(ctx.db);
  if (!fresh && hit && Date.now() - hit.at < FLAG_TTL_MS) return hit.flags;
  const rows = await ctx.db.select().from(systemFlags);
  const flags = Object.fromEntries(FLAG_KEYS.map((k) => [k, rows.find((r) => r.key === k)?.value === true])) as Flags;
  flagCache.set(ctx.db, { at: Date.now(), flags });
  return flags;
}

export async function setFlags(ctx: Ctx, patch: Partial<Flags>, by: string) {
  for (const [key, value] of Object.entries(patch)) {
    if (!(FLAG_KEYS as readonly string[]).includes(key) || typeof value !== "boolean") continue;
    await ctx.db
      .insert(systemFlags)
      .values({ key, value, updatedAt: ctx.now() })
      .onConflictDoUpdate({ target: systemFlags.key, set: { value, updatedAt: ctx.now() } });
    ctx.log.warn({ key, value, by }, "system flag changed");
  }
  flagCache.delete(ctx.db);
  return getFlags(ctx, true);
}

// ───────────────────────────── Limits and usage ─────────────────────────────

type Account = typeof workspaces.$inferSelect;

async function trust(ctx: Ctx, acct: Account): Promise<{ trusted: boolean; why: string }> {
  const override = acct.policy?.trusted;
  if (override === true) return { trusted: true, why: "set by operator" };
  if (override === false) return { trusted: false, why: "set by operator" };
  const phones = await ctx.db
    .select({ limit: phoneNumbers.metaMessagingLimit, quality: phoneNumbers.metaQualityRating })
    .from(phoneNumbers)
    .where(eq(phoneNumbers.workspaceId, acct.id));
  if (phones.some((p) => p.quality === "RED")) return { trusted: false, why: "a number has RED quality" };
  const tiered = phones.find((p) => p.limit && TRUSTED_TIERS.includes(p.limit));
  return tiered ? { trusted: true, why: `Meta messaging limit ${tiered.limit}` } : { trusted: false, why: "no number above TIER_250 yet" };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);

export async function limitsFor(ctx: Ctx, acct: Account) {
  const t = await trust(ctx, acct);
  const p = acct.policy ?? {};
  return {
    messages_per_minute: num(p.messages_per_minute) ?? ctx.cfg.LIMIT_MESSAGES_PER_MINUTE,
    new_conversations_per_day:
      num(p.new_conversations_per_day) ?? (t.trusted ? ctx.cfg.LIMIT_NEW_CONVERSATIONS_PER_DAY_TRUSTED : ctx.cfg.LIMIT_NEW_CONVERSATIONS_PER_DAY),
    templates_per_day: num(p.templates_per_day) ?? ctx.cfg.LIMIT_TEMPLATES_PER_DAY,
    numbers: num(p.numbers) ?? ctx.cfg.MAX_NUMBERS_PER_WORKSPACE,
    trusted: t.trusted,
    trusted_reason: t.why,
  };
}

const since = (ctx: Ctx, ms: number) => new Date(ctx.now().getTime() - ms);

async function messagesLastMinute(ctx: Ctx, workspaceId: string) {
  const [r] = await ctx.db
    .select({ n: count() })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.direction, "out"), gt(messages.createdAt, since(ctx, 60_000))));
  return r?.n ?? 0;
}

/** Unique people this account started a conversation with in the last 24h (accepted by Meta). */
export async function newConversations(ctx: Ctx, workspaceId: string) {
  const [r] = await ctx.db
    .select({ n: countDistinct(sql`${messages.phoneNumberId} || ':' || ${messages.customerId}`) })
    .from(messages)
    .where(
      and(eq(messages.workspaceId, workspaceId), eq(messages.businessInitiated, true), isNotNull(messages.wamid), gt(messages.createdAt, since(ctx, DAY_MS))),
    );
  return r?.n ?? 0;
}

async function alreadyStartedToday(ctx: Ctx, workspaceId: string, phoneNumberId: string, customerId: string) {
  const r = await ctx.db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, workspaceId),
        eq(messages.phoneNumberId, phoneNumberId),
        eq(messages.customerId, customerId),
        eq(messages.businessInitiated, true),
        isNotNull(messages.wamid),
        gt(messages.createdAt, since(ctx, DAY_MS)),
      ),
    )
    .limit(1);
  return r.length > 0;
}

/** Counted from the audit log: the templates table also caches templates synced from Meta. */
async function templatesCreatedToday(ctx: Ctx, workspaceId: string) {
  const [r] = await ctx.db
    .select({ n: count() })
    .from(auditLog)
    .where(and(eq(auditLog.workspaceId, workspaceId), eq(auditLog.action, "template.created"), gt(auditLog.createdAt, since(ctx, DAY_MS))));
  return r?.n ?? 0;
}

async function health(ctx: Ctx, workspaceId: string) {
  const window = since(ctx, DAY_MS);
  const started = await newConversations(ctx, workspaceId);
  const failedRows = await ctx.db
    .select({ error: messages.error })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.direction, "out"), eq(messages.status, "failed"), isNotNull(messages.wamid), gt(messages.createdAt, window)));
  const spamFailures = failedRows.filter((r) => {
    const errs = (r.error as { errors?: { code?: number }[] } | null)?.errors ?? [];
    return errs.some((e) => SPAM_SIGNAL_CODES.includes(Number(e.code)));
  }).length;
  const optOuts = await optOutsSince(ctx, workspaceId, window);
  // Rejections Meta reported in the window (from the event stream, not the template cache).
  const [rej] = await ctx.db
    .select({ n: count() })
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), eq(events.type, "template.status_updated"), sql`${events.data} ->> 'status' = 'REJECTED'`, gt(events.createdAt, window)));
  return { new_conversations_24h: started, spam_failures_24h: spamFailures, opt_outs_24h: optOuts, template_rejections_24h: rej?.n ?? 0 };
}

// ───────────────────────────── Restrictions ─────────────────────────────

export function activeRestriction(acct: Account, scope: RestrictionScope, now: Date): Restriction | null {
  const r = acct.restrictions?.[scope];
  if (!r) return null;
  if (r.until && new Date(r.until) <= now) return null;
  return r;
}

function activeRestrictions(acct: Account, now: Date) {
  return Object.fromEntries(SCOPES.map((s) => [s, activeRestriction(acct, s, now)]).filter(([, r]) => r)) as Partial<Record<RestrictionScope, Restriction>>;
}

const SCOPE_TEXT: Record<RestrictionScope, string> = {
  sending: "All outbound messages",
  marketing: "Marketing templates",
  templates: "Creating templates",
};

/**
 * Restrict one capability. Returns false when it was already restricted (so concurrent checks
 * alert once). `hours` null = until an operator clears it.
 */
export async function restrict(
  ctx: Ctx,
  workspaceId: string,
  scope: RestrictionScope,
  reason: string,
  opts: { hours: number | null; by: string },
): Promise<boolean> {
  const now = ctx.now();
  const value: Restriction = { reason, until: opts.hours === null ? null : new Date(now.getTime() + opts.hours * 3600_000).toISOString(), by: opts.by, at: now.toISOString() };
  const isOperator = opts.by !== "system";
  const res = await ctx.db
    .update(workspaces)
    .set({ restrictions: sql`${workspaces.restrictions} || jsonb_build_object(${scope}::text, ${JSON.stringify(value)}::jsonb)` })
    .where(
      and(
        eq(workspaces.id, workspaceId),
        // System restrictions don't stack on an active one; operators always overwrite.
        isOperator
          ? sql`true`
          : sql`(${workspaces.restrictions} -> ${scope}::text IS NULL OR ((${workspaces.restrictions} -> ${scope}::text ->> 'until') IS NOT NULL AND (${workspaces.restrictions} -> ${scope}::text ->> 'until')::timestamptz <= ${now.toISOString()}::timestamptz))`,
      ),
    )
    .returning({ id: workspaces.id, name: workspaces.name });
  if (!res.length) return false;
  await audit(ctx, workspaceId, opts.by, "safety.restricted", scope, { reason, until: value.until });
  await emitEvent(ctx, {
    workspaceId,
    type: "workspace.restricted",
    data: { scope, what: SCOPE_TEXT[scope], reason, until: value.until, by: isOperator ? "operator" : "automatic" },
    dedupeKey: `restrict:${scope}:${value.at}`,
  });
  ctx.log.warn({ workspaceId, scope, reason, until: value.until, by: opts.by }, "account restricted");
  if (!isOperator && ctx.cfg.OPERATOR_EMAIL) {
    const a = res[0]!;
    await ctx.mailer
      .send(
        ctx.cfg.OPERATOR_EMAIL,
        `[${ctx.cfg.SERVICE_NAME}] ${a.name} restricted: ${scope}`,
        `Workspace ${a.id} (${a.name}, owner ${await ownerEmail(ctx, a.id)}) was restricted automatically.\n\nScope: ${SCOPE_TEXT[scope]}\nReason: ${reason}\nUntil: ${value.until ?? "an operator clears it"}\n\nReview: GET /admin/accounts/${a.id}`,
      )
      .catch((e) => ctx.log.error({ err: e }, "operator alert email failed"));
  }
  return true;
}

export async function clearRestriction(ctx: Ctx, workspaceId: string, scope: RestrictionScope, by: string) {
  await ctx.db.update(workspaces).set({ restrictions: sql`${workspaces.restrictions} - ${scope}::text` }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, by, "safety.cleared", scope);
}

/**
 * Re-check an account's recent behaviour and restrict what is going wrong. Called after the
 * signals that can trip it: failed deliveries, opt-outs, template rejections.
 */
export async function evaluateHealth(ctx: Ctx, workspaceId: string) {
  const h = await health(ctx, workspaceId);
  const tripped: RestrictionScope[] = [];
  if (h.new_conversations_24h >= HEALTH.minSample) {
    const failRate = h.spam_failures_24h / h.new_conversations_24h;
    const optOutRate = h.opt_outs_24h / h.new_conversations_24h;
    if (failRate > HEALTH.maxSpamFailureRate) {
      const why = `${Math.round(failRate * 100)}% of the ${h.new_conversations_24h} people messaged in the last 24h could not be reached or had stopped marketing (Meta errors ${SPAM_SIGNAL_CODES.join("/")}). This usually means a purchased or stale list.`;
      if (await restrict(ctx, workspaceId, "marketing", why, { hours: HEALTH.restrictHours, by: "system" })) tripped.push("marketing");
    } else if (optOutRate > HEALTH.maxOptOutRate) {
      const why = `${h.opt_outs_24h} of ${h.new_conversations_24h} people messaged in the last 24h opted out (${Math.round(optOutRate * 100)}%). Recipients are not expecting these messages.`;
      if (await restrict(ctx, workspaceId, "marketing", why, { hours: HEALTH.restrictHours, by: "system" })) tripped.push("marketing");
    }
  }
  if (h.template_rejections_24h >= HEALTH.maxTemplateRejectionsPerDay) {
    const why = `Meta rejected ${h.template_rejections_24h} templates in the last 24h. Use template_validate before submitting, and fix the rejection reasons.`;
    if (await restrict(ctx, workspaceId, "templates", why, { hours: HEALTH.restrictHours, by: "system" })) tripped.push("templates");
  }
  if (tripped.length) {
    const [r] = await ctx.db
      .select({ n: count() })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.workspaceId, workspaceId),
          eq(auditLog.action, "safety.restricted"),
          eq(auditLog.actor, "system"),
          gt(auditLog.createdAt, since(ctx, HEALTH.escalateWindowDays * DAY_MS)),
        ),
      );
    if ((r?.n ?? 0) >= HEALTH.escalateAfter) {
      await restrict(ctx, workspaceId, "sending", `Restricted automatically ${r!.n} times in ${HEALTH.escalateWindowDays} days. Sending is stopped until our team reviews the account.`, {
        hours: null,
        by: "system",
      });
    }
  }
  return { ...h, tripped };
}

// ───────────────────────────── Enforcement ─────────────────────────────

async function accountOf(ctx: Ctx, workspaceId: string) {
  const a = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) });
  if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
  return a;
}

const restrictedError = (code: string, r: Restriction, what: string) =>
  new AppError(
    code,
    `${what} is restricted on this account: ${r.reason}`,
    r.until
      ? `This lifts automatically at ${r.until}. Do not retry before then; workspace_get shows the current state.`
      : "This needs a review by the service operator. Tell the human; do not retry.",
    403,
    { until: r.until },
  );

/** Called by sendMessage before anything reaches Meta. */
export async function checkSend(
  ctx: Ctx,
  workspaceId: string,
  m: { phone: { id: string }; customerId: string; marketing: boolean; businessInitiated: boolean },
) {
  if ((await getFlags(ctx)).sending_disabled) {
    throw new AppError("service_paused", "Sending is paused across the service right now.", "This is temporary. Try again later; nothing was sent.", 503);
  }
  const acct = await accountOf(ctx, workspaceId);
  const now = ctx.now();
  const all = activeRestriction(acct, "sending", now);
  if (all) throw restrictedError("sending_restricted", all, "Sending");
  if (m.marketing) {
    const mk = activeRestriction(acct, "marketing", now);
    if (mk) throw restrictedError("marketing_restricted", mk, "Marketing");
  }
  const limits = await limitsFor(ctx, acct);
  if ((await messagesLastMinute(ctx, workspaceId)) >= limits.messages_per_minute) {
    throw new AppError("rate_limited", `This account can send ${limits.messages_per_minute} messages per minute.`, "Wait a minute and continue; pace large sends evenly.", 429, {
      retry_after_seconds: 60,
    });
  }
  if (m.businessInitiated && !(await alreadyStartedToday(ctx, workspaceId, m.phone.id, m.customerId))) {
    const used = await newConversations(ctx, workspaceId);
    if (used >= limits.new_conversations_per_day) {
      throw new AppError(
        "daily_limit_reached",
        `This account has started conversations with ${used} people in the last 24h; the limit is ${limits.new_conversations_per_day}.`,
        limits.trusted
          ? "Continue tomorrow. Replies from customers and messages to people who wrote in the last 24h are not limited."
          : "Continue tomorrow. The limit rises once Meta raises one of your numbers above 250 conversations a day (business verification plus good quality). Replies within 24h are not limited.",
        429,
        { limit: limits.new_conversations_per_day, used },
      );
    }
  }
}

export async function checkTemplateCreate(ctx: Ctx, workspaceId: string) {
  const acct = await accountOf(ctx, workspaceId);
  const r = activeRestriction(acct, "templates", ctx.now());
  if (r) throw restrictedError("templates_restricted", r, "Creating templates");
  const limits = await limitsFor(ctx, acct);
  const used = await templatesCreatedToday(ctx, workspaceId);
  if (used >= limits.templates_per_day) {
    throw new AppError("daily_limit_reached", `This account created ${used} templates in the last 24h; the limit is ${limits.templates_per_day}.`, "Continue tomorrow, or edit an existing template instead.", 429, {
      limit: limits.templates_per_day,
      used,
    });
  }
}

export async function checkOnboarding(ctx: Ctx) {
  if ((await getFlags(ctx)).onboarding_disabled) {
    throw new AppError("service_paused", "Connecting new numbers is paused right now.", "This is temporary. Try again later.", 503);
  }
}

/** What workspace_get shows the agent, and what the admin API shows the operator. */
export async function safetySummary(ctx: Ctx, workspaceId: string) {
  const acct = await accountOf(ctx, workspaceId);
  const limits = await limitsFor(ctx, acct);
  const h = await health(ctx, workspaceId);
  return {
    limits,
    usage: { messages_last_minute: await messagesLastMinute(ctx, workspaceId), templates_created_24h: await templatesCreatedToday(ctx, workspaceId), ...h },
    restrictions: activeRestrictions(acct, ctx.now()),
  };
}

// ───────────────────────────── Suspension ─────────────────────────────

export async function suspendAccount(ctx: Ctx, workspaceId: string, reason: string, by: string) {
  await accountOf(ctx, workspaceId);
  await ctx.db.update(workspaces).set({ status: "suspended", suspendedReason: reason }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, by, "account.suspended", workspaceId, { reason });
  ctx.log.warn({ workspaceId, reason, by }, "account suspended");
}

export async function unsuspendAccount(ctx: Ctx, workspaceId: string, by: string) {
  await accountOf(ctx, workspaceId);
  await ctx.db.update(workspaces).set({ status: "active", suspendedReason: null }).where(eq(workspaces.id, workspaceId));
  await audit(ctx, workspaceId, by, "account.unsuspended", workspaceId);
}

// ───────────────────────────── Signup ─────────────────────────────

/** Common throwaway-inbox domains. Not exhaustive; it raises the cost of mass signups. */
const DISPOSABLE = new Set([
  "guerrillamail.com", "guerrillamail.info", "guerrillamail.biz", "guerrillamail.de", "guerrillamail.net", "guerrillamail.org",
  "guerrillamailblock.com", "grr.la", "pokemail.net", "spam4.me", "sharklasers.com", "mailinator.com", "10minutemail.com", "tempmail.com", "temp-mail.org",
  "yopmail.com", "trashmail.com", "getnada.com", "maildrop.cc", "dispostable.com", "throwawaymail.com", "fakeinbox.com", "mintemail.com",
  "mohmal.com", "emailondeck.com", "tempail.com", "moakt.com", "spamgourmet.com", "mailnesia.com", "burnermail.io", "tempr.email",
  "10mail.info", "pickmail.org", "emlpro.com",
]);

const hashInvite = (code: string) => sha256(`invite:${code.trim()}`);

/** Gate for a code request. `isNew` = no account exists for this email yet. */
/** The owner's email, for operator alerts and the admin API. */
export async function ownerEmail(ctx: Ctx, workspaceId: string) {
  const [r] = await ctx.db
    .select({ email: users.email })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, "owner")));
  return r?.email ?? null;
}

export async function checkSignup(ctx: Ctx, s: { email: string; isNew: boolean; ip?: string; inviteCode?: string }) {
  if (s.ip) {
    const [r] = await ctx.db
      .select({ n: count() })
      .from(loginCodes)
      .where(and(sql`${loginCodes.meta} ->> 'ip' = ${s.ip}`, gt(loginCodes.createdAt, since(ctx, 3600_000))));
    if ((r?.n ?? 0) >= ctx.cfg.LIMIT_SIGNUPS_PER_IP_PER_HOUR) {
      throw new AppError("rate_limited", "Too many sign-in codes requested from this network.", "Wait an hour, then try again.", 429);
    }
  }
  if (!s.isNew) return;
  const domain = s.email.split("@")[1] ?? "";
  if (DISPOSABLE.has(domain)) throw new AppError("email_not_allowed", "Disposable email addresses can't create workspaces.", "Use a work email address.", 400);
  if (ctx.cfg.SIGNUP_MODE === "closed" || (await getFlags(ctx)).signups_disabled) {
    throw new AppError("signups_closed", "New workspaces are not being accepted right now.", "Existing workspaces can still sign in.", 403);
  }
  if (ctx.cfg.SIGNUP_MODE === "invite") {
    if (!s.inviteCode) throw new AppError("invite_required", "New workspaces need an invite code.", "Ask the human for their invite code and pass it as invite_code.", 403);
    await findInvite(ctx, s.inviteCode);
  }
}

async function findInvite(ctx: Ctx, code: string, db: Db = ctx.db) {
  const inv = await db.query.signupInvites.findFirst({ where: eq(signupInvites.codeHash, hashInvite(code)) });
  if (!inv || inv.usedAt || (inv.expiresAt && inv.expiresAt <= ctx.now())) {
    throw new AppError("invite_invalid", "That invite code is not valid or was already used.", "Check the code with the human.", 403);
  }
  return inv;
}

/** Mark an invite used by a new account. Atomic, so one code makes one account. */
export async function consumeInvite(ctx: Ctx, code: string, workspaceId: string, db: Db = ctx.db) {
  const inv = await findInvite(ctx, code, db);
  const res = await db
    .update(signupInvites)
    .set({ usedAt: ctx.now(), usedByWorkspaceId: workspaceId })
    .where(and(eq(signupInvites.id, inv.id), sql`${signupInvites.usedAt} IS NULL`))
    .returning({ id: signupInvites.id });
  if (!res.length) throw new AppError("invite_invalid", "That invite code was already used.", "Check the code with the human.", 403);
}

export async function createInvites(ctx: Ctx, n: number, opts: { note?: string; days?: number } = {}) {
  const out: string[] = [];
  for (let i = 0; i < Math.min(Math.max(n, 1), 100); i++) {
    const code = newSecret("inv").slice(0, 20);
    await ctx.db.insert(signupInvites).values({
      id: newId("inv"),
      codeHash: hashInvite(code),
      note: opts.note,
      expiresAt: opts.days ? new Date(ctx.now().getTime() + opts.days * DAY_MS) : null,
    });
    out.push(code);
  }
  return out;
}

// ───────────────────────────── Operator view ─────────────────────────────

/** Accounts that need a look: restricted now, or with a RED number. */
export async function portfolio(ctx: Ctx) {
  const now = ctx.now();
  const restricted = (await ctx.db.select().from(workspaces).where(sql`${workspaces.restrictions} <> '{}'::jsonb OR ${workspaces.status} = 'suspended'`))
    .map((a) => ({ id: a.id, name: a.name, status: a.status, suspended_reason: a.suspendedReason, restrictions: activeRestrictions(a, now) }))
    .filter((a) => a.status === "suspended" || Object.keys(a.restrictions).length);
  const red = await ctx.db
    .select({ workspaceId: phoneNumbers.workspaceId, phoneNumberId: phoneNumbers.metaPhoneNumberId, display: phoneNumbers.displayPhoneNumber, quality: phoneNumbers.metaQualityRating })
    .from(phoneNumbers)
    .where(inArray(phoneNumbers.metaQualityRating, ["RED", "YELLOW"]));
  const [total] = await ctx.db.select({ n: count() }).from(workspaces);
  return { accounts_total: total?.n ?? 0, needs_attention: restricted, numbers_low_quality: red, flags: await getFlags(ctx, true) };
}
