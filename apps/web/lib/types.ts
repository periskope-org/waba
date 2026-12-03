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
