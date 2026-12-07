import { AlertTriangle, Clock, Users } from "lucide-react";
import { BackLink } from "@/components/console/back-link";
import { BroadcastActions } from "@/components/console/broadcast-actions";
import { Detail, Details } from "@/components/console/details";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { Meter } from "@/components/console/meter";
import { PageHeader } from "@/components/console/page-header";
import { Pager } from "@/components/console/pager";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { broadcastStatus, recipientStatus, StatusDot } from "@/components/console/status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { dateTime, num, pct } from "@/lib/format";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { BroadcastDetail, Recipient } from "@/lib/types";
import { When } from "@/components/console/when";

export const metadata = { title: "Broadcast" };

const RECIPIENT_STATUSES = [
  ["pending", "Waiting"],
  ["sending", "Sending"],
  ["sent", "Sent"],
  ["delivered", "Delivered"],
  ["read", "Read"],
  ["failed", "Failed"],
  ["skipped", "Skipped"],
] as const;

const phone = (wa: string) => (/^\d+$/.test(wa) ? `+${wa}` : wa);

export default async function BroadcastPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const status = RECIPIENT_STATUSES.some(([v]) => v === one(sp.status)) ? one(sp.status) : undefined;
  const after = one(sp.after);
  const path = `/app/broadcasts/${id}`;
  const { broadcast: b, actions, recipients, not_sent } = await api<BroadcastDetail>(withQuery(`/broadcasts/${encodeURIComponent(id)}`, { status, after }), { next: path });
  const s = b.stats;
  const [tone, label] = broadcastStatus(b.status, b.paused_by);
  const handled = s.sent + s.failed + s.skipped;
  const tb = b.test_batch;

  const notice =
    b.status === "paused"
      ? { bad: b.paused_by === "system", icon: AlertTriangle, title: b.paused_by === "system" ? "Paused automatically" : "Paused", text: b.pause_reason }
      : b.status === "awaiting_approval"
        ? { bad: false, icon: AlertTriangle, title: "Test batch done. Waiting for a go-ahead.", text: "Check the test results below, then continue or cancel." }
        : b.waiting
          ? { bad: false, icon: Clock, title: "Waiting", text: b.waiting }
          : null;

  return (
    <>
      <PageHeader
        back={<BackLink href="/app/broadcasts">Broadcasts</BackLink>}
        title={b.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-1.5">
            <StatusDot tone={tone}>{label}</StatusDot>
            <span>·</span>
            <span className="font-mono text-xs">{b.template.name}</span>
            <span>
              ({b.template.category.toLowerCase()}, {b.template.language})
            </span>
          </span>
        }
        action={<BroadcastActions id={b.id} name={b.name} status={b.status} actions={actions} />}
      />
      <div className="space-y-10">
        {(notice || b.preflight?.warnings.length) && (
          <div className="space-y-2">
            {notice && (
              <Alert variant={notice.bad ? "destructive" : "default"}>
                <notice.icon />
                <AlertTitle>{notice.title}</AlertTitle>
                {notice.text && <AlertDescription>{notice.text}</AlertDescription>}
              </Alert>
            )}
            {b.preflight?.warnings.map((w) => (
              <Alert key={w}>
                <AlertTriangle />
                <AlertDescription>{w}</AlertDescription>
              </Alert>
            ))}
          </div>
        )}

        <div className="space-y-4">
          <Meter
            label={
              <>
                {num(handled)} of {num(s.recipients)} handled
                {s.pending > 0 && ` · ${num(s.pending)} to go`}
              </>
            }
            used={handled}
            limit={Math.max(1, s.recipients)}
            right={b.status === "running" ? <span className="text-muted-foreground">{num(b.rate_per_minute)}/min</span> : undefined}
          />
          <Stats>
            <Stat label="Sent" value={num(s.sent)} hint={`${pct(s.rates.delivery)} delivered`} />
            <Stat label="Read" value={num(s.read)} hint={`${pct(s.rates.read)} of delivered`} />
            <Stat label="Replied" value={num(s.replied)} hint={`${pct(s.rates.reply)} of sent`} />
            <Stat label="Opted out" value={num(s.opted_out)} hint={`${pct(s.rates.opt_out)} · pauses at ${pct(b.rules.max_opt_out_rate)}`} />
          </Stats>
        </div>

        <Section title="How it's running">
          <Details>
            <Detail label="Failed">
              {num(s.failed)}{" "}
              <span className="text-muted-foreground">
                · {pct(s.rates.failure)}, pauses at {pct(b.rules.max_failure_rate)}
              </span>
            </Detail>
            <Detail label="Skipped">
              {num(s.skipped)} <span className="text-muted-foreground">· do-not-contact, no opt-in or invalid</span>
            </Detail>
            <Detail label="Test batch">
              {b.test.size ? (
                <>
                  {num(b.test.size)} people, watched {b.test.wait_minutes} min
                  {tb && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {num(tb.delivered)} delivered, {num(tb.failed)} failed, {num(tb.opted_out)} opted out
                    </span>
                  )}
                </>
              ) : (
                "None"
              )}
            </Detail>
            <Detail label="Started">{b.started_at ? dateTime(b.started_at) : b.scheduled_at ? `Scheduled for ${dateTime(b.scheduled_at)}` : "Not yet"}</Detail>
            {b.finished_at && <Detail label="Finished">{dateTime(b.finished_at)}</Detail>}
            <Detail label="Created by">{b.created_by}</Detail>
          </Details>
        </Section>

        {not_sent.length > 0 && (
          <Section title="Not sent">
            <RecipientsTable rows={not_sent} reasons />
          </Section>
        )}

        <Section title="Recipients">
          <div className="space-y-4">
            <FilterBar values={{ status }} fields={[{ kind: "select", name: "status", label: "Status", all: "Everyone", options: RECIPIENT_STATUSES }]} />
            {recipients.items.length ? (
              <RecipientsTable
                rows={recipients.items}
                footer={
                  <Pager
                    next={recipients.next_after ? withQuery(path, { status, after: recipients.next_after }) : null}
                    first={after ? withQuery(path, { status }) : null}
                    nextLabel="Next"
                    firstLabel="First page"
                  />
                }
              />
            ) : (
              <EmptyState icon={Users} title="Nobody here" description={status || after ? "No recipients match this filter." : "Your agent adds recipients before the broadcast starts."} />
            )}
          </div>
        </Section>
      </div>
    </>
  );
}

