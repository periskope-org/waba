/**
 * Data model. Conventions (see docs/data-model.md):
 *  - Tables plural, snake_case. Ids are prefixed and time-sortable (`msg_01j…`), see lib/ids.ts.
 *  - `<thing>_id` always points at one of our rows (with a foreign key). Meta's ids are `meta_*`
 *    (except `wamid`, the WhatsApp message id everyone knows).
 *  - Every tenant row has `workspace_id`. Timestamps are `*_at` (timestamptz). `*_by` columns hold
 *    an actor label ("web:usr_…", "api_key:key_…", "oauth:…", "customer", "system").
 *  - Statuses are lowercase text with a CHECK constraint. Meta's own values are stored as Meta sends them,
 *    in `meta_*` columns.
 *  - jsonb only for raw Meta payloads and small typed settings, never for things we filter or report on.
 *  - Log tables (meta_webhooks, events, api_requests, webhook_deliveries, webhook_attempts, audit_log) are
 *    partitioned by month and have no foreign keys; retention drops whole partitions (core/retention.ts).
 */
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, integer, jsonb, bigint, boolean, uniqueIndex, index, primaryKey, check } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();
/** CHECK (col IN (...)): statuses are enforced by the database, not only by TypeScript. */
const oneOf = (name: string, col: string, values: readonly string[]) => check(name, sql.raw(`${col} IN (${values.map((v) => `'${v}'`).join(", ")})`));

// ───────────────────────────── Users & workspaces ─────────────────────────────

/** A person who signs in (email code or Google). Belongs to workspaces through workspace_members. */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  /** Lowercased. */
  email: text("email").notNull().unique(),
  name: text("name"),
  googleSub: text("google_sub").unique(),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const WORKSPACE_STATUS = ["active", "suspended"] as const;

/** The tenant: a business using the service. Owns WhatsApp accounts, customers, keys and the do-not-contact list. */
export const workspaces = pgTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    status: text("status", { enum: WORKSPACE_STATUS }).notNull().default("active"),
    /** Why it was suspended. Shown to the operator, not the agent. */
    suspendedReason: text("suspended_reason"),
    /** Sending policy overrides (daily cap, require_opt_in_for_marketing, …). */
    policy: jsonb("policy").$type<Record<string, unknown>>().notNull().default({}),
    /**
     * Active restrictions, set by the safety checks or an operator. sending (all outbound), marketing,
     * templates (creating templates). `until` null = until an operator clears it.
     */
    restrictions: jsonb("restrictions").$type<Partial<Record<"sending" | "marketing" | "templates", { reason: string; until: string | null; by: string; at: string }>>>().notNull().default({}),
    /** Guided setup: interview answers and steps the human confirmed or skipped. See core/setup.ts. */
    setup: jsonb("setup").$type<SetupState>().notNull().default({}),
    /** Message content (payloads) is cleared after this many days (1-395); the rows go after 395 days. */
    messageRetentionDays: integer("message_retention_days").notNull().default(90),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [oneOf("workspaces_status_check", "status", WORKSPACE_STATUS), check("workspaces_retention_check", sql`message_retention_days BETWEEN 1 AND 395`)],
);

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

export const ROLES = ["owner", "admin", "member"] as const;

/** owner (one per workspace), admin (manages keys, webhooks, team), member (sees everything, changes nothing). */
export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    userId: text("user_id").notNull().references(() => users.id),
    role: text("role", { enum: ROLES }).notNull(),
    invitedBy: text("invited_by"),
    /** Null until the invited person first signs in. */
    joinedAt: ts("joined_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("workspace_members_workspace_user_key").on(t.workspaceId, t.userId),
    uniqueIndex("workspace_members_one_owner_key").on(t.workspaceId).where(sql`role = 'owner'`),
    index("workspace_members_user_idx").on(t.userId),
    oneOf("workspace_members_role_check", "role", ROLES),
  ],
);

export const SESSION_VIA = ["email", "google", "link"] as const;

/** Signed-in console sessions. The cookie holds the token; we store its hash. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id").notNull().references(() => users.id),
    /** The workspace open in this session. */
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    via: text("via", { enum: SESSION_VIA }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), oneOf("sessions_via_check", "via", SESSION_VIA)],
);

export const LOGIN_PURPOSE = ["signup", "login", "link"] as const;

