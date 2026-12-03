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

// ── Settings pages: webhooks, API, team, do not contact, account ──

export type EventType = { type: string; description: string };
export type Webhooks = { endpoints: Endpoint[]; event_types: EventType[]; can_manage: boolean };
export type WebhookTest = { event_id: string; delivery_id: string; ok: boolean; status_code: number | null; error: string | null; duration_ms: number | null };

export type ApiKey = { id: string; name: string; prefix: string; scopes: string[]; full_access: boolean; last_used_at: string | null; created_at: string };
export type ConnectedApp = { client_id: string; name: string; scopes: string[]; last_authorized_at: string | null };
export type ApiAccess = { mcp_url: string; can_manage: boolean; all_scopes: string[]; keys: ApiKey[]; apps: ConnectedApp[]; tools: { name: string; title: string; description: string }[] };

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

export type Session = { id: string; device: string; user_agent: string | null; ip: string | null; via: string | null; current: boolean; last_seen_at: string | null; created_at: string; expires_at: string | null };
export type Account = {
  user: { email: string; name: string | null; role: Role };
  workspace: { id: string; name: string; owner_email: string | null; created_at: string; plan: string };
  can_manage: boolean;
  sessions: Session[];
};
