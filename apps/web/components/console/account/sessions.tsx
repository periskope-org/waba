"use client";

import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateTime } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Session } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { When } from "@/components/console/when";

/** Signing out is a security action, so it stays a direct button rather than going through the assistant. */
export function SignOutOthers() {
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
        title="Sign out every other session?"
        description="Every other browser and device is signed out right away. This one stays signed in."
        confirmLabel="Sign out others"
        onConfirm={async () => {
          await mutate("POST", "/account/sessions/end-others");
          toast.success("Signed out of every other session.");
          router.refresh();
        }}
      />
    </>
  );
}

export function SessionsTable({ sessions }: { sessions: Session[] }) {
  const router = useRouter();
  const [ending, setEnding] = useState<Session | null>(null);
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Device</TableHead>
              <TableHead className="@max-lg:hidden">IP address</TableHead>
              <TableHead className="text-center">Last seen</TableHead>
              <TableHead className="w-12 pr-4" />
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
                <TableCell className="font-mono text-xs text-muted-foreground @max-lg:hidden">{s.ip ?? "—"}</TableCell>
                <TableCell className="text-center text-muted-foreground">{s.current ? "Now" : <When at={s.last_seen_at} />}</TableCell>
                <TableCell className="pr-4 text-right">
                  {!s.current && (
                    <Button variant="ghost" size="sm" onClick={() => setEnding(s)}>
                      Sign out
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog
        open={!!ending}
        onOpenChange={(o) => !o && setEnding(null)}
        title={`Sign out ${ending?.device}?`}
        description="That device is signed out right away."
        confirmLabel="Sign out"
        onConfirm={async () => {
          await mutate("POST", `/account/sessions/${ending!.id}/end`);
          toast.success(`Signed out ${ending!.device}.`);
          router.refresh();
        }}
      />
    </>
  );
}
