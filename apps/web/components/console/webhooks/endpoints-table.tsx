"use client";

import { AskMenuItem } from "@/components/console/ask";
import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { RowMenu } from "@/components/console/row-menu";
import { SecretDialog, type Secret } from "@/components/console/secret-dialog";
import { endpointHealth, StatusDot } from "@/components/console/status";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { mutate } from "@/lib/mutate";
import type { Endpoint, WebhookTest } from "@/lib/types";
import { FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { When } from "@/components/console/when";

/**
 * Test, pause, rotate and delete act on the row directly (the webhook_* MCP tools do the same).
 * Working out why an endpoint fails is judgement, so that one goes to the agent.
 */
export function EndpointsTable({ endpoints, canManage }: { endpoints: Endpoint[]; canManage: boolean }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<{ ep: Endpoint; kind: "rotate" | "delete" } | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const test = async (ep: Endpoint) => {
    const id = toast.loading(`Sending a test event to ${ep.host}…`);
    try {
      const t = await mutate<WebhookTest>("POST", `/webhooks/${ep.id}/test`);
      if (t.ok) toast.success(`${ep.host} answered ${t.status_code}${t.duration_ms != null ? ` in ${t.duration_ms} ms` : ""}.`, { id });
      else toast.error(`${ep.host} didn't accept it: ${t.error ?? `HTTP ${t.status_code}`}. It will be retried like any delivery.`, { id });
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message, { id });
    }
  };

  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Endpoint</TableHead>
              <TableHead className="text-center">Health</TableHead>
              <TableHead className="text-center @max-lg:hidden">Events</TableHead>
              <TableHead className="text-center @max-2xl:hidden">Last success</TableHead>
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
                  <TableCell className="text-center">
                    <StatusDot tone={tone}>{label}</StatusDot>
                  </TableCell>
                  <TableCell className="text-center @max-lg:hidden" title={ep.event_types.join(", ")}>
                    {ep.event_types.length ? `${ep.event_types.length} type${ep.event_types.length === 1 ? "" : "s"}` : "All"}
                  </TableCell>
                  <TableCell className="text-center text-muted-foreground @max-2xl:hidden"><When at={ep.last_success_at} fallback="None yet" /></TableCell>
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
                          {ep.status === "active" && <DropdownMenuItem onSelect={() => test(ep)}>Send test event</DropdownMenuItem>}
                          <DropdownMenuItem
                            onSelect={() =>
                              run(
                                () => mutate("PATCH", `/webhooks/${ep.id}`, { status: ep.status === "active" ? "paused" : "active" }),
                                ep.status === "active" ? `Paused ${ep.host}. Events wait until you resume it.` : `Resumed ${ep.host}.`,
                              )
                            }
                          >
                            {ep.status === "active" ? "Pause" : "Resume"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setConfirm({ ep, kind: "rotate" })}>Rotate secret</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ ep, kind: "delete" })}>
                            Delete
                          </DropdownMenuItem>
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
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          destructive={confirm.kind === "delete"}
          title={confirm.kind === "delete" ? `Delete ${confirm.ep.host}?` : `Rotate the signing secret for ${confirm.ep.host}?`}
          description={
            confirm.kind === "delete"
              ? "It stops getting events right away, and its pending deliveries are dropped. This can't be undone."
              : "You get a new secret to verify signatures with. The old one keeps working for 24 hours so you can switch over."
          }
          confirmLabel={confirm.kind === "delete" ? "Delete endpoint" : "Rotate secret"}
          onConfirm={async () => {
            const { ep, kind } = confirm;
            if (kind === "delete") {
              await mutate("DELETE", `/webhooks/${ep.id}`);
              toast.success(`Deleted ${ep.host}.`);
            } else {
              const out = await mutate<{ secret: string }>("POST", `/webhooks/${ep.id}/rotate-secret`);
              setSecret({ title: "New signing secret", description: `For ${ep.url}. Update your server to verify with it.`, value: out.secret });
            }
            router.refresh();
          }}
        />
      )}
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}
