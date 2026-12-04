"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

type Option = { value: string; label: string; description?: string };

/** A scrollable list of checkboxes with an "all" toggle on top. Used for event types and key permissions. */
export function CheckboxList({ options, value, onChange, allLabel }: { options: Option[]; value: string[]; onChange: (v: string[]) => void; allLabel: string }) {
  const id = useId();
  const all = value.length === options.length;
  const some = value.length > 0 && !all;
  const toggle = (v: string, on: boolean) => onChange(on ? options.map((o) => o.value).filter((x) => x === v || value.includes(x)) : value.filter((x) => x !== v));
  return (
    <div className="rounded-lg border">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Checkbox id={`${id}-all`} checked={all ? true : some ? "indeterminate" : false} onCheckedChange={(c) => onChange(c === true ? options.map((o) => o.value) : [])} />
        <Label htmlFor={`${id}-all`} className="font-medium">
          {allLabel}
        </Label>
      </div>
      <ul className="max-h-56 space-y-0.5 overflow-y-auto p-1">
        {options.map((o) => (
          <li key={o.value}>
            <label htmlFor={`${id}-${o.value}`} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50">
              <Checkbox id={`${id}-${o.value}`} className="mt-0.5" checked={value.includes(o.value)} onCheckedChange={(c) => toggle(o.value, c === true)} />
              <span className="min-w-0">
                <span className="block font-mono text-xs">{o.label}</span>
                {o.description && <span className="block text-xs text-muted-foreground">{o.description}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
