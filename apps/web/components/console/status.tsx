import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "bad" | "info" | "muted";

const DOT: Record<Tone, string> = { ok: "bg-success", warn: "bg-warning", bad: "bg-destructive", info: "bg-info-foreground", muted: "bg-subtle" };
const CHIP: Record<Tone, string> = {
  ok: "bg-success-subtle text-success-foreground",
  warn: "bg-warning-subtle text-warning-foreground",
  bad: "bg-danger-subtle text-danger-foreground",
  info: "bg-info-subtle text-info-foreground",
  muted: "bg-muted text-secondary-foreground",
};

/** A tinted pill with a dot, for status that should stand out (Perisclaw's chip). */
export function StatusChip({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", CHIP[tone], className)}>
      <span className="size-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** A dot and a word. Status never relies on colour alone. */
export function StatusDot({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      <span className={cn("mr-1.5 inline-block size-1.5 rounded-full align-middle", DOT[tone])} />
      {children}
    </span>
  );
}

const NUMBER_STATUS: Record<string, [Tone, string]> = {
  connected: ["ok", "Connected"],
  active: ["ok", "Connected"],
  pending: ["info", "Setting up"],
  registering: ["info", "Registering"],
  disconnected: ["bad", "Disconnected"],
  banned: ["bad", "Banned"],
  restricted: ["warn", "Restricted"],
  flagged: ["warn", "Flagged"],
};
export const numberStatus = (s: string) => NUMBER_STATUS[s] ?? (["muted", s.replace(/_/g, " ")] as [Tone, string]);

const QUALITY: Record<string, [Tone, string]> = { GREEN: ["ok", "High"], YELLOW: ["warn", "Medium"], RED: ["bad", "Low"] };
export const quality = (q: string | null) => (q ? (QUALITY[q] ?? (["muted", q] as [Tone, string])) : (["muted", "Not rated"] as [Tone, string]));

const MSG: Record<string, Tone> = { read: "ok", delivered: "ok", sent: "info", accepted: "muted", received: "ok", failed: "bad" };
export function MessageStatus({ status }: { status: string }) {
  return <StatusDot tone={MSG[status] ?? "muted"}>{status.charAt(0).toUpperCase() + status.slice(1)}</StatusDot>;
}

export function Direction({ d }: { d: "in" | "out" | "echo" }) {
  return <Badge variant="outline">{d === "in" ? "Received" : d === "out" ? "Sent" : "From app"}</Badge>;
}

export const endpointHealth = (e: { health: "healthy" | "failing" | "paused" | "disabled"; consecutive_failures: number }): [Tone, string] =>
  e.health === "healthy"
    ? ["ok", "Healthy"]
    : e.health === "failing"
      ? ["warn", `Failing (${e.consecutive_failures})`]
      : e.health === "paused"
        ? ["muted", "Paused"]
        : ["bad", "Disabled"];

export const tierLabel = (t: string | null) => {
  if (!t) return "—";
  const m = /TIER_(\w+)/.exec(t);
  if (!m) return t;
  return m[1] === "UNLIMITED" ? "Unlimited" : `${m[1]!.replace("K", ",000")} / day`;
};

const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/** Meta's review of the display name. */
export const nameStatus = (s: string | null): [Tone, string] =>
  !s ? ["muted", "—"] : s === "APPROVED" ? ["ok", "Approved"] : [s.includes("DECLINED") || s.includes("REJECT") ? "bad" : "info", words(s)];

const DELIVERY: Record<string, [Tone, string]> = {
  succeeded: ["ok", "Delivered"],
  failed: ["bad", "Failed"],
  pending: ["warn", "Retrying"],
  cancelled: ["muted", "Cancelled"],
};
export const deliveryStatus = (s: string) => DELIVERY[s] ?? (["muted", s] as [Tone, string]);

const BROADCAST: Record<string, [Tone, string]> = {
  draft: ["muted", "Draft"],
  scheduled: ["info", "Scheduled"],
  testing: ["info", "Testing"],
  awaiting_approval: ["warn", "Waiting for go-ahead"],
  running: ["ok", "Sending"],
  paused: ["warn", "Paused"],
  completed: ["muted", "Completed"],
  cancelled: ["muted", "Cancelled"],
};
export const broadcastStatus = (s: string, pausedBy?: string | null): [Tone, string] =>
  s === "paused" && pausedBy === "system" ? ["bad", "Paused automatically"] : (BROADCAST[s] ?? ["muted", s]);

const RECIPIENT: Record<string, Tone> = { pending: "muted", sending: "info", sent: "info", delivered: "ok", read: "ok", failed: "bad", skipped: "muted" };
export const recipientStatus = (s: string): [Tone, string] => [RECIPIENT[s] ?? "muted", s.charAt(0).toUpperCase() + s.slice(1)];

const TEMPLATE: Record<string, [Tone, string]> = {
  APPROVED: ["ok", "Approved"],
  PENDING: ["info", "In review"],
  IN_APPEAL: ["info", "In appeal"],
  REJECTED: ["bad", "Rejected"],
  PAUSED: ["warn", "Paused"],
  DISABLED: ["bad", "Disabled"],
  PENDING_DELETION: ["muted", "Being deleted"],
};
export const templateStatus = (s: string): [Tone, string] => TEMPLATE[s] ?? ["muted", s ? words(s) : "—"];
/** Meta's template quality: GREEN/YELLOW/RED, or UNKNOWN until it has enough sends. */
export const templateQuality = (q: string | null): [Tone, string] => (q && q !== "UNKNOWN" ? quality(q) : ["muted", "Not rated"]);
