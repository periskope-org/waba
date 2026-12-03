"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { CheckboxList } from "@/components/console/checkbox-list";
import { type Secret, SecretDialog } from "@/components/console/secret-dialog";
import { useAction } from "@/components/console/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import type { Endpoint, EventType } from "@/lib/types";

export function AddEndpoint({ eventTypes }: { eventTypes: EventType[] }) {
  const all = eventTypes.map((t) => t.type);
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<string[]>(all);
  const [secret, setSecret] = useState<Secret | null>(null);
  const { run, pending, error, clearError } = useAction();

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await run(() =>
      mutate<{ endpoint: Endpoint; secret: string }>("POST", "/webhooks", {
        url: String(f.get("url")).trim(),
        description: String(f.get("description")).trim() || undefined,
        // An empty list means every event, including ones added later.
        event_types: events.length === all.length ? [] : events,
      }),
    );
    if (!r.ok) return;
    setOpen(false);
    setEvents(all);
    setSecret({ title: "Endpoint added", description: `Use this signing secret to check that requests to ${r.data.endpoint.host} come from waba.cloud.`, value: r.data.secret });
  };

  return (
    <>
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
            Add endpoint
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add endpoint</DialogTitle>
            <DialogDescription>We POST each event as JSON and retry with backoff for up to 3 days.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-6">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="wh-url">URL</FieldLabel>
                <Input id="wh-url" name="url" type="url" required placeholder="https://example.com/webhooks/whatsapp" autoFocus />
              </Field>
              <Field>
                <FieldLabel htmlFor="wh-desc">Description (optional)</FieldLabel>
                <Input id="wh-desc" name="description" maxLength={200} placeholder="Production" />
              </Field>
              <Field>
                <FieldLabel>Events</FieldLabel>
                <CheckboxList allLabel="All events" options={eventTypes.map((t) => ({ value: t.type, label: t.type, description: t.description }))} value={events} onChange={setEvents} />
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
              <Button type="submit" disabled={pending || events.length === 0}>
                {pending && <Spinner />}
                Add endpoint
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}
