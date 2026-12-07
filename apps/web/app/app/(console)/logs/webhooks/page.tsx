import { Webhook } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { LinkRow } from "@/components/console/link-row";
import { LogsHeader } from "@/components/console/logs-header";
import { Pager } from "@/components/console/pager";
import { deliveryStatus, StatusDot } from "@/components/console/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { DeliveriesPage } from "@/lib/types";
import { When } from "@/components/console/when";

export const metadata = { title: "Webhook deliveries" };

const STATUSES = [
  ["succeeded", "Delivered"],
  ["failed", "Failed"],
  ["pending", "Retrying"],
  ["cancelled", "Cancelled"],
] as const;
const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

export default async function DeliveriesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const f = { endpoint: one(sp.endpoint), status: one(sp.status) };
  const before = one(sp.before);
  const page = await api<DeliveriesPage>(withQuery("/deliveries", { ...f, before }), { next: "/app/logs/webhooks" });
  const path = "/app/logs/webhooks";

  return (
    <>
      <LogsHeader active="webhooks" />
      <div className="space-y-4">
        {page.endpoints.length > 0 && (
          <FilterBar
            values={f}
            fields={[
              ...(page.endpoints.length > 1 || f.endpoint ? [{ kind: "select" as const, name: "endpoint", label: "Endpoint", all: "All endpoints", options: page.endpoints.map((e) => [e.id, e.host] as const) }] : []),
              { kind: "select", name: "status", label: "Status", all: "Any status", options: STATUSES },
            ]}
          />
        )}
        {page.deliveries.length ? (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Event</TableHead>
                  <TableHead className="@max-2xl:hidden">Endpoint</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="@max-lg:hidden">Response</TableHead>
                  <TableHead className="pr-4 text-center">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.deliveries.map((d) => {
                  const [tone, label] = deliveryStatus(d.status);
                  return (
                    <LinkRow key={d.id} href={`${path}/${d.id}`}>
                      <TableCell className="pl-4 font-mono text-xs">{d.event_type}</TableCell>
                      <TableCell className="max-w-48 truncate text-muted-foreground @max-2xl:hidden">{host(d.endpoint_url)}</TableCell>
                      <TableCell className="text-center">
                        <StatusDot tone={tone}>
                          {label}
                          {d.attempt_count > 1 && <span className="text-muted-foreground"> · {d.attempt_count} tries</span>}
                        </StatusDot>
                      </TableCell>
                      <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground @max-lg:hidden">{d.last_status_code ?? d.last_error ?? "—"}</TableCell>
                      <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={d.created_at} /></TableCell>
                    </LinkRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pager next={page.next_before ? withQuery(path, { ...f, before: page.next_before }) : null} first={before ? withQuery(path, f) : null} />
          </div>
        ) : (
          <EmptyState
            icon={Webhook}
            title="No deliveries"
            description={
              !page.endpoints.length ? "Add a webhook endpoint to receive events." : f.endpoint || f.status || before ? "Nothing matches these filters." : "Events sent to your endpoints show up here."
            }
            action={
              !page.endpoints.length ? (
                <Button variant="outline" asChild>
                  <Link href="/app/webhooks">Add an endpoint</Link>
                </Button>
              ) : undefined
            }
          />
        )}
      </div>
    </>
  );
}