/** One-time email codes for signup and login (an agent can start one; the human reads the email). */
export const loginCodes = pgTable(
  "login_codes",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    purpose: text("purpose", { enum: LOGIN_PURPOSE }).notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: ts("expires_at").notNull(),
    consumedAt: ts("consumed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("login_codes_email_idx").on(t.email, t.createdAt), oneOf("login_codes_purpose_check", "purpose", LOGIN_PURPOSE)],
);

/** Invite codes for SIGNUP_MODE=invite. */
export const signupInvites = pgTable("signup_invites", {
  id: text("id").primaryKey(),
  codeHash: text("code_hash").notNull().unique(),
  note: text("note"),
  usedByWorkspaceId: text("used_by_workspace_id").references(() => workspaces.id),
  usedAt: ts("used_at"),
  expiresAt: ts("expires_at"),
  createdAt: createdAt(),
});

/** Service-wide switches the operator flips at runtime (kill switches). */
export const systemFlags = pgTable("system_flags", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

// ───────────────────────────── Agent access ─────────────────────────────

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    name: text("name").notNull(),
    /** First characters of the key, so humans can tell keys apart. */
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    createdBy: text("created_by"),
    lastUsedAt: ts("last_used_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("api_keys_workspace_idx").on(t.workspaceId)],
);

export const OAUTH_CLIENT_SOURCE = ["dcr", "cimd"] as const;

export const oauthClients = pgTable(
  "oauth_clients",
  {
    clientId: text("client_id").primaryKey(),
    /** RFC 7591 client information, or a cached Client ID Metadata Document. */
    info: jsonb("info").$type<Record<string, unknown>>().notNull(),
    source: text("source", { enum: OAUTH_CLIENT_SOURCE }).notNull(),
    fetchedAt: ts("fetched_at"),
    createdAt: createdAt(),
  },
  (t) => [oneOf("oauth_clients_source_check", "source", OAUTH_CLIENT_SOURCE)],
);

/** An /authorize request in flight while the human signs in on our pages. */
export const oauthRequests = pgTable("oauth_requests", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.clientId),
  params: jsonb("params")
    .$type<{ redirectUri: string; codeChallenge: string; state?: string; scopes?: string[]; resource?: string; issuer?: string }>()
    .notNull(),
  email: text("email"),
  userId: text("user_id").references(() => users.id),
  workspaceId: text("workspace_id").references(() => workspaces.id),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.clientId),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  /** The person who approved the app. */
  userId: text("user_id").references(() => users.id),
  codeChallenge: text("code_challenge").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  scopes: text("scopes").array().notNull(),
  resource: text("resource"),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const TOKEN_KIND = ["access", "refresh"] as const;

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    kind: text("kind", { enum: TOKEN_KIND }).notNull(),
    clientId: text("client_id").notNull().references(() => oauthClients.clientId),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    userId: text("user_id").references(() => users.id),
    scopes: text("scopes").array().notNull(),
    resource: text("resource"),
    /** Refresh-token family: reusing a rotated refresh token revokes the whole family. */
    familyId: text("family_id").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_tokens_family_idx").on(t.familyId), index("oauth_tokens_workspace_idx").on(t.workspaceId), oneOf("oauth_tokens_kind_check", "kind", TOKEN_KIND)],
);

// ───────────────────────────── WhatsApp assets ─────────────────────────────

export const NUMBER_MODE = ["cloud_api", "coexistence"] as const;
export const ONBOARDING_STATUS = ["pending", "in_progress", "completed", "failed", "cancelled", "expired"] as const;

