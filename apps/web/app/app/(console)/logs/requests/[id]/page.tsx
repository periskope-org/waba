import { BackLink } from "@/components/console/back-link";
import { Detail, Details } from "@/components/console/details";
import { PageHeader } from "@/components/console/page-header";
import { RequestBodies } from "@/components/console/request-bodies";
import { StatusDot } from "@/components/console/status";
import { api } from "@/lib/api";
import { dateTime, ms } from "@/lib/format";
import type { RequestDetail } from "@/lib/types";

export const metadata = { title: "API request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { request: x } = await api<RequestDetail>(`/requests/${encodeURIComponent(id)}`, { next: `/app/logs/requests/${id}` });

  return (
    <>
      <PageHeader back={<BackLink href="/app/logs/requests">API requests</BackLink>} title={<span className="font-mono text-xl">{x.operation}</span>} description={dateTime(x.created_at)} />
      <div className="space-y-10">
        <Details>
          <Detail label="Result">
            <StatusDot tone={x.ok ? "ok" : "bad"}>{x.ok ? "Succeeded" : `Failed: ${x.error_code ?? "error"}`}</StatusDot>
          </Detail>
          <Detail label="Took">{ms(x.duration_ms)}</Detail>
          <Detail label="From">
            {x.credential_label}
            {x.credential_label !== "API key" && x.credential_label !== "AI app" && <span className="text-muted-foreground"> · {x.via === "api_key" ? "API key" : "AI app"}</span>}
          </Detail>
          <Detail label="Request ID" mono>
            {x.id}
          </Detail>
        </Details>
        <RequestBodies id={x.id} hasBody={x.has_body} initial={{ request: x.request, response: x.response, revealed: x.revealed }} />
      </div>
    </>
  );
}
