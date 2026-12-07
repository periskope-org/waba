import type { SuppressionReason } from "@/lib/types";

export const REASON_LABEL: Record<SuppressionReason, string> = {
  opted_out: "Asked to stop",
  blocked: "Blocked",
  complaint: "Complaint",
  imported: "Imported list",
  erased: "Erased",
  manual: "Added by hand",
};

export const REASON_TONE: Record<SuppressionReason, "warn" | "bad" | "muted"> = {
  opted_out: "warn",
  blocked: "warn",
  complaint: "warn",
  imported: "muted",
  erased: "bad",
  manual: "muted",
};

export const SCOPE_LABEL = { all: "Everything you start", marketing: "Marketing only" } as const;

/** Who added an entry or did something: "web:ana@acme.com" → "ana@acme.com", "api_key:key_…" → "API key". */
export function actorLabel(a: string | null) {
  if (!a) return "—";
  if (a === "customer") return "The person";
  if (a === "system") return "waba.cloud";
  const [via, rest] = [a.slice(0, a.indexOf(":")), a.slice(a.indexOf(":") + 1)];
  if (via === "web") return rest;
  if (via === "api_key") return "API key";
  if (via === "oauth") return "AI app";
  if (via === "broadcast") return "Broadcast";
  return a.includes(":") ? via : a;
}
