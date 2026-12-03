"use client";

import { type ChartConfig, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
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
 * Each bar's height is everything sent that day.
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
        <ChartLegend content={<ChartLegendContent className="flex-wrap" />} />
      </ComposedChart>
    </ChartContainer>
  );
}
