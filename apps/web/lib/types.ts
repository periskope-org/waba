export type Role = "owner" | "admin" | "member";
export type Me = {
  user: { email: string; name: string | null; role: Role };
  /** personal: named automatically after a personal email signup (gmail.com and the like); the console shows "waba.cloud". */
  workspace: { id: string; name: string; personal?: boolean };
  workspaces: { id: string; name: string; role: Role }[];
  can_manage: boolean;
  site_origin: string;
  mcp_url: string;
};

export type NumberRow = {
  id: string;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  mode: "cloud_api" | "coexistence";
  status: string;
  meta_status: string | null;
  quality_rating: "GREEN" | "YELLOW" | "RED" | null;
  messaging_limit: string | null;
  name_status: string | null;
  marketing_paused_reason: string | null;
  /** False for a Cloud API number still waiting for its two-step PIN. */
  registered: boolean;
  waba: { id: string; name: string | null } | null;
  sent_24h: number;
  received_24h: number;
  failed_24h: number;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Endpoint = {
  id: string;
  url: string;
  host: string;
  description: string | null;
  event_types: string[];
  status: "active" | "paused" | "disabled";
  health: "healthy" | "failing" | "paused" | "disabled";
  consecutive_failures: number;
  disabled_reason: string | null;
  last_success_at: string | null;
  created_at: string;
};

export type Warning = {
  key: string;
  severity: "warn" | "critical" | "info";
  phone_number_id: string | null;
  template: string | null;
  title: string;
  detail: string;
  what_to_do: string;
  cookbook?: string;
};
export type Restriction = { scope: "sending" | "marketing" | "templates"; reason: string | null; until: string | null; at: string | null };
export type SetupStep = {
  id: string;
  title: string;
  who: "agent" | "human" | "meta";
  status: "done" | "todo" | "waiting" | "skipped" | "not_needed";
  required: boolean;
  why: string;
  how?: string;
  detail?: string;
};

export type Home = {
  workspace: { id: string; name: string };
  numbers: NumberRow[];
  totals_24h: { sent: number; received: number; failed: number };
  webhooks: { total: number; healthy: number; failing: Endpoint[] };
  restrictions: Restriction[];
  warnings: Warning[];
  setup: {
    complete: boolean;
    progress: string;
    next: { step: string; who: string; title: string; how: string } | null;
    waiting_on_human: string[];
    steps: SetupStep[];
    note: string;
  };
  /** What to do next, worked out on every load. Each card opens the assistant with `prompt`. */
  suggestions: { kind: "urgent" | "next" | "idea"; title: string; detail: string; prompt: string }[];
  /** Things that need a person, most urgent first: waba.cloud's live checks, then notices from agents and Meta. */
  notices: Notice[];
  /** Meta signup is set up on this server and this person may connect numbers. */
  can_connect: boolean;
  /** Numbers this workspace may connect; disconnected ones don't count. More is Enterprise. */
  number_allowance: { used: number; limit: number };
  connect: ConnectConfig | null;
};

/** What the console needs to open Meta's Embedded Signup itself. */
export type ConnectConfig = {
  app_id: string;
  config_id: string;
  coex_config_id: string;
  graph_version: string;
  /** Numbers that stay on the WhatsApp Business app: off until Meta approves waba.cloud for it ("coming soon"). */
  coexistence: boolean;
};

export type Notice = {
  id: string;
  severity: "urgent" | "warning" | "info";
  title: string;
  body: string;
  /** What the assistant or the person's own AI is asked when they open it. */
  prompt: string;
  posted_by: string;
  number: { display_phone_number: string | null; phone_number_id: string | null } | null;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
  updated_at: string;
  /** A live check (e.g. a failing webhook): it goes away once fixed, so it can't be dismissed. */
  live?: true;
};

export type Message = {
  id: string;
  number_id: string;
  direction: "in" | "out" | "echo";
  contact: string | null;
  address: string | null;
  type: string;
  status: string;
  preview: string | null;
  error_title: string | null;
  wamid: string | null;
  business_initiated: boolean;
  pricing_category: string | null;
  broadcast_id: string | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
};

// ── Settings pages: webhooks, API, team, do not contact, account ──

export type EventType = { type: string; description: string };
export type Webhooks = { endpoints: Endpoint[]; event_types: EventType[]; can_manage: boolean };
export type WebhookTest = { event_id: string; delivery_id: string; ok: boolean; status_code: number | null; error: string | null; duration_ms: number | null };

export type ApiKey = { id: string; name: string; prefix: string; scopes: string[]; full_access: boolean; last_used_at: string | null; created_at: string };
export type ConnectedApp = { client_id: string; name: string; scopes: string[]; last_authorized_at: string | null };
export type ApiAccess = {
  mcp_url: string;
  can_manage: boolean;
  all_scopes: string[];
  keys: ApiKey[];
  apps: ConnectedApp[];
  tools: { name: string; title: string; description: string }[];
};

export type Member = {
  id: string;
  email: string;
  role: Role;
  you: boolean;
  invited_by: string | null;
  joined_at: string | null;
  pending: boolean;
  created_at: string;
  can_change_role: boolean;
  can_remove: boolean;
};
export type Team = { members: Member[]; can_manage: boolean; roles: { role: "admin" | "member"; description: string }[] };

export type SuppressionReason = "opted_out" | "blocked" | "complaint" | "imported" | "erased" | "manual";
export type Suppression = {
  wa_id: string;
  user_id: string | null;
  address: string;
  customer_id: string;
  scope: "all" | "marketing";
  reason: SuppressionReason;
  source: string;
  since: string;
  added_by: string | null;
};
export type Suppressions = {
  entries: Suppression[];
  next_before: string | null;
  counts: Record<SuppressionReason, number>;
  total: number;
  recent_overrides: { id: number; actor: string; target: string | null; detail: Record<string, unknown>; created_at: string }[];
  can_manage: boolean;
};

export type Session = {
  id: string;
  device: string;
  user_agent: string | null;
  ip: string | null;
  via: string | null;
  current: boolean;
  last_seen_at: string | null;
  created_at: string;
  expires_at: string | null;
};
export type Account = {
  user: { email: string; name: string | null; role: Role };
  workspace: { id: string; name: string; owner_email: string | null; created_at: string; plan: string };
  can_manage: boolean;
  sessions: Session[];
};

export type Rates = { delivery: number; read: number; reply: number; failure: number; opt_out: number };
type SyncState = { status?: string; progress?: number };

export type NumberDetail = {
  number: NumberRow & { coex_sync: { contacts?: SyncState; history?: SyncState } | null };
  safety: {
    limits: { messages_per_minute: number; new_conversations_per_day: number; templates_per_day: number; trusted: boolean; trusted_reason: string | null };
    usage: {
      messages_last_minute: number;
      templates_created_24h: number;
      new_conversations_24h: number;
      spam_failures_24h: number;
      opt_outs_24h: number;
      template_rejections_24h: number;
    };
    restrictions: Restriction[];
  };
  quality: {
    window_days: number;
    totals: { sent: number; delivered: number; read: number; failed: number; replied: number; opted_out: number; rates: Rates } | null;
    daily: { date: string; sent: number; delivered: number; read: number; failed: number; received: number }[];
    rating_history: { at: string; event: string | null; limit: string | null }[];
    warnings: Warning[];
    templates: {
      template: string | null;
      phone_number_id: string | null;
      category: string | null;
      meta_quality: string | null;
      sent: number;
      delivered: number;
      read: number;
      failed: number;
      replied: number;
      opted_out: number;
      rates: Rates;
    }[];
  };
  recent_messages: Message[];
};

export type MessagesPage = {
  messages: Message[];
  next_before: string | null;
  numbers: { id: string; phone_number_id: string; display_phone_number: string | null }[];
};
export type MessageDetail = { message: Message & { payload: unknown; error: unknown; pricing: unknown } };

export type Delivery = {
  id: string;
  endpoint_id: string;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  attempt_count: number;
  last_status_code: number | null;
  last_error: string | null;
  is_replay: boolean;
  next_attempt_at: string | null;
  delivered_at: string | null;
  created_at: string;
  event_id: string;
  event_type: string;
  endpoint_url: string;
};
export type DeliveriesPage = { deliveries: Delivery[]; next_before: string | null; endpoints: { id: string; url: string; host: string }[] };
export type DeliveryDetail = {
  delivery: Omit<Delivery, "event_id" | "event_type">;
  event: { id: string; type: string; created_at: string; waba_id: string | null; phone_number_id: string | null; data: unknown };
  attempts: {
    id: string;
    attempted_at: string;
    status_code: number | null;
    duration_ms: number | null;
    error: string | null;
    response_snippet: string | null;
  }[];
  can_replay: boolean;
};

export type ActivityEntry = {
  id: number;
  action: string;
  actor: string;
  actor_label: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};
export type ActivityPage = { entries: ActivityEntry[]; next_before: number | null };

export type ApiRequest = {
  id: number;
  operation: string;
  ok: boolean;
  error_code: string | null;
  via: string;
  credential_id: string;
  credential_label: string;
  duration_ms: number;
  created_at: string;
};
export type RequestsPage = { requests: ApiRequest[]; next_before: number | null };
export type RequestDetail = { request: ApiRequest & { has_body: boolean; revealed: boolean; request: unknown; response: unknown } };

export type BroadcastStatus = "draft" | "scheduled" | "testing" | "awaiting_approval" | "running" | "paused" | "completed" | "cancelled";
export type BroadcastBase = {
  id: string;
  name: string;
  status: BroadcastStatus;
  phone_number_id: string | null;
  template: { name: string; language: string; category: string };
  pause_reason: string | null;
  paused_by: string | null;
  waiting: string | null;
  test: { size: number; wait_minutes: number; approve_after_test: boolean };
  rules: { max_failure_rate: number; max_opt_out_rate: number; min_sample: number };
  rate_per_minute: number;
  scheduled_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_by: string;
  created_at: string;
};
export type BroadcastRow = BroadcastBase & { recipients: number; sent: number; failed: number; skipped: number; pending: number };
export type BroadcastStats = {
  recipients: number;
  pending: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
  replied: number;
  opted_out: number;
  rates: Rates;
};
export type Recipient = {
  wa_id: string;
  customer_id: string | null;
  status: string;
  batch: string | null;
  reason: string | null;
  detail: string | null;
  message_id: string | null;
  sent_at: string | null;
};
export type BroadcastDetail = {
  broadcast: BroadcastBase & { stats: BroadcastStats; test_batch?: BroadcastStats; preflight?: { warnings: string[] } };
  actions: { pause: boolean; resume: boolean; cancel: boolean };
  recipients: { items: Recipient[]; next_after: number | null };
  not_sent: Recipient[];
};

// ── Templates and analytics ──

export type TemplateComponent = {
  type: string;
  format?: string;
  text?: string;
  buttons?: { type: string; text?: string; url?: string; phone_number?: string }[];
};
export type Template = {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  quality_score: string | null;
  rejected_reason: string | null;
  parameter_format: string | null;
  components: TemplateComponent[];
  waba: { id: string; name: string | null };
  numbers: { phone_number_id: string; display_phone_number: string | null }[];
};
export type Templates = {
  templates: Template[];
  total: number;
  wabas: { id: string; name: string | null }[];
  unavailable: { waba_id: string; name: string | null; message: string }[];
};

type Counts = { sent: number; delivered: number; read: number; failed: number; replied: number; opted_out: number; rates: Rates };
export type Analytics = {
  window_days: number;
  totals: Counts & { received: number };
  daily: { date: string; sent: number; delivered: number; read: number; failed: number; received: number }[];
  numbers: {
    phone_number_id: string;
    display_phone_number: string | null;
    verified_name: string | null;
    quality_rating: "GREEN" | "YELLOW" | "RED" | null;
    messaging_limit: string | null;
    marketing_paused: string | null;
    totals: Counts | null;
  }[];
  templates: (Counts & { template: string; category: string | null; meta_quality: string | null })[];
};

export type Chat = {
  id: string;
  kind: "individual" | "group";
  name: string | null;
  username: string | null;
  contact: string | null;
  wa_id: string | null;
  number: { id: string; phone_number_id: string; display_phone_number: string | null; verified_name: string | null } | null;
  last_message: { id: string; direction: "in" | "out" | "echo"; type: string; status: string; preview: string; at: string | null } | null;
  window_open: boolean;
  window_closes_at: string | null;
  last_inbound_at: string | null;
  last_activity_at: string | null;
  first_contacted_at: string | null;
};

export type ChatsPage = {
  chats: Chat[];
  next_before: string | null;
  numbers: { id: string; phone_number_id: string; display_phone_number: string | null }[];
};
