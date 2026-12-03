import { Phone } from "lucide-react";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { LinkRow } from "@/components/console/link-row";
import { PageHeader } from "@/components/console/page-header";
import { numberStatus, quality, StatusDot, tierLabel } from "@/components/console/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import type { Home } from "@/lib/types";

export const metadata = { title: "Numbers" };

export default async function NumbersPage() {
  const { numbers } = await api<Home>("/home", { next: "/app/numbers" });
  return (
    <>
      <PageHeader
        title="Numbers"
        description="Every WhatsApp number in this workspace. Quality and limits come from Meta."
        action={<AskButton prompt="Connect another WhatsApp number to this workspace.">Connect a number</AskButton>}
      />
      {numbers.length ? (
        <div className="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Number</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="max-sm:hidden">Quality</TableHead>
                <TableHead className="max-md:hidden">Messaging limit</TableHead>
                <TableHead className="text-right max-lg:hidden">Received · 24h</TableHead>
                <TableHead className="text-right max-lg:hidden">Failed · 24h</TableHead>
                <TableHead className="pr-4 text-right">Sent · 24h</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {numbers.map((n) => {
                const [st, stLabel] = numberStatus(n.status);
                const [q, qLabel] = quality(n.quality_rating);
                return (
                  <LinkRow key={n.id} href={`/app/numbers/${n.phone_number_id}`}>
                    <TableCell className="max-w-0 pl-4 sm:max-w-none">
                      <p className="truncate font-medium">{n.verified_name ?? n.display_phone_number ?? n.phone_number_id}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {n.display_phone_number} · {n.mode === "coexistence" ? "Coexistence" : "Cloud API"}
                        {n.waba?.name && <span className="max-md:hidden"> · {n.waba.name}</span>}
                      </p>
                    </TableCell>
                    <TableCell>
                      <StatusDot tone={st}>{stLabel}</StatusDot>
                    </TableCell>
                    <TableCell className="max-sm:hidden">
                      <StatusDot tone={q}>{qLabel}</StatusDot>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-md:hidden">{tierLabel(n.messaging_limit)}</TableCell>
                    <TableCell className="text-right tabular-nums max-lg:hidden">{num(n.received_24h)}</TableCell>
                    <TableCell className="text-right tabular-nums max-lg:hidden">{num(n.failed_24h)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{num(n.sent_24h)}</TableCell>
                  </LinkRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={Phone}
          title="No WhatsApp numbers yet"
          description="Your agent connects one: you log in with Facebook and pick a new number, or keep your WhatsApp Business app number."
          action={<AskButton prompt="Connect a WhatsApp number to this workspace." variant="outline">Ask agent to connect a number</AskButton>}
        />
      )}
    </>
  );
}
