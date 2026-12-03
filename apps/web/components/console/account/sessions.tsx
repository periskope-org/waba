"use client";

import { AskMenuItem } from "@/components/console/ask";
import { RowMenu } from "@/components/console/row-menu";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, dateTime } from "@/lib/format";
import type { Session } from "@/lib/types";

export function SessionsTable({ sessions }: { sessions: Session[] }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Device</TableHead>
            <TableHead className="max-sm:hidden">IP address</TableHead>
            <TableHead>Last seen</TableHead>
            <TableHead className="w-12 pr-4" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sessions.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="pl-4">
                <div className="flex items-center gap-2">
                  <span className="font-medium" title={s.user_agent ?? undefined}>
                    {s.device}
                  </span>
                  {s.current && <Badge variant="secondary">This device</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">Signed in {dateTime(s.created_at)}</p>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground max-sm:hidden">{s.ip ?? "—"}</TableCell>
              <TableCell className="text-muted-foreground">{s.current ? "Now" : ago(s.last_seen_at)}</TableCell>
              <TableCell className="pr-4 text-right">
                {!s.current && (
                  <RowMenu label={`Actions for ${s.device}`}>
                    <AskMenuItem prompt={`Sign out my session on ${s.device}${s.ip ? ` (${s.ip})` : ""}, id ${s.id}.`} destructive>
                      Sign out this device
                    </AskMenuItem>
                  </RowMenu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