function RecipientsTable({ rows, reasons, footer }: { rows: Recipient[]; reasons?: boolean; footer?: React.ReactNode }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Number</TableHead>
            <TableHead className="text-center">Status</TableHead>
            {reasons ? <TableHead className="pr-4">Reason</TableHead> : <TableHead className="text-center @max-lg:hidden">Batch</TableHead>}
            {!reasons && <TableHead className="pr-4 text-center">Sent</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => {
            const [tone, label] = recipientStatus(r.status);
            return (
              <TableRow key={`${r.wa_id}-${i}`}>
                <TableCell className="pl-4 font-mono text-xs whitespace-nowrap">{phone(r.wa_id)}</TableCell>
                <TableCell className="text-center">
                  <StatusDot tone={tone}>{label}</StatusDot>
                </TableCell>
                {reasons ? (
                  <TableCell className="w-full max-w-0 pr-4">
                    <p className="truncate text-sm">
                      {r.reason?.replace(/_/g, " ") ?? "—"}
                      {r.detail && <span className="text-muted-foreground"> · {r.detail}</span>}
                    </p>
                  </TableCell>
                ) : (
                  <>
                    <TableCell className="text-center text-muted-foreground capitalize @max-lg:hidden">{r.batch ?? "—"}</TableCell>
                    <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={r.sent_at} /></TableCell>
                  </>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}
