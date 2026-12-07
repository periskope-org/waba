"use client";

import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Ban, Unplug } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { ApiKey, ConnectedApp } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { When } from "@/components/console/when";

export function KeysTable({ keys, canManage }: { keys: ApiKey[]; canManage: boolean }) {
  const router = useRouter();
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Name</TableHead>
              <TableHead className="@max-lg:hidden">Key</TableHead>
              <TableHead className="@max-lg:hidden">Access</TableHead>
              <TableHead className="text-center @max-2xl:hidden">Last used</TableHead>
              {canManage && <TableHead className="w-px pr-4"><span className="sr-only">Actions</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map((k) => (
              <TableRow key={k.id} className="[&>td]:align-middle">
                <TableCell className="pl-4">
                  <p className="font-medium">{k.name}</p>
                  <p className="text-xs text-muted-foreground">Created {ago(k.created_at)}</p>
                </TableCell>
                <TableCell className="font-mono text-[12.5px] @max-lg:hidden">{k.prefix}…</TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground @max-lg:hidden" title={k.scopes.join(", ")}>
                  {k.full_access ? "Full access" : k.scopes.join(", ")}
                </TableCell>
                <TableCell className="text-center text-muted-foreground @max-2xl:hidden"><When at={k.last_used_at} fallback="Not used yet" /></TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <Button variant="destructive" size="sm" onClick={() => setRevoking(k)} aria-label={`Revoke the key “${k.name}”`}>
                      <Ban />
                      Revoke
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Revoke “${revoking?.name}”?`}
        description={
          <>
            Anything using <span className="font-mono text-foreground">{revoking?.prefix}…</span> stops working right away. This can&rsquo;t be undone: you&rsquo;d
            create a new key instead.
          </>
        }
        confirmLabel="Revoke key"
        onConfirm={async () => {
          await mutate("POST", `/api-keys/${revoking!.id}/revoke`);
          toast.success(`Revoked “${revoking!.name}”.`);
          router.refresh();
        }}
      />
    </>
  );
}

export function AppsTable({ apps, canManage }: { apps: ConnectedApp[]; canManage: boolean }) {
  const router = useRouter();
  const [revoking, setRevoking] = useState<ConnectedApp | null>(null);
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">App</TableHead>
              <TableHead className="@max-lg:hidden">Access</TableHead>
              <TableHead className="text-center">Approved</TableHead>
              {canManage && <TableHead className="w-px pr-4"><span className="sr-only">Actions</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {apps.map((a) => (
              <TableRow key={a.client_id} className="[&>td]:align-middle">
                <TableCell className="pl-4 font-medium">{a.name}</TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground @max-lg:hidden" title={a.scopes.join(", ")}>
                  {a.scopes.join(", ") || "—"}
                </TableCell>
                <TableCell className="text-center text-muted-foreground"><When at={a.last_authorized_at} /></TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <Button variant="destructive" size="sm" onClick={() => setRevoking(a)} aria-label={`Disconnect ${a.name}`}>
                      <Unplug />
                      Disconnect
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Disconnect “${revoking?.name}”?`}
        description="It loses access to this workspace right away. Someone can connect it again later."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          await mutate("POST", "/apps/revoke", { client_id: revoking!.client_id });
          toast.success(`Disconnected “${revoking!.name}”.`);
          router.refresh();
        }}
      />
    </>
  );
}
