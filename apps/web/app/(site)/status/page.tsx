import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { StatusBars } from "@/components/site/status/status-bars";
import { publicJson } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { STATE_LABEL, type StatusSummary } from "@/lib/status";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Status", description: "Live status of the waba.cloud API, MCP server, webhooks and console." };
// Rendered on request (the API isn't reachable at build time); the fetch itself is cached.
export const dynamic = "force-dynamic";

export default async function StatusPage() {
  const s = await publicJson<StatusSummary>("/status.json", 30);
  const [overall, ...parts] = s.components;
  const active = s.incidents.filter((i) => !i.resolved_at);
  const past = s.incidents.filter((i) => i.resolved_at);
  const ok = s.state === "operational";
  const Icon = ok ? CheckCircle2 : s.state === "down" ? XCircle : AlertTriangle;

  return (
    <div className="mx-auto max-w-3xl space-y-10 px-4 py-16 sm:px-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Status</h1>
        <p className="text-muted-foreground">Checked every minute from outside our network. Last 90 days.</p>
      </div>

      <div className={cn("flex items-center gap-3 rounded-xl border p-5", ok ? "border-brand/30 bg-brand/5" : "border-warning/40 bg-warning/5")}>
        <Icon className={cn("size-6", ok ? "text-brand" : "text-warning")} />
        <div>
          <p className="font-medium">{s.headline}</p>
          {s.updated_at && <p className="text-xs text-muted-foreground">Updated {dateTime(s.updated_at)}</p>}
        </div>
      </div>

      {active.map((i) => (
        <Incident key={i.id} i={i} />
      ))}

      <div className="divide-y rounded-xl border">
        {[overall!, ...parts].map((c) => (
          <div key={c.id} className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-4">
              <span className="font-medium">{c.id === "overall" ? "All systems" : c.name}</span>
              <span className="flex items-center gap-3 text-sm text-muted-foreground">
                {c.uptime != null && <span className="font-mono text-xs">{(c.uptime * 100).toFixed(2)}%</span>}
                <span className={cn(c.state === "operational" ? "text-brand" : c.state === "unknown" ? "" : "text-warning")}>{STATE_LABEL[c.state] ?? c.state}</span>
              </span>
            </div>
            <StatusBars days={c.days} />
          </div>
        ))}
      </div>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Past incidents</h2>
        {past.length ? past.map((i) => <Incident key={i.id} i={i} />) : <p className="text-sm text-muted-foreground">No incidents in the last 90 days.</p>}
      </div>

      <p className="text-xs text-muted-foreground">
        Days before monitoring began show as grey. Also available as <a className="underline underline-offset-4" href="/status.json">JSON</a> and{" "}
        <a className="underline underline-offset-4" href="/status.md">Markdown</a>.
      </p>
    </div>
  );
}

function Incident({ i }: { i: StatusSummary["incidents"][number] }) {
  return (
    <div className="space-y-3 rounded-xl border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{i.title}</p>
        <Badge variant={i.resolved_at ? "secondary" : i.impact === "major" ? "destructive" : "outline"} className="capitalize">
          {i.resolved_at ? "Resolved" : i.status}
        </Badge>
      </div>
      <ol className="space-y-2 border-l pl-4">
        {i.updates.map((u) => (
          <li key={u.at} className="text-sm">
            <span className="font-medium capitalize">{u.status}</span> <span className="text-muted-foreground">· {dateTime(u.at)}</span>
            <p className="text-muted-foreground">{u.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
