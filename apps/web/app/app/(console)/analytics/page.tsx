import { BarChart3, FileText, Phone } from "lucide-react";
import Link from "next/link";
import { DailyChart } from "@/components/console/analytics/daily-chart";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { LinkRow } from "@/components/console/link-row";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { quality, StatusDot, templateQuality, tierLabel } from "@/components/console/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { num, pct } from "@/lib/format";
import { one, type SearchParams } from "@/lib/params";
import type { Analytics } from "@/lib/types";

export const metadata = { title: "Analytics" };

const RANGES = [7, 30, 90] as const;

export default async function AnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const days = RANGES.find((d) => String(d) === one(sp.days)) ?? 30;
  const a = await api<Analytics>(`/analytics?days=${days}`, { next: "/app/analytics" });
  const t = a.totals;
  const quiet = t.sent === 0 && t.received === 0;
  // A rate over nothing is not 0%: show a dash until there's something to divide.
  const rate = (x: number, of: number) => (of ? pct(x) : "—");

  return (
    <>
      <PageHeader
        title="Analytics"
        description="How your messages land across every number in this workspace."
        action={
          <Tabs value={String(days)}>
            <TabsList>
              {RANGES.map((d) => (
                <TabsTrigger key={d} value={String(d)} asChild>
                  <Link href={`/app/analytics?days=${d}`} scroll={false}>
                    {d} days
                  </Link>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        }
      />
      <div className="space-y-10">
        <Stats>
          <Stat label="Sent" value={num(t.sent)} hint={t.failed ? `${num(t.failed)} failed` : "None failed"} />
          <Stat label="Delivered" value={rate(t.rates.delivery, t.sent)} hint={`${num(t.delivered)} messages`} />
          <Stat label="Read" value={rate(t.rates.read, t.delivered)} hint="of delivered" />
          <Stat label="Replied" value={rate(t.rates.reply, t.sent)} hint="within 24h" />
          <Stat label="Opted out" value={rate(t.rates.opt_out, t.sent)} hint={`${num(t.opted_out)} ${t.opted_out === 1 ? "person" : "people"}`} />
        </Stats>

        <Section title={`Messages per day · ${num(t.received)} received`}>
          {quiet ? (
            <EmptyState
              icon={BarChart3}
              title={`No messages in the last ${days} days`}
              description="Sends, deliveries, reads and replies show up here day by day once your numbers start messaging."
              action={
                <AskButton prompt="Send a test message to my own WhatsApp number." variant="outline">
                  Send a test message
                </AskButton>
              }
            />
          ) : (
            <div className="rounded-xl border p-4 pb-2">
              <DailyChart daily={a.daily} />
            </div>
          )}
        </Section>

        <Section title="Numbers">
          {a.numbers.length ? (
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Number</TableHead>
                    <TableHead className="text-center">Quality</TableHead>
                    <TableHead className="text-center @max-2xl:hidden">Limit</TableHead>
                    <TableHead className="text-center">Sent</TableHead>
                    <TableHead className="text-center @max-lg:hidden">Delivered</TableHead>
                    <TableHead className="text-center @max-lg:hidden">Read</TableHead>
                    <TableHead aria-hidden className="p-0"><div className="w-0.5" /></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {a.numbers.map((n) => {
                    const [q, qLabel] = quality(n.quality_rating);
                    const o = n.totals;
                    return (
                      <LinkRow key={n.phone_number_id} href={`/app/numbers/${n.phone_number_id}`}>
                        <TableCell className="max-w-0 pl-4 sm:max-w-none">
                          <p className="truncate font-medium">{n.verified_name ?? n.display_phone_number ?? n.phone_number_id}</p>
                          {n.marketing_paused ? <p className="truncate text-xs text-destructive">Marketing paused</p> : n.verified_name && <p className="truncate text-xs text-muted-foreground">{n.display_phone_number}</p>}
                        </TableCell>
                        <TableCell className="text-center">
                          <StatusDot tone={q}>{qLabel}</StatusDot>
                        </TableCell>
                        <TableCell className="text-center text-muted-foreground @max-2xl:hidden">{tierLabel(n.messaging_limit)}</TableCell>
                        <TableCell className="text-center tabular-nums">{num(o?.sent)}</TableCell>
                        <TableCell className="text-center text-muted-foreground tabular-nums @max-lg:hidden">{o?.sent ? pct(o.rates.delivery) : "—"}</TableCell>
                        <TableCell className="text-center text-muted-foreground tabular-nums @max-lg:hidden">{o?.delivered ? pct(o.rates.read) : "—"}</TableCell>
                        <TableCell aria-hidden className="p-0"><div className="w-0.5" /></TableCell>
                      </LinkRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={Phone}
              title="No numbers yet"
              description="Each number’s quality rating and sending limit show up here."
              action={
                <AskButton prompt="Connect a WhatsApp number to this workspace." variant="outline">
                  Connect a number
                </AskButton>
              }
            />
          )}
        </Section>

        <Section title="Top templates">
          {a.templates.length ? (
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Template</TableHead>
                    <TableHead className="text-center">Sent</TableHead>
                    <TableHead className="text-center @max-lg:hidden">Delivered</TableHead>
                    <TableHead className="text-center">Read</TableHead>
                    <TableHead className="text-center @max-2xl:hidden">Replied</TableHead>
                    <TableHead className="text-center @max-2xl:hidden">Opted out</TableHead>
                    <TableHead aria-hidden className="p-0"><div className="w-0.5" /></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {a.templates.map((x) => {
                    const [q, qLabel] = templateQuality(x.meta_quality);
                    return (
                      <TableRow key={x.template}>
                        <TableCell className="max-w-0 pl-4 sm:max-w-none">
                          <p className="truncate font-mono text-sm">{x.template}</p>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {x.category && <span className="capitalize">{x.category.toLowerCase()}</span>}
                            {x.category && <span>·</span>}
                            <StatusDot tone={q} className="text-xs">
                              {qLabel}
                            </StatusDot>
                          </p>
                        </TableCell>
                        <TableCell className="text-center tabular-nums">{num(x.sent)}</TableCell>
                        <TableCell className="text-center text-muted-foreground tabular-nums @max-lg:hidden">{pct(x.rates.delivery)}</TableCell>
                        <TableCell className="text-center text-muted-foreground tabular-nums">{x.delivered ? pct(x.rates.read) : "—"}</TableCell>
                        <TableCell className="text-center text-muted-foreground tabular-nums @max-2xl:hidden">{pct(x.rates.reply)}</TableCell>
                        <TableCell className={x.rates.opt_out >= 0.01 ? "text-center text-destructive tabular-nums @max-2xl:hidden" : "text-center text-muted-foreground tabular-nums @max-2xl:hidden"}>{pct(x.rates.opt_out)}</TableCell>
                        <TableCell aria-hidden className="p-0"><div className="w-0.5" /></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={FileText}
              title="No template sends yet"
              description="Templates you send show up here, ranked by sends, with how many were read and answered."
              action={
                <Link href="/app/templates" className="text-sm underline underline-offset-4">
                  See your templates
                </Link>
              }
            />
          )}
        </Section>
      </div>
    </>
  );
}
