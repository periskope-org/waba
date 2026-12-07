"use client";

import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { RowMenu } from "@/components/console/row-menu";
import { StatusDot } from "@/components/console/status";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { mutate } from "@/lib/mutate";
import type { Suppression } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { actorLabel, REASON_LABEL, REASON_TONE, SCOPE_LABEL } from "./labels";
import { When } from "@/components/console/when";

const display = (e: Suppression) => (/^\d+$/.test(e.wa_id) ? `+${e.wa_id}` : e.wa_id);

// People who asked not to be contacted: removing them needs their say-so, not just ours.
const CUSTOMER_ASKED = new Set(["opted_out", "blocked", "complaint", "erased"]);

/** Removing someone is direct, with the reason the audit log needs (the suppression_remove MCP tool does the same). */
export function EntriesTable({ entries, canManage }: { entries: Suppression[]; canManage: boolean }) {
  const router = useRouter();
  const [lifting, setLifting] = useState<Suppression | null>(null);
  const [reason, setReason] = useState("");
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Number</TableHead>
              <TableHead className="text-center">Reason</TableHead>
              <TableHead className="text-center @max-lg:hidden">Blocks</TableHead>
              <TableHead className="@max-2xl:hidden">Added by</TableHead>
              <TableHead className={canManage ? "text-center" : "pr-4 text-center"}>Since</TableHead>
              {canManage && <TableHead className="w-12 pr-4" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={`${e.customer_id}-${e.since}`}>
                <TableCell className="max-w-0 pl-4 sm:max-w-none">
                  <p className="tabular-nums">{display(e)}</p>
                  <p className="max-w-64 truncate text-xs text-muted-foreground" title={e.source}>
                    {e.source}
                  </p>
                </TableCell>
                <TableCell className="text-center">
                  <StatusDot tone={REASON_TONE[e.reason]}>{REASON_LABEL[e.reason]}</StatusDot>
                </TableCell>
                <TableCell className="text-center text-muted-foreground @max-lg:hidden">{SCOPE_LABEL[e.scope]}</TableCell>
                <TableCell className="max-w-48 truncate text-muted-foreground @max-2xl:hidden">{actorLabel(e.added_by)}</TableCell>
                <TableCell className={canManage ? "text-center text-muted-foreground" : "pr-4 text-center text-muted-foreground"}><When at={e.since} /></TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <RowMenu label={`Actions for ${display(e)}`}>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          setReason("");
                          setLifting(e);
                        }}
                      >
                        Remove from list
                      </DropdownMenuItem>
                    </RowMenu>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {lifting && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setLifting(null)}
          title={`Take ${display(lifting)} off the blocklist?`}
          description={
            CUSTOMER_ASKED.has(lifting.reason)
              ? `They're on it because of: ${REASON_LABEL[lifting.reason].toLowerCase()} (${lifting.source}). Only remove them if they asked to hear from you again.`
              : `They can get ${lifting.scope === "marketing" ? "marketing " : ""}messages from you again right away.`
          }
          confirmLabel="Remove from list"
          disabled={reason.trim().length < 3}
          onConfirm={async () => {
            await mutate("POST", "/suppressions/lift", { wa_id: lifting.wa_id, reason: reason.trim() });
            toast.success(`Took ${display(lifting)} off the blocklist.`);
            router.refresh();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="lift-reason">Why? (kept in the activity log)</Label>
            <Textarea
              id="lift-reason"
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
              placeholder="e.g. They messaged us asking to get updates again."
            />
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
