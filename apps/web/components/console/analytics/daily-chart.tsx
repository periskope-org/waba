"use client";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { Analytics } from "@/lib/types";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";

const config = {
  read: { label: "Read", color: "var(--brand)" },
  delivered: { label: "Delivered", color: "color-mix(in oklch, var(--brand) 40%, transparent)" },
  sent: { label: "Sent, no receipt yet", color: "var(--chart-2)" },
  failed: { label: "Failed", color: "var(--destructive)" },
  received: { label: "Received", color: "var(--foreground)" },
} satisfies ChartConfig;

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Outgoing messages per day as stacked bars by outcome (read ⊂ delivered ⊂ sent), with received as a line.
 * Each bar's height is everything sent that day. The legend sits below the chart as plain HTML: Recharts
 * reserves its legend's height before the legend wraps, so on a narrow page it overlapped the date labels.
 */
export function DailyChart({ daily }: { daily: Analytics["daily"] }) {
  const data = daily.map((d) => ({
    date: d.date,
    read: d.read,
    delivered: Math.max(d.delivered - d.read, 0),
    sent: Math.max(d.sent - d.delivered - d.failed, 0),
    failed: d.failed,
    received: d.received,
  }));
  const many = daily.length > 31;
  return (
    <div>
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8 }} barCategoryGap={many ? 1 : "20%"}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={day} />
          <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
          <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltipContent labelFormatter={(v) => day(String(v))} />} />
          <Bar dataKey="read" stackId="out" fill="var(--color-read)" />
          <Bar dataKey="delivered" stackId="out" fill="var(--color-delivered)" />
          <Bar dataKey="sent" stackId="out" fill="var(--color-sent)" />
          <Bar dataKey="failed" stackId="out" fill="var(--color-failed)" radius={[3, 3, 0, 0]} />
          <Line dataKey="received" type="monotone" stroke="var(--color-received)" strokeWidth={1.5} dot={false} />
        </ComposedChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
        {(Object.keys(config) as (keyof typeof config)[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: config[k].color }} />
            {config[k].label}
          </li>
        ))}
      </ul>
    </div>
  );
}
