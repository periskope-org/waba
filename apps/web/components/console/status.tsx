import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "bad" | "info" | "muted";

const DOT: Record<Tone, string> = { ok: "bg-brand", warn: "bg-warning", bad: "bg-destructive", info: "bg-sky-500", muted: "bg-muted-foreground/40" };

/** A dot and a word. Status never relies on colour alone. */
export function StatusDot({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />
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
  e.health === "healthy" ? ["ok", "Healthy"] : e.health === "failing" ? ["warn", `Failing (${e.consecutive_failures})`] : e.health === "paused" ? ["muted", "Paused"] : ["bad", "Disabled"];

export const tierLabel =(t: string | null) => {
  if (!t) return "—";
  const m = /TIER_(\w+)/.exec(t);
  if (!m) return t;
  return m[1] === "UNLIMITED" ? "Unlimited" : `${m[1]!.replace("K", ",000")} / day`;
};
