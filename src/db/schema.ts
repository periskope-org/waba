import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  timestamp,
  integer,
  jsonb,
  bigserial,
  bigint,
  boolean,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

// ───────────────────────────── Accounts & auth ─────────────────────────────

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  /** Per-account sending policy overrides (daily cap, require_opt_in_for_marketing, …). */
  policy: jsonb("policy").$type<Record<string, unknown>>().notNull().default({}),
  /** Why the account was suspended (status = suspended). Shown to the operator, not the agent. */
  suspendedReason: text("suspended_reason"),
  /**
   * Active restrictions, set automatically by the safety checks or by an operator.
   * scope: sending (all outbound), marketing (marketing templates), templates (creating templates).
   * `until` null = until an operator clears it.
   */
  restrictions: jsonb("restrictions").$type<Partial<Record<"sending" | "marketing" | "templates", { reason: string; until: string | null; by: string; at: string }>>>().notNull().default({}),
  /** Guided setup: the answers from the setup interview and steps the human confirmed or skipped. See core/setup.ts. */
  setup: jsonb("setup").$type<SetupState>().notNull().default({}),
  createdAt: createdAt(),
});

export interface SetupState {
  profile?: {
    business_name?: string;
    website?: string;
    industry?: string;
    country?: string;
    use_cases?: Array<"support" | "notifications" | "marketing" | "sales" | "other">;
    number_situation?: "new_number" | "on_business_app" | "on_personal_app" | "on_other_provider";
    contacts_source?: string;
    test_wa_id?: string;
  };
  steps?: Record<string, { status: "done" | "skipped"; at: string; by: string; note?: string }>;
}

/** Invite codes for SIGNUP_MODE=invite. */
export const invites = pgTable("invites", {
  id: text("id").primaryKey(),
  codeHash: text("code_hash").notNull().unique(),
  note: text("note"),
  usedByAccountId: text("used_by_account_id"),
  usedAt: ts("used_at"),
  expiresAt: ts("expires_at"),
  createdAt: createdAt(),
});

/** Service-wide switches (kill switches) the operator flips at runtime. */
export const systemFlags = pgTable("system_flags", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** One-time email codes for signup and login (agents trigger them; the human reads the email). */
export const emailChallenges = pgTable("email_challenges", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  purpose: text("purpose", { enum: ["signup", "login"] }).notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  expiresAt: ts("expires_at").notNull(),
  consumedAt: ts("consumed_at"),
  createdAt: createdAt(),
});

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    name: text("name").notNull(),
    /** First chars of the key, shown to humans so they can tell keys apart. */
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull().unique(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    lastUsedAt: ts("last_used_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("api_keys_account_idx").on(t.accountId)],
);

export const oauthClients = pgTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  /** Full RFC 7591 client information (or a cached CIMD document). */
  info: jsonb("info").$type<Record<string, unknown>>().notNull(),
  source: text("source", { enum: ["dcr", "cimd"] }).notNull(),
  fetchedAt: ts("fetched_at"),
  createdAt: createdAt(),
});

/** An in-flight /authorize request, while the human signs in on our pages. */
export const oauthRequests = pgTable("oauth_requests", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull(),
  params: jsonb("params").$type<{
    redirectUri: string;
    codeChallenge: string;
    state?: string;
    scopes?: string[];
    resource?: string;
  }>().notNull(),
  email: text("email"),
  accountId: text("account_id"),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  accountId: text("account_id").notNull().references(() => accounts.id),
  codeChallenge: text("code_challenge").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  scopes: text("scopes").array().notNull(),
  resource: text("resource"),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
});

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    clientId: text("client_id").notNull(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    scopes: text("scopes").array().notNull(),
    resource: text("resource"),
    /** Refresh-token family, so reuse of a rotated refresh token revokes the whole family. */
    familyId: text("family_id").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_tokens_family_idx").on(t.familyId)],
);

// ───────────────────────────── WhatsApp assets ─────────────────────────────

