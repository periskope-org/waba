"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAction } from "@/components/console/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { mutate } from "@/lib/mutate";
import { SCOPE_LABEL } from "./labels";

type Result = { added: number; widened: number; already_listed: number; invalid: string[] };

const REASONS = [
  ["imported", "Imported list"],
  ["opted_out", "Asked to stop"],
  ["complaint", "Complaint"],
  ["manual", "Other"],
] as const;

export function AddNumbers() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"all" | "marketing">("all");
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>("imported");
  const { run, pending, error, clearError } = useAction();

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await run(() => mutate<Result>("POST", "/suppressions", { numbers: String(f.get("numbers")), scope, reason, source: String(f.get("source")).trim() }));
    if (!r.ok) return;
    const d = r.data;
    const summary = [`${d.added} added`, d.widened && `${d.widened} widened to everything`, d.already_listed && `${d.already_listed} already on the list`].filter(Boolean).join(" · ");
    if (d.invalid.length) {
      toast.warning(summary, { description: `${d.invalid.length} not valid: ${d.invalid.slice(0, 5).join(", ")}${d.invalid.length > 5 ? "…" : ""}`, duration: 10_000 });
    } else {
      toast.success(summary);
    }
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) clearError();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus />
          Add numbers
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add numbers</DialogTitle>
          <DialogDescription>Your numbers won’t message these people. Up to 1,000 at a time.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-6">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="dnc-numbers">Numbers</FieldLabel>
              <Textarea id="dnc-numbers" name="numbers" rows={5} required autoFocus className="font-mono" placeholder={"+91 98765 43210\n+1 415 555 0123"} />
              <FieldDescription>One per line, with country code.</FieldDescription>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dnc-scope">Block</FieldLabel>
                <Select value={scope} onValueChange={(v) => setScope(v as "all" | "marketing")}>
                  <SelectTrigger id="dnc-scope" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{SCOPE_LABEL.all}</SelectItem>
                    <SelectItem value="marketing">{SCOPE_LABEL.marketing}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="dnc-reason">Reason</FieldLabel>
                <Select value={reason} onValueChange={(v) => setReason(v as typeof reason)}>
                  <SelectTrigger id="dnc-reason" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REASONS.map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="dnc-source">Source</FieldLabel>
              <Input id="dnc-source" name="source" required minLength={3} maxLength={200} placeholder="e.g. Mailchimp unsubscribes, Nov 2026" />
              <FieldDescription>Where this list came from. Kept with each entry.</FieldDescription>
            </Field>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner />}
              Add to list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
