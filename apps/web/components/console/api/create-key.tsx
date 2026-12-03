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
import type { ApiKey } from "@/lib/types";

export const SCOPE_TEXT: Record<string, string> = {
  "whatsapp.read": "Read numbers, messages, templates and logs.",
  "whatsapp.manage": "Connect numbers and change their settings.",
  "messages.send": "Send messages.",
  "templates.manage": "Create and edit message templates.",
  "webhooks.manage": "Add and change webhook endpoints.",
};

export function CreateKey({ scopes, mcpUrl }: { scopes: string[]; mcpUrl: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(scopes);
  const [secret, setSecret] = useState<Secret | null>(null);
  const { run, pending, error, clearError } = useAction();

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name")).trim();
    const r = await run(() => mutate<{ key: ApiKey; api_key: string }>("POST", "/api-keys", { name, scopes: picked }));
    if (!r.ok) return;
    setOpen(false);
    setPicked(scopes);
    setSecret({ title: `Key “${r.data.key.name}” created`, description: `Send it as Authorization: Bearer <key> to ${mcpUrl}.`, value: r.data.api_key });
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
            Create key
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create API key</DialogTitle>
            <DialogDescription>For servers and scripts that call waba.cloud without an AI app.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-6">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="key-name">Name</FieldLabel>
                <Input id="key-name" name="name" required maxLength={60} placeholder="Production server" autoFocus />
              </Field>
              <Field>
                <FieldLabel>Permissions</FieldLabel>
                <CheckboxList allLabel="Full access" options={scopes.map((s) => ({ value: s, label: s, description: SCOPE_TEXT[s] }))} value={picked} onChange={setPicked} />
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
              <Button type="submit" disabled={pending || picked.length === 0}>
                {pending && <Spinner />}
                Create key
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}
