import { Megaphone } from "lucide-react";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { LinkRow } from "@/components/console/link-row";
import { PageHeader } from "@/components/console/page-header";
import { broadcastStatus, StatusDot } from "@/components/console/status";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import type { BroadcastRow } from "@/lib/types";
import { When } from "@/components/console/when";

export const metadata = { title: "Broadcasts" };

export default async function BroadcastsPage() {
  const { broadcasts } = await api<{ broadcasts: BroadcastRow[] }>("/broadcasts", { next: "/app/broadcasts" });

  return (
    <>
      <PageHeader
        title="Broadcasts"
        description="One template to many people. A test batch goes first, the rest is paced, and sending pauses if failures or opt-outs spike."
        action={<AskButton prompt="Create a new broadcast: help me pick a template and a list of people, then show me who gets it before starting.">New broadcast</AskButton>}
      />
      {broadcasts.length ? (
        <div className="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Broadcast</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="@max-2xl:hidden">Template</TableHead>
                <TableHead className="text-center @max-lg:hidden">Progress</TableHead>
                <TableHead className="pr-4 text-center">Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {broadcasts.map((b) => {
                const [tone, label] = broadcastStatus(b.status, b.paused_by);
                const done = b.sent + b.failed + b.skipped;
                return (
                  <LinkRow key={b.id} href={`/app/broadcasts/${b.id}`}>
                    <TableCell className="max-w-56 truncate pl-4 font-medium">{b.name}</TableCell>
                    <TableCell className="text-center">
                      <StatusDot tone={tone}>{label}</StatusDot>
                    </TableCell>
                    <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground @max-2xl:hidden">{b.template.name}</TableCell>
                    <TableCell className="min-w-36 text-center @max-lg:hidden">
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {num(b.sent)} sent / {num(b.recipients)}
                      </p>
                      <Progress value={b.recipients ? Math.round((done / b.recipients) * 100) : 0} className="mt-1.5" aria-label="Progress" />
                    </TableCell>
                    <TableCell className="pr-4 text-center whitespace-nowrap text-muted-foreground"><When at={b.created_at} /></TableCell>
                  </LinkRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={Megaphone}
          title="No broadcasts yet"
          description="Ask the assistant to send a template to a list. It drafts the broadcast, shows you who gets it, and starts it when you say so."
          action={<AskButton prompt="Send a WhatsApp template to a list of my customers as a broadcast." variant="outline">Start a broadcast</AskButton>}
        />
      )}
    </>
  );
}
