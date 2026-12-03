"use client";

import { useState } from "react";
import { toast } from "sonner";
import { StatusDot } from "@/components/console/status";
import { useAction } from "@/components/console/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Suppression } from "@/lib/types";
import { actorLabel, REASON_LABEL, REASON_TONE, SCOPE_LABEL } from "./labels";

const display = (e: Suppression) => (/^\d+$/.test(e.wa_id) ? `+${e.wa_id}` : e.wa_id);

export function EntriesTable({ entries, canManage }: { entries: Suppression[]; canManage: boolean }) {
  const [removing, setRemoving] = useState<Suppression | null>(null);
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Number</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead className="max-sm:hidden">Blocks</TableHead>
              <TableHead className="max-md:hidden">Added by</TableHead>
              <TableHead className={canManage ? "" : "pr-4 text-right"}>Since</TableHead>
              {canManage && <TableHead className="pr-4" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={`${e.customer_id}-${e.since}`}>
                <TableCell className="max-w-0 pl-4 sm:max-w-none">
                  <p className="font-mono text-sm">{display(e)}</p>
                  <p className="max-w-64 truncate text-xs text-muted-foreground" title={e.source}>
                    {e.source}
                  </p>
                </TableCell>
                <TableCell>
                  <StatusDot tone={REASON_TONE[e.reason]}>{REASON_LABEL[e.reason]}</StatusDot>
                </TableCell>
                <TableCell className="text-muted-foreground max-sm:hidden">{SCOPE_LABEL[e.scope]}</TableCell>
                <TableCell className="max-w-48 truncate text-muted-foreground max-md:hidden">{actorLabel(e.added_by)}</TableCell>
                <TableCell className={canManage ? "text-muted-foreground" : "pr-4 text-right text-muted-foreground"}>{ago(e.since)}</TableCell>
                {canManage && (
                  <TableCell className="pr-4 text-right">
                    <Button variant="ghost" size="sm" onClick={() => setRemoving(e)}>
                      Remove
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <RemoveDialog entry={removing} onClose={() => setRemoving(null)} />
    </>
  );
}

function RemoveDialog({ entry, onClose }: { entry: Suppression | null; onClose: () => void }) {
  const { run, pending, error, clearError } = useAction();
  const submit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const reason = String(new FormData(ev.currentTarget).get("reason")).trim();
    const r = await run(() => mutate<{ wa_id: string; warning?: string }>("POST", "/suppressions/lift", { wa_id: entry!.wa_id, reason }));
    if (!r.ok) return;
    if (r.data.warning) toast.warning(`Removed ${display(entry!)}`, { description: r.data.warning, duration: 15_000 });
    else toast.success(`Removed ${display(entry!)}. Your numbers can message them again.`);
    onClose();
  };
  return (
    <Dialog
      open={!!entry}
      onOpenChange={(o) => {
        if (!o) {
          clearError();
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {entry && display(entry)}?</DialogTitle>
          <DialogDescription>
            Only if they asked to hear from you again, or were added by mistake. Messaging people who asked to stop lowers your quality rating. This is recorded in Activity.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-6">
          <Field>
            <FieldLabel htmlFor="lift-reason">Why</FieldLabel>
            <Input id="lift-reason" name="reason" required minLength={3} maxLength={500} autoFocus placeholder="e.g. Re-subscribed on our website" />
            {error && <FieldError>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Spinner />}
              Remove from list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
