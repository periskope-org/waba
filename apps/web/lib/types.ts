export type Role = "owner" | "admin" | "member";
export type Me = {
  user: { email: string; name: string | null; role: Role };
  workspace: { id: string; name: string };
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

export type Warning = { key: string; severity: "warn" | "critical" | "info"; phone_number_id: string | null; template: string | null; title: string; detail: string; what_to_do: string; cookbook?: string };
export type Restriction = { scope: "sending" | "marketing" | "templates"; reason: string | null; until: string | null; at: string | null };
export type SetupStep = { id: string; title: string; who: "agent" | "human" | "meta"; status: "done" | "todo" | "waiting" | "skipped" | "not_needed"; required: boolean; why: string; how?: string; detail?: string };

export type Home = {
  workspace: { id: string; name: string };
  numbers: NumberRow[];
  totals_24h: { sent: number; received: number; failed: number };
  webhooks: { total: number; healthy: number; failing: Endpoint[] };
  restrictions: Restriction[];
  warnings: Warning[];
  setup: { complete: boolean; progress: string; next: { step: string; who: string; title: string; how: string } | null; waiting_on_human: string[]; steps: SetupStep[]; note: string };
  suggestions: { text: string; hot: boolean }[];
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

export type Rates = { delivery: number; read: number; reply: number; failure: number; opt_out: number };
type SyncState = { status?: string; progress?: number };

export type NumberDetail = {
  number: NumberRow & { coex_sync: { contacts?: SyncState; history?: SyncState } | null };
  safety: {
    limits: { messages_per_minute: number; new_conversations_per_day: number; templates_per_day: number; trusted: boolean; trusted_reason: string | null };
    usage: { messages_last_minute: number; templates_created_24h: number; new_conversations_24h: number; spam_failures_24h: number; opt_outs_24h: number; template_rejections_24h: number };
    restrictions: Restriction[];
  };
  quality: {
    window_days: number;
    totals: { sent: number; delivered: number; read: number; failed: number; replied: number; opted_out: number; rates: Rates } | null;
    daily: { date: string; sent: number; delivered: number; read: number; failed: number; received: number }[];
    rating_history: { at: string; event: string | null; limit: string | null }[];
    warnings: Warning[];
    templates: { template: string | null; phone_number_id: string | null; category: string | null; meta_quality: string | null; sent: number; delivered: number; read: number; failed: number; replied: number; opted_out: number; rates: Rates }[];
  };
  recent_messages: Message[];
};

export type MessagesPage = { messages: Message[]; next_before: string | null; numbers: { id: string; phone_number_id: string; display_phone_number: string | null }[] };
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
  attempts: { id: string; attempted_at: string; status_code: number | null; duration_ms: number | null; error: string | null; response_snippet: string | null }[];
  can_replay: boolean;
};

export type ActivityEntry = { id: number; action: string; actor: string; actor_label: string; target: string | null; detail: Record<string, unknown> | null; created_at: string };
export type ActivityPage = { entries: ActivityEntry[]; next_before: number | null };

export type ApiRequest = { id: number; operation: string; ok: boolean; error_code: string | null; via: string; credential_id: string; credential_label: string; duration_ms: number; created_at: string };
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
export type BroadcastStats = { recipients: number; pending: number; sent: number; delivered: number; read: number; failed: number; skipped: number; replied: number; opted_out: number; rates: Rates };
export type Recipient = { wa_id: string; customer_id: string | null; status: string; batch: string | null; reason: string | null; detail: string | null; message_id: string | null; sent_at: string | null };
export type BroadcastDetail = {
  broadcast: BroadcastBase & { stats: BroadcastStats; test_batch?: BroadcastStats; preflight?: { warnings: string[] } };
  actions: { pause: boolean; resume: boolean; cancel: boolean };
  recipients: { items: Recipient[]; next_after: number | null };
  not_sent: Recipient[];
};
