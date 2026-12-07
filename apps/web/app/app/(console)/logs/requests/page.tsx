import { Code } from "lucide-react";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { LinkRow } from "@/components/console/link-row";
import { LogsHeader } from "@/components/console/logs-header";
import { Pager } from "@/components/console/pager";
import { StatusDot } from "@/components/console/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { ms } from "@/lib/format";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { RequestsPage } from "@/lib/types";
import { When } from "@/components/console/when";

export const metadata = { title: "API requests" };

export default async function RequestsLogPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const ok = one(sp.ok) === "true" || one(sp.ok) === "false" ? one(sp.ok) : undefined;
  const before = one(sp.before);
  const page = await api<RequestsPage>(withQuery("/requests", { ok, before }), { next: "/app/logs/requests" });
  const path = "/app/logs/requests";

  return (
    <>
      <LogsHeader active="requests" />
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <FilterBar
            values={{ ok }}
            fields={[
              {
                kind: "select",
                name: "ok",
                label: "Result",
                all: "All requests",
                options: [
                  ["true", "Succeeded"],
                  ["false", "Errors"],
                ],
              },
            ]}
          />
          <p className="text-xs text-muted-foreground">Bodies are kept 7 days with message text hidden; the rest for 30 days.</p>
        </div>
        {page.requests.length ? (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Call</TableHead>
                  <TableHead className="text-center">Result</TableHead>
                  <TableHead className="@max-2xl:hidden">From</TableHead>
                  <TableHead className="text-center @max-lg:hidden">Time</TableHead>
                  <TableHead className="pr-4 text-center">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.requests.map((x) => (
                  <LinkRow key={x.id} href={`${path}/${x.id}`}>
                    <TableCell className="pl-4 font-mono text-xs">{x.operation}</TableCell>
                    <TableCell className="text-center">
                      <StatusDot tone={x.ok ? "ok" : "bad"}>{x.ok ? "OK" : (x.error_code ?? "Error")}</StatusDot>
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-muted-foreground @max-2xl:hidden">{x.credential_label}</TableCell>
                    <TableCell className="text-center whitespace-nowrap text-muted-foreground tabular-nums @max-lg:hidden">{ms(x.duration_ms)}</TableCell>
                    <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={x.created_at} /></TableCell>
                  </LinkRow>
                ))}
              </TableBody>
            </Table>
            <Pager next={page.next_before ? withQuery(path, { ok, before: page.next_before }) : null} first={before ? withQuery(path, { ok }) : null} />
          </div>
        ) : (
          <EmptyState icon={Code} title="No API requests" description={ok || before ? "Nothing matches this filter." : "Calls from your AI apps and API keys show up here."} />
        )}
      </div>
    </>
  );
}
