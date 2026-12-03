"use client";

import { AskMenuItem } from "@/components/console/ask";
import { RowMenu } from "@/components/console/row-menu";
import { endpointHealth, StatusDot } from "@/components/console/status";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import type { Endpoint } from "@/lib/types";
import { FileText } from "lucide-react";
import Link from "next/link";

export function EndpointsTable({ endpoints, canManage }: { endpoints: Endpoint[]; canManage: boolean }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Endpoint</TableHead>
            <TableHead>Health</TableHead>
            <TableHead className="max-sm:hidden">Events</TableHead>
            <TableHead className="max-md:hidden">Last success</TableHead>
            <TableHead className="w-12 pr-4" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {endpoints.map((ep) => {
            const [tone, label] = endpointHealth(ep);
            const which = `the webhook endpoint ${ep.url} (${ep.id})`;
            return (
              <TableRow key={ep.id}>
                <TableCell className="max-w-0 pl-4 sm:max-w-none">
                  <p className="truncate font-medium" title={ep.url}>
                    {ep.host}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {ep.status === "disabled" && ep.disabled_reason ? ep.disabled_reason : (ep.description ?? ep.url)}
                  </p>
                </TableCell>
                <TableCell>
                  <StatusDot tone={tone}>{label}</StatusDot>
                </TableCell>
                <TableCell className="max-sm:hidden" title={ep.event_types.join(", ")}>
                  {ep.event_types.length ? `${ep.event_types.length} type${ep.event_types.length === 1 ? "" : "s"}` : "All"}
                </TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">{ep.last_success_at ? ago(ep.last_success_at) : "Never"}</TableCell>
                <TableCell className="pr-4 text-right">
                  <RowMenu label={`Actions for ${ep.host}`}>
                    <DropdownMenuItem asChild>
                      <Link href={`/app/logs/webhooks?endpoint=${encodeURIComponent(ep.id)}`}>
                        <FileText />
                        Delivery logs
                      </Link>
                    </DropdownMenuItem>
                    {canManage && (
                      <>
                        <DropdownMenuSeparator />
                        {ep.health === "failing" || ep.health === "disabled" ? (
                          <AskMenuItem prompt={`${which} is ${ep.health}. Look at its recent deliveries and tell me why.`}>Why is it failing?</AskMenuItem>
                        ) : null}
                        <AskMenuItem prompt={`Send a test event to ${which} and tell me what came back.`}>Send test event</AskMenuItem>
                        <AskMenuItem prompt={ep.status === "active" ? `Pause ${which}.` : `Resume ${which}.`}>
                          {ep.status === "active" ? "Pause" : "Resume"}
                        </AskMenuItem>
                        <AskMenuItem prompt={`Rotate the signing secret for ${which}.`}>Rotate secret</AskMenuItem>
                        <DropdownMenuSeparator />
                        <AskMenuItem prompt={`Delete ${which}.`} destructive>
                          Delete
                        </AskMenuItem>
                      </>
                    )}
                  </RowMenu>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
