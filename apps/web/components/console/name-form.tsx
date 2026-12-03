"use client";

import { useState } from "react";
import { useAction } from "@/components/console/use-action";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";

/** A one-field inline form that saves a name: your display name, the workspace name. Feedback sits next to the button. */
export function NameForm({ label, path, value, placeholder }: { label: string; path: string; value: string; placeholder?: string }) {
  const [name, setName] = useState(value);
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useAction();
  const changed = name.trim() !== value && name.trim().length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const r = await run(() => mutate("POST", path, { name: name.trim() }));
    if (r.ok) setSaved(true);
  };

  return (
    <form onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor={`name-${path}`}>{label}</FieldLabel>
        <div className="flex max-w-md gap-2">
          <Input
            id={`name-${path}`}
            value={name}
            maxLength={80}
            placeholder={placeholder}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
          <Button type="submit" variant="outline" disabled={!changed || pending}>
            {pending && <Spinner />}
            Save
          </Button>
        </div>
        {error ? <FieldError>{error}</FieldError> : saved && <p className="text-sm text-muted-foreground">Saved.</p>}
      </Field>
    </form>
  );
}