export const onboardingSessions = pgTable(
  "onboarding_sessions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    /** sha256 of the token embedded in the hosted onboarding link. */
    tokenHash: text("token_hash").notNull().unique(),
    mode: text("mode", { enum: ["cloud_api", "coexistence"] }).notNull(),
    status: text("status", {
      enum: ["pending", "in_progress", "completed", "failed", "cancelled", "expired"],
    })
      .notNull()
      .default("pending"),
    wabaId: text("waba_id"),
    phoneNumberId: text("phone_number_id"),
    businessId: text("business_id"),
    /** Ordered log of what happened, surfaced to the agent by onboarding_status. */
    steps: jsonb("steps").$type<Array<{ at: string; step: string; ok: boolean; detail?: string }>>().notNull().default([]),
    error: text("error"),
    expiresAt: ts("expires_at").notNull(),
    completedAt: ts("completed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("onboarding_account_idx").on(t.accountId)],
);

export type MarketingMessagesState = {
  /** From Meta: ONBOARDED, ELIGIBLE, or our own REQUEST_SENT / NOT_STARTED / UNKNOWN. */
  status: "ONBOARDED" | "ELIGIBLE" | "REQUEST_SENT" | "NOT_STARTED" | "UNKNOWN";
  /** Meta's disable_marketing_messages_on_cloud_api: /messages refuses marketing templates. */
  cloud_api_marketing_disabled?: boolean;
  request_id?: string;
  requested_at?: string;
  checked_at?: string;
  onboarded_at?: string;
};

export const wabas = pgTable(
  "wabas",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    wabaId: text("waba_id").notNull().unique(),
    businessId: text("business_id"),
    name: text("name"),
    /** Business Integration System User token from Embedded Signup, sealed. */
    accessTokenSealed: text("access_token_sealed").notNull(),
    status: text("status", { enum: ["connected", "disconnected"] }).notNull().default("connected"),
    reviewStatus: text("review_status"),
    /** Marketing Messages API: onboarding status and whether Cloud API marketing is turned off for this WABA. */
    marketingMessages: jsonb("marketing_messages").$type<MarketingMessagesState>(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("wabas_account_idx").on(t.accountId)],
);

export const phoneNumbers = pgTable(
  "phone_numbers",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    wabaRef: text("waba_ref").notNull().references(() => wabas.id),
    phoneNumberId: text("phone_number_id").notNull().unique(),
    displayPhoneNumber: text("display_phone_number"),
    verifiedName: text("verified_name"),
    mode: text("mode", { enum: ["cloud_api", "coexistence"] }).notNull(),
    status: text("status"),
    qualityRating: text("quality_rating"),
    messagingLimit: text("messaging_limit"),
    nameStatus: text("name_status"),
    /** Two-step verification PIN we set at registration, sealed. */
    pinSealed: text("pin_sealed"),
    /** Coexistence sync progress: { contacts: {...}, history: {...} } */
    coexSync: jsonb("coex_sync").$type<Record<string, unknown>>(),
    /** Set when quality turns RED; outbound marketing is paused until cleared. */
    sendingPausedReason: text("sending_paused_reason"),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("phone_numbers_account_idx").on(t.accountId)],
);

export const templates = pgTable(
  "templates",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    wabaRef: text("waba_ref").notNull().references(() => wabas.id),
    templateId: text("template_id").notNull().unique(),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    status: text("status").notNull(),
    rejectedReason: text("rejected_reason"),
    qualityScore: text("quality_score"),
    components: jsonb("components").$type<unknown[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("templates_waba_idx").on(t.wabaRef, t.name), index("templates_account_time_idx").on(t.accountId, t.createdAt)],
);

export const contacts = pgTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    phoneNumberId: text("phone_number_id").notNull(),
    waId: text("wa_id").notNull(),
    profileName: text("profile_name"),
    /** Business-scoped user id (BSUID, e.g. "US.1349…"). wa_id is the phone when known, otherwise this id. */
    userId: text("user_id"),
    username: text("username"),
    lastInboundAt: ts("last_inbound_at"),
    optInAt: ts("opt_in_at"),
    optInSource: text("opt_in_source"),
    optedOutAt: ts("opted_out_at"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contacts_unique").on(t.phoneNumberId, t.waId), index("contacts_optout_idx").on(t.accountId, t.optedOutAt), index("contacts_user_idx").on(t.accountId, t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    phoneNumberId: text("phone_number_id").notNull(),
    waId: text("wa_id").notNull(),
    /** BSUID of the customer, when Meta sent one. */
    userId: text("user_id"),
    /** Which Meta endpoint sent it: "marketing_messages" for the Marketing Messages API, otherwise Cloud API. */
    api: text("api"),
    /** in = from customer, out = sent via API, echo = sent from the WhatsApp Business app (coexistence). */
    direction: text("direction", { enum: ["in", "out", "echo"] }).notNull(),
    wamid: text("wamid").unique(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull(),
    error: jsonb("error").$type<Record<string, unknown>>(),
    pricing: jsonb("pricing").$type<Record<string, unknown>>(),
    idempotencyKey: text("idempotency_key"),
    /** A template sent outside the 24h window: it starts a conversation and counts toward the daily limit. */
    businessInitiated: boolean("business_initiated").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("messages_idem").on(t.accountId, t.idempotencyKey),
    index("messages_account_time_idx").on(t.accountId, t.createdAt),
    index("messages_thread_idx").on(t.phoneNumberId, t.waId, t.createdAt),
  ],
);

