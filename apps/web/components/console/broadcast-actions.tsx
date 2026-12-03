"use client";

import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import type { BroadcastDetail } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

type Act = "pause" | "resume" | "cancel";

/**
 * Pause, resume, continue and cancel are direct: they act on the broadcast on screen and need nothing filled in.
 * The same calls as the broadcast_pause / broadcast_resume / broadcast_cancel MCP tools. The API says which apply (admins only).
 */
export function BroadcastActions({ id, name, status, actions }: { id: string; name: string; status: string; actions: BroadcastDetail["actions"] }) {
  const router = useRouter();
  const [pending, setPending] = useState<Act | null>(null);
  const [confirming, setConfirming] = useState<Exclude<Act, "pause"> | null>(null);
  if (!actions.pause && !actions.resume && !actions.cancel) return null;
  const approving = status === "awaiting_approval";

  const call = (act: Act) => mutate("POST", `/broadcasts/${encodeURIComponent(id)}/${act}`);
  const done = { pause: `Paused “${name}”.`, resume: approving ? `Sending “${name}” to everyone.` : `Resumed “${name}”.`, cancel: `Cancelled “${name}”.` };

  const pause = async () => {
    setPending("pause");
    try {
      await call("pause");
      toast.success(done.pause);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {actions.cancel && (
        <Button variant="ghost" onClick={() => setConfirming("cancel")}>
          Cancel broadcast
        </Button>
      )}
      {actions.pause && (
        <Button variant="outline" disabled={!!pending} onClick={pause}>
          {pending === "pause" && <Spinner />}
          Pause
        </Button>
      )}
      {actions.resume && <Button onClick={() => setConfirming("resume")}>{approving ? "Continue to everyone" : "Resume"}</Button>}
      {confirming && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirming(null)}
          destructive={confirming === "cancel"}
          title={confirming === "cancel" ? `Cancel “${name}”?` : approving ? "Send to everyone?" : `Resume “${name}”?`}
          description={
            confirming === "cancel"
              ? "Nobody else gets it. People who already got it aren't affected. This can't be undone."
              : approving
                ? "The test batch is done. Check its numbers on this page first: the rest of the list gets it next."
                : "Sending picks up where it stopped, at the same rate and with the same safety rules."
          }
          confirmLabel={confirming === "cancel" ? "Cancel broadcast" : approving ? "Send to everyone" : "Resume"}
          onConfirm={async () => {
            await call(confirming);
            toast.success(done[confirming]);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