export const onboardingSessions = pgTable(
  "onboarding_sessions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    /** sha256 of the token in the hosted onboarding link. */
    tokenHash: text("token_hash").notNull().unique(),
    mode: text("mode", { enum: NUMBER_MODE }).notNull(),
    status: text("status", { enum: ONBOARDING_STATUS }).notNull().default("pending"),
    metaBusinessId: text("meta_business_id"),
    metaWabaId: text("meta_waba_id"),
    metaPhoneNumberId: text("meta_phone_number_id"),
    /** Ordered log of what happened, shown to the agent by onboarding_status. */
    steps: jsonb("steps").$type<Array<{ at: string; step: string; ok: boolean; detail?: string }>>().notNull().default([]),
    error: text("error"),
    createdBy: text("created_by"),
    expiresAt: ts("expires_at").notNull(),
    completedAt: ts("completed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("onboarding_sessions_workspace_idx").on(t.workspaceId), oneOf("onboarding_sessions_mode_check", "mode", NUMBER_MODE), oneOf("onboarding_sessions_status_check", "status", ONBOARDING_STATUS)],
);

export type MarketingMessagesState = {
  /** From Meta: ONBOARDED, ELIGIBLE; or ours: REQUEST_SENT / NOT_STARTED / UNKNOWN. */
  status: "ONBOARDED" | "ELIGIBLE" | "REQUEST_SENT" | "NOT_STARTED" | "UNKNOWN";
  /** Meta's disable_marketing_messages_on_cloud_api: /messages refuses marketing templates. */
  cloud_api_marketing_disabled?: boolean;
  request_id?: string;
  requested_at?: string;
  checked_at?: string;
  onboarded_at?: string;
};

export const CONNECTION_STATUS = ["connected", "disconnected"] as const;

/** A WhatsApp Business Account (WABA) at Meta: holds numbers and templates, billing and Meta's review. */
export const whatsappAccounts = pgTable(
  "whatsapp_accounts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    metaWabaId: text("meta_waba_id").notNull(),
    /** The Meta business portfolio that owns the WABA. Business-scoped user ids are scoped to it. */
    metaBusinessId: text("meta_business_id"),
    name: text("name"),
    status: text("status", { enum: CONNECTION_STATUS }).notNull().default("connected"),
    /** Business Integration System User token from Embedded Signup, sealed (AES-256-GCM). */
    accessTokenSealed: text("access_token_sealed").notNull(),
    metaReviewStatus: text("meta_review_status"),
    marketingMessages: jsonb("marketing_messages").$type<MarketingMessagesState>(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    connectedAt: ts("connected_at").notNull().defaultNow(),
    disconnectedAt: ts("disconnected_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // A WABA can move between workspaces over time, but be connected to only one at once.
    uniqueIndex("whatsapp_accounts_meta_waba_id_connected_key").on(t.metaWabaId).where(sql`status = 'connected'`),
    index("whatsapp_accounts_workspace_idx").on(t.workspaceId),
    index("whatsapp_accounts_meta_waba_id_idx").on(t.metaWabaId),
    oneOf("whatsapp_accounts_status_check", "status", CONNECTION_STATUS),
  ],
);

/** One WhatsApp number in a WABA: sends and receives, has its own quality rating and limits. */
export const phoneNumbers = pgTable(
  "phone_numbers",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    whatsappAccountId: text("whatsapp_account_id").notNull().references(() => whatsappAccounts.id),
    metaPhoneNumberId: text("meta_phone_number_id").notNull(),
    displayPhoneNumber: text("display_phone_number"),
    verifiedName: text("verified_name"),
    mode: text("mode", { enum: NUMBER_MODE }).notNull(),
    status: text("status", { enum: CONNECTION_STATUS }).notNull().default("connected"),
    /** Meta's registration status (CONNECTED, PENDING, …), as Meta sends it. */
    metaStatus: text("meta_status"),
    metaQualityRating: text("meta_quality_rating"),
    metaMessagingLimit: text("meta_messaging_limit"),
    metaNameStatus: text("meta_name_status"),
    /** Two-step verification PIN we set at registration, sealed. */
    pinSealed: text("pin_sealed"),
    /** Coexistence sync progress: { contacts: {...}, history: {...} }. */
    coexSync: jsonb("coex_sync").$type<Record<string, unknown>>(),
    /** Set when quality turns RED: marketing from this number is paused until cleared. */
    marketingPausedReason: text("marketing_paused_reason"),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    connectedAt: ts("connected_at").notNull().defaultNow(),
    disconnectedAt: ts("disconnected_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("phone_numbers_meta_phone_number_id_connected_key").on(t.metaPhoneNumberId).where(sql`status = 'connected'`),
    index("phone_numbers_workspace_idx").on(t.workspaceId),
    index("phone_numbers_whatsapp_account_idx").on(t.whatsappAccountId),
    index("phone_numbers_meta_phone_number_id_idx").on(t.metaPhoneNumberId),
    oneOf("phone_numbers_mode_check", "mode", NUMBER_MODE),
    oneOf("phone_numbers_status_check", "status", CONNECTION_STATUS),
  ],
);

/** Message templates, cached from Meta (Meta is the source of truth). Shared by a WABA's numbers. */
export const templates = pgTable(
  "templates",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    whatsappAccountId: text("whatsapp_account_id").notNull().references(() => whatsappAccounts.id),
    metaTemplateId: text("meta_template_id").notNull(),
    name: text("name").notNull(),
    language: text("language").notNull(),
    /** MARKETING, UTILITY, AUTHENTICATION (Meta's values). */
    category: text("category").notNull(),
    metaStatus: text("meta_status").notNull(),
    rejectedReason: text("rejected_reason"),
    metaQualityScore: text("meta_quality_score"),
    components: jsonb("components").$type<unknown[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("templates_whatsapp_account_meta_template_key").on(t.whatsappAccountId, t.metaTemplateId),
    uniqueIndex("templates_whatsapp_account_name_language_key").on(t.whatsappAccountId, t.name, t.language), index("templates_workspace_idx").on(t.workspaceId, t.createdAt)],
);

// ───────────────────────────── Customers & conversations ─────────────────────────────

/**
 * A person the business talks to, one per workspace, with a stable id. How WhatsApp identifies them
 * (phone number, business-scoped user id) lives in customer_identities, so linking ids is a merge,
 * not a rewrite. merged_into_id points at the surviving customer after a merge.
 */
export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    profileName: text("profile_name"),
    username: text("username"),
    mergedIntoId: text("merged_into_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("customers_workspace_idx").on(t.workspaceId, t.createdAt)],
);

export const IDENTITY_KIND = ["phone", "bsuid", "parent_bsuid"] as const;

/** phone: digits only (wa_id). bsuid / parent_bsuid: exactly as Meta sends them, scoped to meta_business_id. */
export const customerIdentities = pgTable(
  "customer_identities",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    kind: text("kind", { enum: IDENTITY_KIND }).notNull(),
    value: text("value").notNull(),
    metaBusinessId: text("meta_business_id"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customer_identities_workspace_kind_value_key").on(t.workspaceId, t.kind, t.value),
    index("customer_identities_customer_idx").on(t.customerId),
    oneOf("customer_identities_kind_check", "kind", IDENTITY_KIND),
  ],
);

export const CONSENT_KIND = ["marketing"] as const;

/** Consent history. The current consent is the latest row with withdrawn_at null. */
export const consents = pgTable(
  "consents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    kind: text("kind", { enum: CONSENT_KIND }).notNull(),
    /** Where and how they agreed, e.g. "checkout checkbox on acme.com". */
    source: text("source").notNull(),
    grantedAt: ts("granted_at").notNull(),
    withdrawnAt: ts("withdrawn_at"),
    withdrawnReason: text("withdrawn_reason"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("consents_customer_idx").on(t.customerId, t.kind, t.grantedAt),
    uniqueIndex("consents_one_active_key").on(t.customerId, t.kind).where(sql`withdrawn_at IS NULL`),
    oneOf("consents_kind_check", "kind", CONSENT_KIND),
  ],
);

export const SUPPRESSION_SCOPE = ["marketing", "all"] as const;
export const SUPPRESSION_REASON = ["opted_out", "blocked", "complaint", "imported", "erased", "manual"] as const;

/**
 * The do-not-contact list, one per workspace. An entry with lifted_at null is active; lifting keeps the row
 * (history), and listing again adds a new one. scope marketing: no marketing templates. scope all: nothing
 * the business starts (replies inside a window the customer opened are still allowed).
 */
export const suppressions = pgTable(
  "suppressions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    /** The number or user id as it was listed. */
    address: text("address").notNull(),
    scope: text("scope", { enum: SUPPRESSION_SCOPE }).notNull(),
    reason: text("reason", { enum: SUPPRESSION_REASON }).notNull(),
    /** Where it came from, e.g. "replied 'STOP'", "import: shopify-unsubscribes.csv". */
    source: text("source").notNull(),
    createdBy: text("created_by").notNull(),
    liftedAt: ts("lifted_at"),
    liftedBy: text("lifted_by"),
    liftedReason: text("lifted_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("suppressions_one_active_key").on(t.workspaceId, t.customerId).where(sql`lifted_at IS NULL`),
    index("suppressions_customer_idx").on(t.customerId),
    index("suppressions_workspace_idx").on(t.workspaceId, t.createdAt),
    oneOf("suppressions_scope_check", "scope", SUPPRESSION_SCOPE),
    oneOf("suppressions_reason_check", "reason", SUPPRESSION_REASON),
  ],
);

export const CHAT_KIND = ["individual", "group"] as const;

/**
 * A conversation on one of our numbers: with one customer, or (later) a group. The 24h customer-service
 * window is per number and person, so it lives here.
 */
export const chats = pgTable(
  "chats",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    phoneNumberId: text("phone_number_id").notNull().references(() => phoneNumbers.id),
    kind: text("kind", { enum: CHAT_KIND }).notNull().default("individual"),
    customerId: text("customer_id").references(() => customers.id),
    metaGroupId: text("meta_group_id"),
    lastInboundAt: ts("last_inbound_at"),
    lastMessageAt: ts("last_message_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("chats_phone_number_customer_key").on(t.phoneNumberId, t.customerId).where(sql`kind = 'individual'`),
    uniqueIndex("chats_phone_number_group_key").on(t.phoneNumberId, t.metaGroupId).where(sql`kind = 'group'`),
    index("chats_customer_idx").on(t.customerId),
    index("chats_workspace_recent_idx").on(t.workspaceId, t.lastMessageAt),
    oneOf("chats_kind_check", "kind", CHAT_KIND),
    check("chats_party_check", sql`(kind = 'individual' AND customer_id IS NOT NULL) OR (kind = 'group' AND meta_group_id IS NOT NULL)`),
  ],
);

export const DIRECTION = ["in", "out", "echo"] as const;
export const SEND_API = ["cloud", "marketing_messages"] as const;

/**
 * Every message in and out. direction: in = from the customer, out = sent through us, echo = sent from the
 * WhatsApp Business app (coexistence). payload is cleared after the workspace's retention period
 * (content_purged_at); status, pricing and timestamps stay.
 */
export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    chatId: text("chat_id").notNull().references(() => chats.id),
    /** The customer (for group messages: the sender of an inbound message, otherwise null). */
    customerId: text("customer_id").references(() => customers.id),
    phoneNumberId: text("phone_number_id").notNull().references(() => phoneNumbers.id),
    direction: text("direction", { enum: DIRECTION }).notNull(),
    wamid: text("wamid").unique(),
    /** The phone number or user id the message was actually addressed to or from. */
    address: text("address").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    /** queued, accepted, sent, delivered, read, failed, received, … */
    status: text("status").notNull(),
    error: jsonb("error").$type<Record<string, unknown>>(),
    api: text("api", { enum: SEND_API }),
    /** From Meta's pricing block: marketing, utility, authentication, service, marketing_lite, … */
    pricingCategory: text("pricing_category"),
    billable: boolean("billable"),
    pricing: jsonb("pricing").$type<Record<string, unknown>>(),
    /** A template sent outside the 24h window: starts a conversation, counts toward the daily limit. */
    businessInitiated: boolean("business_initiated").notNull().default(false),
    idempotencyKey: text("idempotency_key"),
    broadcastId: text("broadcast_id"),
    sentBy: text("sent_by"),
    sentAt: ts("sent_at"),
    deliveredAt: ts("delivered_at"),
    readAt: ts("read_at"),
    failedAt: ts("failed_at"),
    contentPurgedAt: ts("content_purged_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("messages_workspace_idempotency_key").on(t.workspaceId, t.idempotencyKey),
    index("messages_workspace_time_idx").on(t.workspaceId, t.createdAt),
    index("messages_chat_time_idx").on(t.chatId, t.createdAt),
    index("messages_customer_time_idx").on(t.customerId, t.createdAt),
    index("messages_phone_number_time_idx").on(t.phoneNumberId, t.createdAt),
    index("messages_broadcast_idx").on(t.broadcastId),
    index("messages_purge_idx").on(t.createdAt).where(sql`content_purged_at IS NULL`),
    oneOf("messages_direction_check", "direction", DIRECTION),
    check("messages_api_check", sql`api IS NULL OR api IN ('cloud', 'marketing_messages')`),
  ],
);

// ───────────────────────────── Broadcasts ─────────────────────────────

export interface BroadcastRules {
  /** Pause when more than this share of sends fail (after min_sample). */
  max_failure_rate: number;
  /** Pause when more than this share of recipients opt out or turn off marketing. */
  max_opt_out_rate: number;
  min_sample: number;
}

export const BROADCAST_STATUS = ["draft", "scheduled", "testing", "awaiting_approval", "running", "paused", "completed", "cancelled"] as const;

/**
 * One template to many people, run by the server: a test batch first, then a ramp within the workspace's
 * limits, pausing itself when failures or opt-outs spike. The agent picks who and what.
 */
export const broadcasts = pgTable(
  "broadcasts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    phoneNumberId: text("phone_number_id").notNull().references(() => phoneNumbers.id),
    templateId: text("template_id").references(() => templates.id),
    name: text("name").notNull(),
    templateName: text("template_name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    status: text("status", { enum: BROADCAST_STATUS }).notNull().default("draft"),
    /** Why it's paused, and who paused it ("system" for automatic pauses). */
    pauseReason: text("pause_reason"),
    pausedBy: text("paused_by"),
    /** Running but holding back (daily limit reached, waiting after the test batch). */
    waitReason: text("wait_reason"),
    testSize: integer("test_size").notNull().default(0),
    testWaitMinutes: integer("test_wait_minutes").notNull().default(15),
    /** Stop after the test batch until someone calls broadcast_resume. */
    approveAfterTest: boolean("approve_after_test").notNull().default(false),
    rules: jsonb("rules").$type<BroadcastRules>().notNull(),
    /** Current send rate (messages a minute) in the ramp. */
    rate: integer("rate").notNull().default(10),
    scheduledAt: ts("scheduled_at"),
    /** Don't send before this (test wait, daily-limit back-off). */
    nextRunAt: ts("next_run_at"),
    rampedAt: ts("ramped_at"),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("broadcasts_workspace_idx").on(t.workspaceId, t.createdAt), index("broadcasts_status_idx").on(t.status), oneOf("broadcasts_status_check", "status", BROADCAST_STATUS)],
);

export const RECIPIENT_BATCH = ["test", "main"] as const;
export const RECIPIENT_STATUS = ["pending", "sending", "sent", "delivered", "read", "failed", "skipped"] as const;

/** High-volume child rows (up to 100k per broadcast): a bigint identity id instead of a prefixed one. */
export const broadcastRecipients = pgTable(
  "broadcast_recipients",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    broadcastId: text("broadcast_id").notNull().references(() => broadcasts.id),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    address: text("address").notNull(),
    /** body_params / header_param / button_url_params for this person. */
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    batch: text("batch", { enum: RECIPIENT_BATCH }).notNull().default("main"),
    status: text("status", { enum: RECIPIENT_STATUS }).notNull().default("pending"),
    /** Why it was skipped or failed (our error code or Meta's). */
    reason: text("reason"),
    detail: text("detail"),
    messageId: text("message_id"),
    wamid: text("wamid"),
    sentAt: ts("sent_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("broadcast_recipients_broadcast_customer_key").on(t.broadcastId, t.customerId),
    index("broadcast_recipients_status_idx").on(t.broadcastId, t.status),
    index("broadcast_recipients_wamid_idx").on(t.wamid),
    oneOf("broadcast_recipients_batch_check", "batch", RECIPIENT_BATCH),
    oneOf("broadcast_recipients_status_check", "status", RECIPIENT_STATUS),
  ],
);

// ───────────────────────────── Webhook endpoints ─────────────────────────────

export const ENDPOINT_STATUS = ["active", "paused", "disabled"] as const;

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
    url: text("url").notNull(),
    description: text("description"),
    /** Event types to deliver; empty = all. Wildcards like `message.*`. */
    eventTypes: text("event_types").array().notNull().default(sql`'{}'::text[]`),
    /** Only events for these numbers (Meta phone number ids, as the agent gave them); empty = all. */
    metaPhoneNumberIds: text("meta_phone_number_ids").array().notNull().default(sql`'{}'::text[]`),
    secretSealed: text("secret_sealed").notNull(),
    /** Previous secret, still signed with during rotation. */
    previousSecretSealed: text("previous_secret_sealed"),
    previousSecretExpiresAt: ts("previous_secret_expires_at"),
    status: text("status", { enum: ENDPOINT_STATUS }).notNull().default("active"),
    disabledReason: text("disabled_reason"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastSuccessAt: ts("last_success_at"),
    deletedAt: ts("deleted_at"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("webhook_endpoints_workspace_idx").on(t.workspaceId), oneOf("webhook_endpoints_status_check", "status", ENDPOINT_STATUS)],
);

// ───────────────────────────── Notices ─────────────────────────────

export const NOTICE_SEVERITY = ["urgent", "warning", "info"] as const;
export const NOTICE_STATUS = ["open", "resolved", "dismissed"] as const;

/**
 * Things that need a person's eyes, shown above the numbers on Home. Posted by waba.cloud itself (source
 * `system`) or by any AI agent over MCP or the API (notice_post). `prompt` is what the console assistant or
 * the person's own AI is asked when they open it. One open notice per dedupe_key, so a check that runs again
 * updates its notice instead of adding another.
 */
export const notices = pgTable(
  "notices",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    severity: text("severity", { enum: NOTICE_SEVERITY }).notNull().default("warning"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** The instruction for whichever AI the person opens it with. */
    prompt: text("prompt").notNull(),
    /** system, or who posted it: an API key, an MCP app or a team member. */
    source: text("source").notNull(),
    phoneNumberId: text("phone_number_id").references(() => phoneNumbers.id),
    dedupeKey: text("dedupe_key"),
    status: text("status", { enum: NOTICE_STATUS }).notNull().default("open"),
    resolvedAt: ts("resolved_at"),
    resolvedBy: text("resolved_by"),
    resolution: text("resolution"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("notices_workspace_open_idx").on(t.workspaceId, t.status, t.createdAt),
    uniqueIndex("notices_workspace_dedupe_key").on(t.workspaceId, t.dedupeKey).where(sql`status = 'open' AND dedupe_key IS NOT NULL`),
    oneOf("notices_severity_check", "severity", NOTICE_SEVERITY),
    oneOf("notices_status_check", "status", NOTICE_STATUS),
  ],
);

// ───────────────────────────── Console assistant ─────────────────────────────

/** A conversation with the console assistant. Private to one person in one workspace. */
export const agentThreads = pgTable(
  "agent_threads",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    /** The first thing the person asked, shortened. */
    title: text("title").notNull().default(""),
    /** Rows in agent_messages, so the history cap doesn't need a count. */
    messageCount: integer("message_count").notNull().default(0),
    /** Set while a turn runs, so two tabs can't run the same thread at once. Expires on its own if a server dies mid-turn. */
    busyUntil: ts("busy_until"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("agent_threads_user_idx").on(t.userId, t.workspaceId, t.updatedAt)],
);

export const AGENT_MESSAGE_ROLE = ["user", "assistant", "tool"] as const;

/**
 * The assistant's conversation, append-only, as AI SDK model messages (`content` is one ModelMessage).
 * `assistant` rows are the model's response messages unchanged, provider parts included (Anthropic
 * thinking signatures, Gemini thought signatures), so they replay byte for byte. Each `tool` row holds one
 * tool result; consecutive ones are sent as one tool message.
 */
export const agentMessages = pgTable(
  "agent_messages",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    threadId: text("thread_id")
      .notNull()
      .references(() => agentThreads.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    role: text("role", { enum: AGENT_MESSAGE_ROLE }).notNull(),
    content: jsonb("content").$type<unknown>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("agent_messages_thread_seq_idx").on(t.threadId, t.seq), oneOf("agent_messages_role_check", "role", AGENT_MESSAGE_ROLE)],
);

// ───────────────────────────── Logs (partitioned by month, no foreign keys) ─────────────────────────────
// The migration creates these with PARTITION BY RANGE; primary keys include the partition column.

/** Every webhook Meta sends us, stored verbatim before processing. Kept 30 days. */
export const metaWebhooks = pgTable(
  "meta_webhooks",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    bodyHash: text("body_hash").notNull(),
    body: jsonb("body").$type<Record<string, unknown>>().notNull(),
    /** entry[0].id, so erasure and lookups don't scan raw JSON. */
    metaWabaId: text("meta_waba_id"),
    workspaceId: text("workspace_id"),
    processedAt: ts("processed_at"),
    error: text("error"),
  },
  (t) => [
    primaryKey({ name: "meta_webhooks_pkey", columns: [t.id, t.receivedAt] }),
    index("meta_webhooks_body_hash_idx").on(t.bodyHash),
    index("meta_webhooks_unprocessed_idx").on(t.receivedAt).where(sql`processed_at IS NULL`),
    index("meta_webhooks_workspace_idx").on(t.workspaceId, t.receivedAt),
  ],
);

/**
 * The per-workspace event stream. `seq` is the cursor for events_poll and the source for webhook fan-out
 * and replay. Kept 30 days. Duplicate suppression is in event_dedupe_keys (uniqueness can't span partitions).
 */
export const events = pgTable(
  "events",
  {
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity(),
    createdAt: createdAt(),
    id: text("id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    type: text("type").notNull(),
    metaWabaId: text("meta_waba_id"),
    metaPhoneNumberId: text("meta_phone_number_id"),
    customerId: text("customer_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    dedupeKey: text("dedupe_key"),
  },
  (t) => [
    primaryKey({ name: "events_pkey", columns: [t.seq, t.createdAt] }),
    index("events_workspace_seq_idx").on(t.workspaceId, t.seq),
    index("events_id_idx").on(t.id),
    index("events_customer_idx").on(t.customerId),
  ],
);

/** Source dedupe keys (e.g. `st:<wamid>:delivered`) so Meta's retries don't fire events twice. Kept 7 days. */
export const eventDedupeKeys = pgTable(
  "event_dedupe_keys",
  {
    workspaceId: text("workspace_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ name: "event_dedupe_keys_pkey", columns: [t.workspaceId, t.dedupeKey] }), index("event_dedupe_keys_time_idx").on(t.createdAt)],
);

export const DELIVERY_STATUS = ["pending", "succeeded", "failed", "cancelled"] as const;

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").notNull(),
    createdAt: createdAt(),
    workspaceId: text("workspace_id").notNull(),
    endpointId: text("endpoint_id").notNull(),
    eventSeq: bigint("event_seq", { mode: "number" }).notNull(),
    status: text("status", { enum: DELIVERY_STATUS }).notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    isReplay: boolean("is_replay").notNull().default(false),
    deliveredAt: ts("delivered_at"),
  },
  (t) => [
    primaryKey({ name: "webhook_deliveries_pkey", columns: [t.id, t.createdAt] }),
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
    index("webhook_deliveries_event_idx").on(t.endpointId, t.eventSeq),
    oneOf("webhook_deliveries_status_check", "status", DELIVERY_STATUS),
  ],
);

export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity(),
    attemptedAt: ts("attempted_at").notNull().defaultNow(),
    deliveryId: text("delivery_id").notNull(),
    statusCode: integer("status_code"),
    durationMs: integer("duration_ms").notNull(),
    error: text("error"),
    responseSnippet: text("response_snippet"),
  },
  (t) => [primaryKey({ name: "webhook_attempts_pkey", columns: [t.id, t.attemptedAt] }), index("webhook_attempts_delivery_idx").on(t.deliveryId)],
);

/**
 * Every MCP tool call and REST call made with a workspace's credentials. Bodies kept 7 days (then nulled),
 * rows 30 days. Message text in bodies is masked in the console unless revealed.
 */
export const apiRequests = pgTable(
  "api_requests",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity(),
    createdAt: createdAt(),
    workspaceId: text("workspace_id").notNull(),
    via: text("via").notNull(),
    credentialId: text("credential_id").notNull(),
    /** MCP tool name, or "METHOD /path" for REST. */
    operation: text("operation").notNull(),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull(),
    request: jsonb("request").$type<unknown>(),
    response: jsonb("response").$type<unknown>(),
  },
  (t) => [primaryKey({ name: "api_requests_pkey", columns: [t.id, t.createdAt] }), index("api_requests_workspace_time_idx").on(t.workspaceId, t.createdAt)],
);

