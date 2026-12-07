import { AlertTriangle, KeyRound, MessageSquare, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { BackLink } from "@/components/console/back-link";
import { Detail, Details } from "@/components/console/details";
import { EmptyState } from "@/components/console/empty-state";
import { MessagesTable } from "@/components/console/messages-table";
import { Meter } from "@/components/console/meter";
import { PageHeader } from "@/components/console/page-header";
import { RegisterPin } from "@/components/console/register-pin";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { nameStatus, numberStatus, quality, StatusDot, tierLabel } from "@/components/console/status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { ago, num, pct } from "@/lib/format";
import type { NumberDetail } from "@/lib/types";

export const metadata = { title: "Number" };

const SCOPE: Record<string, string> = { sending: "Sending", marketing: "Marketing messages", templates: "Template creation" };

export default async function NumberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { number: n, safety: s, quality: q, recent_messages } = await api<NumberDetail>(`/numbers/${encodeURIComponent(id)}`, { next: `/app/numbers/${id}` });
  const [st, stLabel] = numberStatus(n.status);
  const [qt, qLabel] = quality(n.quality_rating);
  const [nt, nLabel] = nameStatus(n.name_status);
  const t = q.totals;
  const templates = q.templates.filter((x) => x.template).slice(0, 10);
  const blocked = [
    ...(n.marketing_paused_reason ? [{ key: "marketing", title: "Marketing paused on this number", text: n.marketing_paused_reason }] : []),
    ...s.restrictions.map((r) => ({ key: r.scope, title: `${SCOPE[r.scope] ?? r.scope} restricted`, text: r.reason ?? "" })),
  ];

  return (
    <>
      <PageHeader
        back={<BackLink href="/app/numbers">Numbers</BackLink>}
        title={n.verified_name ?? n.display_phone_number ?? n.phone_number_id}
        description={[n.verified_name && n.display_phone_number, n.mode === "coexistence" ? "Coexistence (WhatsApp Business app + API)" : "Cloud API"].filter(Boolean).join(" · ")}
      />
      <div className="space-y-10">
        {n.mode === "cloud_api" && !n.registered && (
          <Alert>
            <KeyRound />
            <AlertTitle>Enter this number&rsquo;s PIN to finish connecting</AlertTitle>
            <AlertDescription className="block">
              <p className="mb-3">
                It&rsquo;s already on the WhatsApp Cloud API, so it has a two-step verification PIN. Until you enter it, we can&rsquo;t register the number for sending.
              </p>
              <RegisterPin phoneNumberId={n.phone_number_id} />
            </AlertDescription>
          </Alert>
        )}
        {blocked.length > 0 && (
          <div className="space-y-2">
            {blocked.map((b) => (
              <Alert key={b.key} variant="destructive">
                <AlertTriangle />
                <AlertTitle>{b.title}</AlertTitle>
                {b.text && <AlertDescription>{b.text}</AlertDescription>}
              </Alert>
            ))}
          </div>
        )}

        <Stats>
          <Stat label="Status" value={<StatusDot tone={st} className="text-base font-medium">{stLabel}</StatusDot>} />
          <Stat label="Quality" value={<StatusDot tone={qt} className="text-base font-medium">{qLabel}</StatusDot>} />
          <Stat label="Messaging limit" value={<span className="text-base font-medium">{tierLabel(n.messaging_limit)}</span>} />
          <Stat label="Display name" value={<StatusDot tone={nt} className="text-base font-medium">{nLabel}</StatusDot>} />
        </Stats>

        <div className="grid gap-10 lg:grid-cols-2 lg:gap-6">
          <Section title="Sending limits">
            <div className="space-y-5 rounded-xl border p-5">
              <Meter
                label="New conversations · 24h"
                used={s.usage.new_conversations_24h}
                limit={s.limits.new_conversations_per_day}
                right={
                  <>
                    <span className="font-medium">{num(s.usage.new_conversations_24h)}</span>
                    <span className="text-muted-foreground"> / {num(s.limits.new_conversations_per_day)}</span>
                  </>
                }
              />
              <Details className="sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                <Detail label="Messages / minute">
                  {num(s.limits.messages_per_minute)} max <span className="text-muted-foreground">· {num(s.usage.messages_last_minute)} last minute</span>
                </Detail>
                <Detail label="New templates / day">
                  {num(s.limits.templates_per_day)} max <span className="text-muted-foreground">· {num(s.usage.templates_created_24h)} today</span>
                </Detail>
                <Detail label="Trust">
                  {s.limits.trusted ? "Trusted" : "New"}
                  {s.limits.trusted_reason && <span className="text-muted-foreground"> · {s.limits.trusted_reason}</span>}
                </Detail>
              </Details>
              <p className="text-xs text-muted-foreground">Shared by every number in this workspace. They rise as Meta trusts your numbers.</p>
            </div>
          </Section>

          <Section title="Health · 24h">
            <div className="space-y-5 rounded-xl border p-5">
              <Details className="sm:grid-cols-[minmax(0,1fr)_auto]">
                <Detail label="Failed sends on this number">
                  {num(n.failed_24h)} <span className="text-muted-foreground">of {num(n.sent_24h)}</span>
                </Detail>
                <Detail label="Spam-signal failures (workspace)">{num(s.usage.spam_failures_24h)}</Detail>
                <Detail label="Opt-outs (workspace)">{num(s.usage.opt_outs_24h)}</Detail>
                <Detail label="Template rejections (workspace)">{num(s.usage.template_rejections_24h)}</Detail>
              </Details>
              {!blocked.length && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-brand" />
                  No restrictions. Sending normally.
                </p>
              )}
            </div>
          </Section>
        </div>

        {(t || templates.length > 0 || q.warnings.length > 0) && (
          <Section title={`Quality · ${q.window_days} days`}>
            <div className="space-y-4">
              {q.warnings.map((w) => (
                <Alert key={w.key} variant={w.severity === "critical" ? "destructive" : "default"}>
                  <AlertTriangle />
                  <AlertTitle>{w.title}</AlertTitle>
                  <AlertDescription>
                    {w.detail} {w.what_to_do}
                  </AlertDescription>
                </Alert>
              ))}
              {t && (
                <Stats>
                  <Stat label="Delivered" value={pct(t.rates.delivery)} hint={`${num(t.delivered)} of ${num(t.sent)} sent`} />
                  <Stat label="Read" value={pct(t.rates.read)} hint="of delivered" />
                  <Stat label="Replied" value={pct(t.rates.reply)} hint="within 24h" />
                  <Stat label="Opted out" value={pct(t.rates.opt_out)} hint="within 24h" />
                </Stats>
              )}
              {templates.length > 0 && (
                <div className="rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Template</TableHead>
                        <TableHead className="text-center">Sent</TableHead>
                        <TableHead className="text-center">Read</TableHead>
                        <TableHead className="text-center @max-lg:hidden">Replied</TableHead>
                        <TableHead className="pr-4 text-center">Opted out</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {templates.map((x) => (
                        <TableRow key={x.template}>
                          <TableCell className="pl-4">
                            <span className="font-mono text-xs">{x.template}</span>
                            {x.meta_quality && x.meta_quality !== "GREEN" && x.meta_quality !== "UNKNOWN" && (
                              <Badge variant="outline" className="ml-2">
                                <StatusDot tone={x.meta_quality === "RED" ? "bad" : "warn"} className="text-xs">
                                  {x.meta_quality === "RED" ? "Low quality" : "Medium quality"}
                                </StatusDot>
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-center tabular-nums">{num(x.sent)}</TableCell>
                          <TableCell className="text-center tabular-nums">{pct(x.rates.read)}</TableCell>
                          <TableCell className="text-center tabular-nums @max-lg:hidden">{pct(x.rates.reply)}</TableCell>
                          <TableCell className="pr-4 text-center tabular-nums">{pct(x.rates.opt_out)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </Section>
        )}

        {n.coex_sync && (
          <Section title="Coexistence sync">
            <Details>
              {(["contacts", "history"] as const).map((k) => {
                const x = n.coex_sync?.[k];
                return (
                  <Detail key={k} label={k === "contacts" ? "Contacts" : "Chat history"}>
                    {x ? (
                      <StatusDot tone={x.status === "completed" ? "ok" : "info"}>
                        {(x.status ?? "requested").replace(/_/g, " ")}
                        {x.progress !== undefined && <span className="text-muted-foreground"> · {x.progress}%</span>}
                      </StatusDot>
                    ) : (
                      <span className="text-muted-foreground">Not synced</span>
                    )}
                  </Detail>
                );
              })}
            </Details>
          </Section>
        )}

        <Section title="Details">
          <Details>
            <Detail label="Phone number ID" mono>
              {n.phone_number_id}
            </Detail>
            <Detail label="WhatsApp Business Account">
              <span className="font-mono text-xs">{n.waba?.id ?? "—"}</span>
              {n.waba?.name && <span className="text-muted-foreground"> · {n.waba.name}</span>}
            </Detail>
            <Detail label="Connected">{ago(n.created_at)}</Detail>
            <Detail label="Last updated from Meta">{ago(n.updated_at)}</Detail>
          </Details>
        </Section>

        <Section
          title="Recent messages"
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href={`/app/logs?number=${encodeURIComponent(n.phone_number_id)}`}>All messages</Link>
            </Button>
          }
        >
          {recent_messages.length ? (
            <MessagesTable messages={recent_messages} />
          ) : (
            <EmptyState icon={MessageSquare} title="No messages yet" description="Messages sent and received on this number show up here." />
          )}
        </Section>
      </div>
    </>
  );
}
