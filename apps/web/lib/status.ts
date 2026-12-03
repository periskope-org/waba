export type Level = "none" | "ok" | "minor" | "major" | "maintenance";
export type StatusDay = { date: string; checks: number; uptime: number | null; level: Level; incidents: string[] };
export type StatusComponent = { id: string; name: string; state: string; detail: string | null; checked_at: string | null; uptime: number | null; days: StatusDay[] };
export type Incident = {
  id: string;
  title: string;
  impact: "minor" | "major" | "maintenance";
  status: "investigating" | "identified" | "monitoring" | "resolved";
  components: string[];
  started_at: string;
  resolved_at: string | null;
  updates: { at: string; status: string; body: string }[];
};
export type StatusSummary = { headline: string; state: string; updated_at: string | null; components: StatusComponent[]; incidents: Incident[] };

export const LEVEL_CLASS: Record<Level, string> = {
  none: "bg-muted",
  ok: "bg-brand",
  minor: "bg-warning",
  major: "bg-destructive",
  maintenance: "bg-sky-500",
};

export const STATE_LABEL: Record<string, string> = {
  operational: "Operational",
  degraded: "Degraded",
  down: "Down",
  maintenance: "Maintenance",
  unknown: "No data",
};
