"use client";

import { FileText, Pause, Play, RotateCw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { RowMenu } from "@/components/console/row-menu";
import { type Secret, SecretDialog } from "@/components/console/secret-dialog";
import { endpointHealth, StatusDot } from "@/components/console/status";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, dateTime } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Endpoint, WebhookTest } from "@/lib/types";

type Pending = { kind: "delete" | "rotate"; ep: Endpoint } | null;

export function EndpointsTable({ endpoints, canManage }: { endpoints: Endpoint[]; canManage: boolean }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<Pending>(null);
  const [secret, setSecret] = useState<Secret | null>(null);

  const sendTest = async (ep: Endpoint) => {
    const id = toast.loading(`Sending a test event to ${ep.host}…`);
    try {
      const r = await mutate<WebhookTest>("POST", `/webhooks/${ep.id}/test`);
      if (r.ok) toast.success(`Test delivered to ${ep.host}`, { id, description: `HTTP ${r.status_code}${r.duration_ms != null ? ` in ${r.duration_ms} ms` : ""}` });
      else toast.error(`Test to ${ep.host} failed`, { id, description: r.error ?? (r.status_code ? `Your server answered HTTP ${r.status_code}.` : "No response.") });
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message, { id });
    }
  };

  const setStatus = async (ep: Endpoint, status: "active" | "paused") => {
    try {
      await mutate("PATCH", `/webhooks/${ep.id}`, { status });
      toast.success(status === "paused" ? `Paused ${ep.host}. Events wait until you resume.` : `Resumed ${ep.host}.`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const onConfirm = async () => {
    if (!confirm) return;
    const { kind, ep } = confirm;
    if (kind === "delete") {
      await mutate("DELETE", `/webhooks/${ep.id}`);
      toast.success(`Deleted ${ep.host}.`);
    } else {
      const r = await mutate<{ secret: string; previous_secret_valid_until: string | null }>("POST", `/webhooks/${ep.id}/rotate-secret`);
      setSecret({
        title: "New signing secret",
        description: r.previous_secret_valid_until
          ? `The old secret keeps working until ${dateTime(r.previous_secret_valid_until)}, so you have time to update ${ep.host}.`
          : `Update ${ep.host} to verify with this secret.`,
        value: r.secret,
      });
    }
    router.refresh();
  };

  return (
    <>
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
              return (
                <TableRow key={ep.id}>
                  <TableCell className="max-w-0 pl-4 sm:max-w-none">
                    <p className="truncate font-medium" title={ep.url}>
                      {ep.host}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{ep.status === "disabled" && ep.disabled_reason ? ep.disabled_reason : (ep.description ?? ep.url)}</p>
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
                          <DropdownMenuItem onSelect={() => sendTest(ep)}>
                            <Send />
                            Send test event
                          </DropdownMenuItem>
                          {ep.status === "active" ? (
                            <DropdownMenuItem onSelect={() => setStatus(ep, "paused")}>
                              <Pause />
                              Pause
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => setStatus(ep, "active")}>
                              <Play />
                              Resume
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onSelect={() => setConfirm({ kind: "rotate", ep })}>
                            <RotateCw />
                            Rotate secret
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: "delete", ep })}>
                            <Trash2 />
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

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.kind === "delete" ? `Delete ${confirm.ep.host}?` : "Rotate signing secret?"}
        description={
          confirm?.kind === "delete"
            ? "We stop sending events to this URL right away. Deliveries still waiting are cancelled. This can't be undone."
            : "You'll get a new secret. The old one keeps working for 24 hours so you can update your server without missing events."
        }
        confirmLabel={confirm?.kind === "delete" ? "Delete endpoint" : "Rotate secret"}
        destructive={confirm?.kind === "delete"}
        onConfirm={onConfirm}
      />
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}
