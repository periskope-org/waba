"use client";

import { Eye } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import type { RequestDetail } from "@/lib/types";
import { JsonBlock } from "./json-block";
import { Section } from "./section";

type Bodies = { request: unknown; response: unknown; revealed: boolean };

/** Masked request and response bodies, with a button that swaps in the full text (recorded in Activity). */
export function RequestBodies({ id, initial, hasBody }: { id: number; initial: Bodies; hasBody: boolean }) {
  const [b, setB] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reveal = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await mutate<RequestDetail>("POST", `/requests/${id}/reveal`);
      setB({ request: r.request.request, response: r.request.response, revealed: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const body = (v: unknown) => (v == null ? <p className="text-sm text-muted-foreground">Not kept. Bodies are deleted after 7 days.</p> : <JsonBlock value={v} />);

  return (
    <Section
      title="Request and response"
      action={
        hasBody && !b.revealed ? (
          <Button variant="outline" size="sm" onClick={reveal} disabled={busy}>
            {busy ? <Spinner /> : <Eye />}
            Show message text
          </Button>
        ) : undefined
      }
    >
      {error && <p className="text-sm text-destructive">{error}</p>}
      {b.revealed && <p className="text-xs text-muted-foreground">Message text is shown. This view was recorded in Activity.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <p className="text-xs text-muted-foreground">Request</p>
          {body(b.request)}
        </div>
        <div className="min-w-0 space-y-2">
          <p className="text-xs text-muted-foreground">Response</p>
          {body(b.response)}
        </div>
      </div>
    </Section>
  );
}