// ───────────────────────────── Events & webhooks ─────────────────────────────

/** Every webhook Meta sends us, stored verbatim before any processing. */
export const metaWebhookLog = pgTable("meta_webhook_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  bodyHash: text("body_hash").notNull().unique(),
  body: jsonb("body").$type<Record<string, unknown>>().notNull(),
  processedAt: ts("processed_at"),
  error: text("error"),
  receivedAt: ts("received_at").notNull().defaultNow(),
});

/**
 * Normalised, per-account event stream. `seq` is the cursor used by events_poll and the
 * source of truth for webhook fan-out and replay.
 */
export const events = pgTable(
  "events",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    id: text("id").notNull().unique(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    type: text("type").notNull(),
    wabaId: text("waba_id"),
    phoneNumberId: text("phone_number_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    /** Dedupe key derived from the source (e.g. `status:<wamid>:<status>`), so Meta retries don't double-fire. */
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
  },
  (t) => [index("events_account_seq_idx").on(t.accountId, t.seq), uniqueIndex("events_dedupe").on(t.accountId, t.dedupeKey)],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    url: text("url").notNull(),
    description: text("description"),
    /** Event types to deliver; empty = all. Supports wildcards like `message.*`. */
    eventTypes: text("event_types").array().notNull().default(sql`'{}'::text[]`),
    /** Optional filter to specific phone numbers; empty = all. */
    phoneNumberIds: text("phone_number_ids").array().notNull().default(sql`'{}'::text[]`),
    secretSealed: text("secret_sealed").notNull(),
    /** Previous secret, still accepted by receivers during rotation. */
    previousSecretSealed: text("previous_secret_sealed"),
    previousSecretExpiresAt: ts("previous_secret_expires_at"),
    status: text("status", { enum: ["active", "paused", "disabled"] }).notNull().default("active"),
    disabledReason: text("disabled_reason"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastSuccessAt: ts("last_success_at"),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("webhook_endpoints_account_idx").on(t.accountId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    endpointId: text("endpoint_id").notNull().references(() => webhookEndpoints.id),
    eventSeq: bigint("event_seq", { mode: "number" }).notNull().references(() => events.seq),
    status: text("status", { enum: ["pending", "succeeded", "failed", "cancelled"] }).notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    isReplay: boolean("is_replay").notNull().default(false),
    deliveredAt: ts("delivered_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
  ],
);

export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deliveryId: text("delivery_id").notNull().references(() => webhookDeliveries.id),
    statusCode: integer("status_code"),
    durationMs: integer("duration_ms").notNull(),
    error: text("error"),
    responseSnippet: text("response_snippet"),
    attemptedAt: ts("attempted_at").notNull().defaultNow(),
  },
  (t) => [index("webhook_attempts_delivery_idx").on(t.deliveryId)],
);

/** Append-only audit trail of every state-changing tool call (who, which client, what). */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: text("account_id").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target"),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_account_idx").on(t.accountId, t.createdAt)],
);

// ───────────────────────────── Console (web app) ─────────────────────────────

/**
 * People in an account (workspace). The owner is the account's email. Invited people have
 * joinedAt = null until they first sign in. Roles: owner (one), admin (manage keys, webhooks, team),
 * member (view everything, change nothing).
 */
export const members = pgTable(
  "members",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    email: text("email").notNull(),
    role: text("role", { enum: ["owner", "admin", "member"] }).notNull(),
    invitedBy: text("invited_by"),
    joinedAt: ts("joined_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("members_account_email").on(t.accountId, t.email), index("members_email_idx").on(t.email)],
);

/** Signed-in console sessions (cookie holds the token; we store its hash). */
export const webSessions = pgTable(
  "web_sessions",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    email: text("email").notNull(),
    /** The workspace currently open in this session. */
    accountId: text("account_id").notNull().references(() => accounts.id),
    via: text("via", { enum: ["email", "google"] }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("web_sessions_email_idx").on(t.email)],
);

/**
 * Every MCP tool call and REST call made with an account's credentials. Bodies are kept 7 days
 * (then nulled), rows 30 days. Message text inside bodies is masked in the console unless revealed.
 */
export const apiRequests = pgTable(
  "api_requests",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: text("account_id").notNull(),
    via: text("via").notNull(),
    credentialId: text("credential_id").notNull(),
    /** MCP tool name, or "METHOD /path" for REST. */
    operation: text("operation").notNull(),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull(),
    request: jsonb("request").$type<unknown>(),
    response: jsonb("response").$type<unknown>(),
    createdAt: createdAt(),
  },
  (t) => [index("api_requests_account_time_idx").on(t.accountId, t.createdAt), index("api_requests_time_idx").on(t.createdAt)],
);

