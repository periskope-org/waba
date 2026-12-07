import { ArrowDownLeft, ArrowUpRight, Users } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import type { Chat } from "@/lib/types";
import { LinkRow } from "./link-row";
import { StatusDot } from "./status";

/** "5h left" until the 24-hour window closes. */
function left(iso: string | null, now = Date.now()) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}h left` : `${m}m left`;
}

const initials = (c: Chat) =>
  (c.name ?? c.username ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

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
            <TableHead className="max-sm:hidden">Last message</TableHead>
            <TableHead className="max-md:hidden">Window</TableHead>
            {showNumber && <TableHead className="max-lg:hidden">Number</TableHead>}
            <TableHead className="max-lg:hidden @max-4xl:hidden">First contacted</TableHead>
            <TableHead className="pr-4 text-right">Last activity</TableHead>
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
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-secondary-foreground">
                      {c.kind === "group" ? <Users className="size-3.5" /> : initials(c) || "#"}
                    </span>
                    <span className="min-w-0">
                      <span className="block max-w-[14rem] truncate font-medium max-sm:max-w-[11rem]">{title}</span>
                      {title !== c.contact && c.contact && <span className="block text-xs text-muted-foreground tabular-nums max-sm:hidden">{c.contact}</span>}
                      {m && <span className="block max-w-[11rem] truncate text-xs text-muted-foreground sm:hidden">{m.preview}</span>}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="w-full max-w-0 max-sm:hidden">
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
                <TableCell className="whitespace-nowrap max-md:hidden">
                  {c.window_open ? (
                    <StatusDot tone="ok">Open · {left(c.window_closes_at)}</StatusDot>
                  ) : (
                    <StatusDot tone="muted">Closed</StatusDot>
                  )}
                </TableCell>
                {showNumber && (
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums max-lg:hidden">
                    {c.number?.display_phone_number ?? c.number?.phone_number_id ?? "—"}
                  </TableCell>
                )}
                <TableCell className="whitespace-nowrap text-muted-foreground max-lg:hidden @max-4xl:hidden">{ago(c.first_contacted_at)}</TableCell>
                <TableCell className="pr-4 text-right whitespace-nowrap text-muted-foreground">{ago(c.last_activity_at)}</TableCell>
              </LinkRow>
            );
          })}
        </TableBody>
      </Table>
      {footer}
    </div>
  );
}
