"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";

export const WA_MANAGER_NUMBERS = "https://business.facebook.com/wa/manage/phone-numbers/";

/**
 * Finishes connecting a number that's already on the WhatsApp Cloud API (the business's own app, another provider):
 * it keeps its two-step verification PIN, and registering with us needs that PIN. We store it encrypted.
 */
export function RegisterPin({ phoneNumberId, onDone, autoFocus }: { phoneNumberId: string; onDone?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = /^\d{6}$/.test(pin);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ok || busy) return;
        setBusy(true);
        setError(null);
        try {
          await mutate("POST", `/numbers/${encodeURIComponent(phoneNumberId)}/register`, { pin });
          toast.success("Your number is connected.");
          router.refresh();
          onDone?.();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`pin-${phoneNumberId}`}>Two-step verification PIN</Label>
        <div className="flex gap-2">
          <Input
            id={`pin-${phoneNumberId}`}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6 digits"
            autoFocus={autoFocus}
            aria-invalid={!!error}
            className="max-w-40 font-mono tracking-[0.3em]"
          />
          <Button type="submit" disabled={!ok || busy}>
            {busy && <Spinner className="size-4" />}
            Connect
          </Button>
        </div>
        {error && <p className="text-[13px] text-destructive">{error}</p>}
      </div>
      <p className="text-xs text-muted-foreground">
        The PIN set for this number in WhatsApp Manager or by the app it used before. We store it encrypted. Don&rsquo;t have it?{" "}
        <a href={WA_MANAGER_NUMBERS} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-foreground">
          Turn off two-step verification in WhatsApp Manager
        </a>
        , then reconnect.
      </p>
    </form>
  );
}