/** Who did what: every state-changing action. Kept 2 years. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity(),
    createdAt: createdAt(),
    workspaceId: text("workspace_id").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target"),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [primaryKey({ name: "audit_log_pkey", columns: [t.id, t.createdAt] }), index("audit_log_workspace_time_idx").on(t.workspaceId, t.createdAt)],
);

// ───────────────────────────── Service status (waba.cloud/status) ─────────────────────────────

/** Parts of the service the status page reports on. The overall status is the worst of these. */
export const STATUS_COMPONENTS = ["api", "webhooks", "console"] as const;
export const COMPONENT_STATE = ["operational", "degraded", "down"] as const;

/** Latest probe result per component (core/status.ts probes every minute). */
export const statusComponents = pgTable(
  "status_components",
  {
    component: text("component", { enum: STATUS_COMPONENTS }).primaryKey(),
    state: text("state", { enum: COMPONENT_STATE }).notNull(),
    latencyMs: integer("latency_ms"),
    /** Short reason when not operational. Public. */
    detail: text("detail"),
    checkedAt: ts("checked_at").notNull().defaultNow(),
  },
  (t) => [oneOf("status_components_component_check", "component", STATUS_COMPONENTS), oneOf("status_components_state_check", "state", COMPONENT_STATE)],
);

