import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Chat } from "@/lib/types";
import { ContactAvatar } from "./contact-avatar";
import { LinkRow } from "./link-row";
import { StatusDot } from "./status";
import { When } from "./when";

/** "5h left" until the 24-hour window closes. */
function left(iso: string | null, now = Date.now()) {
  if (!iso) return "Open";
  const m = Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}h left` : `${m}m left`;
}

/**
 * Conversations, newest activity first. A row opens that contact's messages in Logs. "Window" is the
 * 24-hour customer-service window: while it's open you can reply with any message, not just a template.
 */
export function ChatsTable({ chats, showNumber, footer }: { chats: Chat[]; showNumber: boolean; footer?: React.ReactNode }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Contact</TableHead>
            {/* Last message takes the spare width; the short columns after it size to their content. */}
            <TableHead className="w-full @max-lg:hidden">Last message</TableHead>
            <TableHead className="w-px text-center @max-xl:hidden">Window</TableHead>
            {showNumber && <TableHead className="w-px text-center @max-3xl:hidden">Number</TableHead>}
            <TableHead className="w-px text-center @max-4xl:hidden">First contacted</TableHead>
            <TableHead className="w-px pr-4 text-center">Last activity</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {chats.map((c) => {
            const m = c.last_message;
            const title = c.name ?? c.username ?? c.contact ?? "Unknown";
            return (
              <LinkRow key={c.id} className="[&>td]:align-middle" href={c.wa_id ? `/app/logs?contact=${encodeURIComponent(c.wa_id)}` : m ? `/app/logs/messages/${m.id}` : "/app/logs"}>
                <TableCell className="pl-4 max-sm:w-full">
                  <div className="flex items-center gap-2.5">
                    <ContactAvatar seed={c.wa_id ?? c.contact ?? c.id} name={c.name ?? c.username} group={c.kind === "group"} />
                    <span className="min-w-0">
                      <span className="block max-w-[14rem] truncate font-medium max-sm:max-w-[11rem]">{title}</span>
                      {title !== c.contact && c.contact && <span className="block text-xs text-muted-foreground tabular-nums @max-lg:hidden">{c.contact}</span>}
                      {m && <span className="block max-w-[11rem] truncate text-xs text-muted-foreground sm:hidden">{m.preview}</span>}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="w-full max-w-0 @max-lg:hidden">
                  {m ? (
                    <span className="flex items-center gap-1.5">
                      {m.direction === "in" ? (
                        <ArrowDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-label="Received" />
                      ) : (
                        <ArrowUpRight className="size-3.5 shrink-0" aria-label={m.direction === "echo" ? "Sent from the app" : "Sent"} />
                      )}
                      <span className="truncate">{m.preview}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">No messages</span>
                  )}
                </TableCell>
                <TableCell className="text-center whitespace-nowrap @max-xl:hidden">
                  {/* The dot says open or closed; the tooltip spells it out. */}
                  {c.window_open ? (
                    <span title={`24-hour window open: reply with any message${c.window_closes_at ? ` for ${left(c.window_closes_at).replace(" left", "")} more` : ""}`}>
                      <StatusDot tone="ok">{left(c.window_closes_at)}</StatusDot>
                    </span>
                  ) : (
                    <span title="24-hour window closed: you can only send a template until they reply">
                      <StatusDot tone="muted">Closed</StatusDot>
                    </span>
                  )}
                </TableCell>
                {showNumber && (
                  <TableCell className="text-center whitespace-nowrap text-muted-foreground tabular-nums @max-3xl:hidden">
                    {c.number?.display_phone_number ?? c.number?.phone_number_id ?? "—"}
                  </TableCell>
                )}
                <TableCell className="text-center whitespace-nowrap text-muted-foreground @max-4xl:hidden"><When at={c.first_contacted_at} /></TableCell>
                <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={c.last_activity_at} /></TableCell>
              </LinkRow>
            );
          })}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}