// ───────────────────────────── Compliance ─────────────────────────────

/**
 * Do-not-contact list, one per workspace (all numbers). A row with liftedAt = null is active.
 * scope marketing: no marketing templates. scope all: nothing the business starts (any template
 * outside the 24h window, marketing always); replies inside a window the customer opened are allowed.
 */
export const suppressions = pgTable(
  "suppressions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    waId: text("wa_id").notNull(),
    /** The person's BSUID when known, so the entry matches whichever id a send uses. */
    userId: text("user_id"),
    scope: text("scope", { enum: ["marketing", "all"] }).notNull(),
    reason: text("reason", { enum: ["opted_out", "blocked", "complaint", "imported", "erased", "manual"] }).notNull(),
    /** Where it came from, e.g. "replied 'STOP'", "import: shopify-unsubscribes.csv". */
    source: text("source").notNull(),
    createdBy: text("created_by").notNull(),
    liftedAt: ts("lifted_at"),
    liftedBy: text("lifted_by"),
    liftedReason: text("lifted_reason"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("suppressions_unique").on(t.accountId, t.waId), index("suppressions_account_time_idx").on(t.accountId, t.createdAt), index("suppressions_user_idx").on(t.accountId, t.userId)],
);

// ───────────────────────────── Broadcasts ─────────────────────────────

export interface BroadcastRules {
  /** Pause when more than this share of sends fail (after min_sample). */
  max_failure_rate: number;
  /** Pause when more than this share of recipients opt out or turn off marketing. */
  max_opt_out_rate: number;
  min_sample: number;
}

/**
 * One template sent to many people, run by the server: test batch first, then a ramp within the
 * account's limits, pausing itself when failures or opt-outs spike. The agent picks who and what.
 */
export const broadcasts = pgTable(
  "broadcasts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    phoneNumberId: text("phone_number_id").notNull(),
    name: text("name").notNull(),
    templateName: text("template_name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    status: text("status", { enum: ["draft", "scheduled", "testing", "awaiting_approval", "running", "paused", "completed", "cancelled"] })
      .notNull()
      .default("draft"),
    /** Why it's paused, and who paused it ("system" for automatic pauses). */
    pauseReason: text("pause_reason"),
    pausedBy: text("paused_by"),
    /** Running but holding back for a while (daily limit reached, waiting after the test batch). */
    waitReason: text("wait_reason"),
    testSize: integer("test_size").notNull().default(0),
    testWaitMinutes: integer("test_wait_minutes").notNull().default(15),
    /** Stop after the test batch until someone calls broadcast_resume. */
    approveAfterTest: boolean("approve_after_test").notNull().default(false),
    rules: jsonb("rules").$type<BroadcastRules>().notNull(),
    /** Current send rate (messages/minute) in the ramp. */
    rate: integer("rate").notNull().default(10),
    scheduledAt: ts("scheduled_at"),
    /** Don't send before this (test wait, daily limit back-off). */
    nextRunAt: ts("next_run_at"),
    rampedAt: ts("ramped_at"),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("broadcasts_account_idx").on(t.accountId, t.createdAt), index("broadcasts_status_idx").on(t.status)],
);

export const broadcastRecipients = pgTable(
  "broadcast_recipients",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    broadcastId: text("broadcast_id").notNull().references(() => broadcasts.id),
    accountId: text("account_id").notNull(),
    waId: text("wa_id").notNull(),
    /** body_params / header_param / button_url_params for this person. */
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    batch: text("batch", { enum: ["test", "main"] }).notNull().default("main"),
    status: text("status", { enum: ["pending", "sending", "sent", "delivered", "read", "failed", "skipped"] }).notNull().default("pending"),
    /** Why it was skipped or failed (our error code or Meta's). */
    reason: text("reason"),
    detail: text("detail"),
    messageId: text("message_id"),
    wamid: text("wamid"),
    sentAt: ts("sent_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("broadcast_recipients_unique").on(t.broadcastId, t.waId),
    index("broadcast_recipients_status_idx").on(t.broadcastId, t.status),
    index("broadcast_recipients_wamid_idx").on(t.wamid),
  ],
);