/** Probe counts per component per UTC day: the 90-day uptime bars. */
export const statusDays = pgTable(
  "status_days",
  {
    component: text("component", { enum: STATUS_COMPONENTS }).notNull(),
    /** UTC date, YYYY-MM-DD. */
    day: text("day").notNull(),
    checks: integer("checks").notNull().default(0),
    /** Probes that found the component down. */
    failures: integer("failures").notNull().default(0),
    /** Probes that found it slow or partly working. */
    degraded: integer("degraded").notNull().default(0),
  },
  (t) => [primaryKey({ name: "status_days_pkey", columns: [t.component, t.day] }), oneOf("status_days_component_check", "component", STATUS_COMPONENTS)],
);

export const INCIDENT_IMPACT = ["minor", "major", "maintenance"] as const;
export const INCIDENT_STATUS = ["investigating", "identified", "monitoring", "resolved"] as const;
export type IncidentUpdate = { at: string; status: (typeof INCIDENT_STATUS)[number]; body: string };

/** Incidents and maintenance, written by an operator through the admin API and shown on the status page. */
export const incidents = pgTable(
  "incidents",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    impact: text("impact", { enum: INCIDENT_IMPACT }).notNull(),
    status: text("status", { enum: INCIDENT_STATUS }).notNull(),
    components: text("components").array().notNull(),
    /** Public updates, oldest first. */
    updates: jsonb("updates").$type<IncidentUpdate[]>().notNull().default([]),
    startedAt: ts("started_at").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("incidents_started_idx").on(t.startedAt), oneOf("incidents_impact_check", "impact", INCIDENT_IMPACT), oneOf("incidents_status_check", "status", INCIDENT_STATUS)],
);

/** Log tables, their partition column and how long whole months are kept. Used by the migration and core/retention.ts. */
export const PARTITIONED = {
  meta_webhooks: { column: "received_at", keepDays: 30 },
  events: { column: "created_at", keepDays: 30 },
  webhook_deliveries: { column: "created_at", keepDays: 30 },
  webhook_attempts: { column: "attempted_at", keepDays: 30 },
  api_requests: { column: "created_at", keepDays: 30 },
  audit_log: { column: "created_at", keepDays: 730 },
} as const;
