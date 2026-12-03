import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { BackLink } from "@/components/console/back-link";
import { Detail, Details } from "@/components/console/details";
import { JsonBlock } from "@/components/console/json-block";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { MessageStatus } from "@/components/console/status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { MessageDetail } from "@/lib/types";

export const metadata = { title: "Message" };

const DIRECTION = { in: "Received", out: "Sent by API", echo: "Sent from the WhatsApp Business app" } as const;

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { message: m } = await api<MessageDetail>(`/messages/${encodeURIComponent(id)}`, { next: `/app/logs/messages/${id}` });
  const timeline = [
    ["Sent", m.sent_at],
    ["Delivered", m.delivered_at],
    ["Read", m.read_at],
    ["Failed", m.failed_at],
  ].filter(([, at]) => at) as [string, string][];

  return (
    <>
      <PageHeader
        back={<BackLink href="/app/logs">Logs</BackLink>}
        title={`${m.direction === "in" ? "Received from" : "Sent to"} ${m.contact ?? "unknown"}`}
        description={`${m.type.charAt(0).toUpperCase() + m.type.slice(1)} · ${dateTime(m.created_at)}`}
      />
      <div className="space-y-10">
        {m.status === "failed" && (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Not delivered</AlertTitle>
            <AlertDescription>{m.error_title ?? "WhatsApp rejected this message. The error is below."}</AlertDescription>
          </Alert>
        )}

        <Details>
          <Detail label="Status">
            <MessageStatus status={m.status} />
          </Detail>
          <Detail label="Direction">{DIRECTION[m.direction]}</Detail>
          <Detail label="Contact">
            <span className="font-mono text-xs">{m.contact}</span>
            {m.address && (
              <>
                {" · "}
                <Link href={`/app/logs?contact=${encodeURIComponent(m.address)}`} className="underline underline-offset-4">
                  Conversation
                </Link>
              </>
            )}
          </Detail>
          {timeline.map(([label, at]) => (
            <Detail key={label} label={label}>
              {dateTime(at)}
            </Detail>
          ))}
          <Detail label="Starts a conversation">{m.business_initiated ? "Yes, a template outside the 24h window" : "No"}</Detail>
          {m.pricing_category && <Detail label="Pricing category">{m.pricing_category}</Detail>}
          {m.broadcast_id && (
            <Detail label="Broadcast">
              <Link href={`/app/broadcasts/${m.broadcast_id}`} className="underline underline-offset-4">
                View broadcast
              </Link>
            </Detail>
          )}
          <Detail label="Number ID" mono>
            {m.number_id}
          </Detail>
          <Detail label="Message ID" mono>
            {m.id}
          </Detail>
          <Detail label="WhatsApp ID" mono>
            {m.wamid ?? "—"}
          </Detail>
        </Details>

        <Section title="Content">{m.payload ? <JsonBlock value={m.payload} /> : <p className="text-sm text-muted-foreground">Content removed after the retention period.</p>}</Section>
        {m.error != null && (
          <Section title="Error">
            <JsonBlock value={m.error} />
          </Section>
        )}
        {m.pricing != null && (
          <Section title="Pricing from Meta">
            <JsonBlock value={m.pricing} />
          </Section>
        )}
      </div>
    </>
  );
}
