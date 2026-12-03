import { AskButton } from "@/components/console/ask";
import { BackLink } from "@/components/console/back-link";
import { Detail, Details } from "@/components/console/details";
import { EmptyState } from "@/components/console/empty-state";
import { JsonBlock } from "@/components/console/json-block";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { deliveryStatus, StatusDot } from "@/components/console/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { dateTime, ms } from "@/lib/format";
import type { DeliveryDetail } from "@/lib/types";

export const metadata = { title: "Webhook delivery" };

export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { delivery: d, event: e, attempts, can_replay } = await api<DeliveryDetail>(`/deliveries/${encodeURIComponent(id)}`, { next: `/app/logs/webhooks/${id}` });
  const [tone, label] = deliveryStatus(d.status);

  return (
    <>
      <PageHeader
        back={<BackLink href="/app/logs/webhooks">Webhook deliveries</BackLink>}
        title={<span className="font-mono text-xl">{e.type}</span>}
        description={<span className="break-all">to {d.endpoint_url}</span>}
        action={
          can_replay ? (
            <AskButton prompt={`Send the ${e.type} event (${e.id}) to ${d.endpoint_url} again, and tell me whether it was delivered.`} variant="outline">
              Send again
            </AskButton>
          ) : undefined
        }
      />
      <div className="space-y-10">
        <Details>
          <Detail label="Status">
            <StatusDot tone={tone}>{label}</StatusDot>
          </Detail>
          <Detail label="Attempts">{d.attempt_count}</Detail>
          {d.next_attempt_at && <Detail label="Next attempt">{dateTime(d.next_attempt_at)}</Detail>}
          {d.delivered_at && <Detail label="Delivered">{dateTime(d.delivered_at)}</Detail>}
          <Detail label="Event created">{dateTime(e.created_at)}</Detail>
          {d.is_replay && <Detail label="Replay">Yes, sent again by hand</Detail>}
          <Detail label="Event ID" mono>
            {e.id}
          </Detail>
          <Detail label="Delivery ID" mono>
            {d.id}
          </Detail>
        </Details>

        <Section title="Attempts">
          {attempts.length ? (
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">When</TableHead>
                    <TableHead>Response</TableHead>
                    <TableHead className="pr-4 text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {attempts.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4 align-top whitespace-nowrap">{dateTime(a.attempted_at)}</TableCell>
                      <TableCell className="w-full max-w-0">
                        <StatusDot tone={a.status_code && a.status_code < 300 ? "ok" : "bad"}>{a.status_code ?? a.error ?? "Error"}</StatusDot>
                        {a.response_snippet && <p className="truncate font-mono text-xs text-muted-foreground">{a.response_snippet}</p>}
                      </TableCell>
                      <TableCell className="pr-4 text-right align-top whitespace-nowrap text-muted-foreground">{ms(a.duration_ms)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState title="Not attempted yet" description="The first attempt runs within a few seconds." />
          )}
        </Section>

        <Section title="Payload">
          <JsonBlock value={{ id: e.id, type: e.type, created_at: e.created_at, waba_id: e.waba_id, phone_number_id: e.phone_number_id, data: e.data }} />
        </Section>
      </div>
    </>
  );
}
