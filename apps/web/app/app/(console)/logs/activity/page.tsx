import { History } from "lucide-react";
import { EmptyState } from "@/components/console/empty-state";
import { LogsHeader } from "@/components/console/logs-header";
import { Pager } from "@/components/console/pager";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { ago, dateTime } from "@/lib/format";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { ActivityPage } from "@/lib/types";

export const metadata = { title: "Activity" };

export default async function ActivityLogPage({ searchParams }: { searchParams: SearchParams }) {
  const before = one((await searchParams).before);
  const page = await api<ActivityPage>(withQuery("/activity", { before }), { next: "/app/logs/activity" });

  return (
    <>
      <LogsHeader active="activity" />
      {page.entries.length ? (
        <div className="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">What</TableHead>
                <TableHead>Who</TableHead>
                <TableHead className="@max-2xl:hidden">Target</TableHead>
                <TableHead className="pr-4 text-center">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.entries.map((a) => {
                const detail = a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail) : null;
                return (
                  <TableRow key={a.id}>
                    <TableCell className="w-full max-w-0 pl-4">
                      <p className="truncate font-mono text-xs" title={a.action}>{a.action}</p>
                      {detail && (
                        <p className="truncate text-xs text-muted-foreground" title={detail}>
                          {detail}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="max-w-40 truncate" title={a.actor_label}>{a.actor_label}</TableCell>
                    <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground @max-2xl:hidden">{a.target ?? ""}</TableCell>
                    <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground" title={dateTime(a.created_at)}>
                      {ago(a.created_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pager next={page.next_before ? withQuery("/app/logs/activity", { before: page.next_before }) : null} first={before ? "/app/logs/activity" : null} />
        </div>
      ) : (
        <EmptyState icon={History} title="No activity yet" description="Changes made by your agents, your team and our guardrails show up here." />
      )}
    </>
  );
}
