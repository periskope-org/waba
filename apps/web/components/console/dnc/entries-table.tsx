"use client";

import { AskMenuItem } from "@/components/console/ask";
import { RowMenu } from "@/components/console/row-menu";
import { StatusDot } from "@/components/console/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import type { Suppression } from "@/lib/types";
import { actorLabel, REASON_LABEL, REASON_TONE, SCOPE_LABEL } from "./labels";

const display = (e: Suppression) => (/^\d+$/.test(e.wa_id) ? `+${e.wa_id}` : e.wa_id);

export function EntriesTable({ entries, canManage }: { entries: Suppression[]; canManage: boolean }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Number</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead className="max-sm:hidden">Blocks</TableHead>
            <TableHead className="max-md:hidden">Added by</TableHead>
            <TableHead className={canManage ? "" : "pr-4 text-right"}>Since</TableHead>
            {canManage && <TableHead className="w-12 pr-4" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((e) => (
            <TableRow key={`${e.customer_id}-${e.since}`}>
              <TableCell className="max-w-0 pl-4 sm:max-w-none">
                <p className="font-mono text-sm">{display(e)}</p>
                <p className="max-w-64 truncate text-xs text-muted-foreground" title={e.source}>
                  {e.source}
                </p>
              </TableCell>
              <TableCell>
                <StatusDot tone={REASON_TONE[e.reason]}>{REASON_LABEL[e.reason]}</StatusDot>
              </TableCell>
              <TableCell className="text-muted-foreground max-sm:hidden">{SCOPE_LABEL[e.scope]}</TableCell>
              <TableCell className="max-w-48 truncate text-muted-foreground max-md:hidden">{actorLabel(e.added_by)}</TableCell>
              <TableCell className={canManage ? "text-muted-foreground" : "pr-4 text-right text-muted-foreground"}>{ago(e.since)}</TableCell>
              {canManage && (
                <TableCell className="pr-4 text-right">
                  <RowMenu label={`Actions for ${display(e)}`}>
                    <AskMenuItem prompt={`Take ${display(e)} off the blocklist. Check why they're on it first, and ask me for the reason.`} destructive>
                      Remove from list
                    </AskMenuItem>
                  </RowMenu>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
