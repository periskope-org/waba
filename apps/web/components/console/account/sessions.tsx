"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, dateTime } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Session } from "@/lib/types";

export function EndOthers({ count }: { count: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Sign out other sessions
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Sign out other sessions?"
        description={`${count} other session${count === 1 ? "" : "s"} will be signed out. This browser stays signed in.`}
        confirmLabel="Sign out others"
        onConfirm={async () => {
          await mutate("POST", "/account/sessions/end-others");
          toast.success("Signed out your other sessions.");
          router.refresh();
        }}
      />
    </>
  );
}

export function SessionsTable({ sessions }: { sessions: Session[] }) {
  const router = useRouter();
  const [ending, setEnding] = useState<string | null>(null);

  const end = async (s: Session) => {
    setEnding(s.id);
    try {
      await mutate("POST", `/account/sessions/${s.id}/end`);
      toast.success(`Signed out ${s.device}.`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnding(null);
    }
  };

  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Device</TableHead>
            <TableHead className="max-sm:hidden">IP address</TableHead>
            <TableHead>Last seen</TableHead>
            <TableHead className="pr-4" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sessions.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="pl-4">
                <div className="flex items-center gap-2">
                  <span className="font-medium" title={s.user_agent ?? undefined}>
                    {s.device}
                  </span>
                  {s.current && <Badge variant="secondary">This device</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">Signed in {dateTime(s.created_at)}</p>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground max-sm:hidden">{s.ip ?? "—"}</TableCell>
              <TableCell className="text-muted-foreground">{s.current ? "Now" : ago(s.last_seen_at)}</TableCell>
              <TableCell className="pr-4 text-right">
                {!s.current && (
                  <Button variant="ghost" size="sm" disabled={ending === s.id} onClick={() => end(s)}>
                    End
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
