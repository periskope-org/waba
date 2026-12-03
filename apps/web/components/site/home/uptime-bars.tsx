"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Day = { date: string; level: "none" | "ok" | "minor" | "major" | "maintenance" };
type Status = { headline: string; state: string; components: { id: string; uptime: number | null; days: Day[] }[] };

const COLOR: Record<Day["level"], string> = {
  none: "bg-muted",
  ok: "bg-brand",
  minor: "bg-warning",
  major: "bg-destructive",
  maintenance: "bg-sky-500",
};

/** The last 45 days from the public status page. Real probe data only; days before checks began stay grey. */
export function UptimeBars({ days = 45 }: { days?: number }) {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    fetch("/status.json")
      .then((r) => r.json())
      .then(setS)
      .catch(() => {});
  }, []);
  const overall = s?.components.find((c) => c.id === "overall");
  const list = overall?.days.slice(-days) ?? Array.from({ length: days }, (_, i) => ({ date: String(i), level: "none" as const }));
  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium">
          <span className={cn("size-2 rounded-full", s ? (s.state === "operational" ? "bg-brand" : "bg-warning") : "bg-muted-foreground/40")} />
          {s?.headline ?? "Checking status…"}
        </span>
        {overall?.uptime != null && <span className="font-mono text-xs text-muted-foreground">{(overall.uptime * 100).toFixed(2)}%</span>}
      </div>
      <div className="flex h-10 gap-[3px]">
        {list.map((d) => (
          <span key={d.date} className={cn("flex-1 rounded-[2px]", COLOR[d.level])} title={d.date} />
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{days} days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}
