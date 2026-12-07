import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Message } from "@/lib/types";
import { LinkRow } from "./link-row";
import { MessageStatus } from "./status";
import { When } from "@/components/console/when";

export function MessagesTable({ messages, footer }: { messages: Message[]; footer?: React.ReactNode }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Contact</TableHead>
            <TableHead>Message</TableHead>
            <TableHead className="text-center @max-lg:hidden">Status</TableHead>
            <TableHead className="pr-4 text-center">When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {messages.map((m) => (
            <LinkRow key={m.id} href={`/app/logs/messages/${m.id}`}>
              <TableCell className="pl-4">
                <span className="whitespace-nowrap tabular-nums">
                  {m.direction === "in" ? (
                    <ArrowDownLeft className="mr-2 inline-block size-3.5 align-[-2px] text-muted-foreground" aria-label="Received" />
                  ) : (
                    <ArrowUpRight className="mr-2 inline-block size-3.5 align-[-2px]" aria-label="Sent" />
                  )}
                  {m.contact}
                </span>
              </TableCell>
              <TableCell className="max-w-0 w-full">
                <p className="truncate">{m.preview}</p>
                {m.error_title && <p className="truncate text-xs text-destructive">{m.error_title}</p>}
              </TableCell>
              <TableCell className="text-center @max-lg:hidden">
                <MessageStatus status={m.status} />
              </TableCell>
              <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={m.created_at} /></TableCell>
            </LinkRow>
          ))}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}
