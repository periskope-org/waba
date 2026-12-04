import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import type { Message } from "@/lib/types";
import { LinkRow } from "./link-row";
import { MessageStatus } from "./status";

export function MessagesTable({ messages, footer }: { messages: Message[]; footer?: React.ReactNode }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Contact</TableHead>
            <TableHead>Message</TableHead>
            <TableHead className="max-sm:hidden">Status</TableHead>
            <TableHead className="pr-4 text-right">When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {messages.map((m) => (
            <LinkRow key={m.id} href={`/app/logs/messages/${m.id}`}>
              <TableCell className="pl-4">
                <span className="inline-flex items-center gap-2 font-mono text-xs">
                  {m.direction === "in" ? <ArrowDownLeft className="size-3.5 text-muted-foreground" aria-label="Received" /> : <ArrowUpRight className="size-3.5" aria-label="Sent" />}
                  {m.contact}
                </span>
              </TableCell>
              <TableCell className="max-w-0 w-full">
                <p className="truncate">{m.preview}</p>
                {m.error_title && <p className="truncate text-xs text-destructive">{m.error_title}</p>}
              </TableCell>
              <TableCell className="max-sm:hidden">
                <MessageStatus status={m.status} />
              </TableCell>
              <TableCell className="pr-4 text-right whitespace-nowrap text-muted-foreground">{ago(m.created_at)}</TableCell>
            </LinkRow>
          ))}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}
