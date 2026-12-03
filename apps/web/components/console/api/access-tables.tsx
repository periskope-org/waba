"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { ApiKey, ConnectedApp } from "@/lib/types";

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
              <TableHead>Key</TableHead>
              <TableHead className="max-sm:hidden">Access</TableHead>
              <TableHead className="max-md:hidden">Last used</TableHead>
              {canManage && <TableHead className="pr-4" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map((k) => (
              <TableRow key={k.id}>
                <TableCell className="pl-4">
                  <p className="font-medium">{k.name}</p>
                  <p className="text-xs text-muted-foreground">Created {ago(k.created_at)}</p>
                </TableCell>
                <TableCell className="font-mono text-xs">{k.prefix}…</TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground max-sm:hidden" title={k.scopes.join(", ")}>
                  {k.full_access ? "Full access" : k.scopes.join(", ")}
                </TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">{k.last_used_at ? ago(k.last_used_at) : "Never"}</TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <Button variant="ghost" size="sm" onClick={() => setRevoking(k)}>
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
        description="Anything using this key stops working right away. This can't be undone."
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
              <TableHead className="max-sm:hidden">Access</TableHead>
              <TableHead>Approved</TableHead>
              {canManage && <TableHead className="pr-4" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {apps.map((a) => (
              <TableRow key={a.client_id}>
                <TableCell className="pl-4 font-medium">{a.name}</TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground max-sm:hidden" title={a.scopes.join(", ")}>
                  {a.scopes.join(", ") || "—"}
                </TableCell>
                <TableCell className="text-muted-foreground">{ago(a.last_authorized_at)}</TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <Button variant="ghost" size="sm" onClick={() => setRevoking(a)}>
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
        title={`Disconnect ${revoking?.name}?`}
        description="It's signed out right away. To use it again, someone has to reconnect it and approve access."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          await mutate("POST", "/apps/revoke", { client_id: revoking!.client_id });
          toast.success(`Disconnected ${revoking!.name}.`);
          router.refresh();
        }}
      />
    </>
  );
}
