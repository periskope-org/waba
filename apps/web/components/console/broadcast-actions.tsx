"use client";

import { MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import type { BroadcastDetail } from "@/lib/types";

type Act = "pause" | "resume" | "cancel";
const DONE: Record<Act, string> = { pause: "Paused.", resume: "Sending again.", cancel: "Cancelled. Nobody else will get it." };

/** Pause or resume (whichever applies), with Cancel tucked in a menu behind a confirmation. Admins only: the API says which apply. */
export function BroadcastActions({ id, status, actions }: { id: string; status: string; actions: BroadcastDetail["actions"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Act | null>(null);
  const [confirm, setConfirm] = useState<Act | null>(null);
  if (!actions.pause && !actions.resume && !actions.cancel) return null;

  const run = async (a: Act) => {
    setBusy(a);
    try {
      await mutate("POST", `/broadcasts/${id}/${a}`);
      toast.success(DONE[a]);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  const approving = status === "awaiting_approval";

  return (
    <div className="flex items-center gap-2">
      {actions.resume ? (
        <Button onClick={() => (approving ? setConfirm("resume") : run("resume"))} disabled={!!busy}>
          {busy === "resume" && <Spinner />}
          {approving ? "Continue to everyone" : "Resume"}
        </Button>
      ) : actions.pause ? (
        <Button variant="outline" onClick={() => run("pause")} disabled={!!busy}>
          {busy === "pause" && <Spinner />}
          Pause
        </Button>
      ) : null}
      {actions.cancel && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More actions" disabled={!!busy}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("cancel")}>
              Cancel broadcast
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "cancel" ? "Cancel this broadcast?" : "Send to everyone?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "cancel"
                ? "Nobody else gets the message. People already messaged aren't affected. You can't undo this."
                : "The test batch is done. Everyone left on the list gets the message, paced within your limits."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busy}>{confirm === "cancel" ? "Keep it" : "Not yet"}</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm === "cancel" ? "destructive" : "default"}
              disabled={!!busy}
              onClick={(e) => {
                e.preventDefault();
                if (confirm) void run(confirm);
              }}
            >
              {busy && <Spinner />}
              {confirm === "cancel" ? "Cancel broadcast" : "Send to everyone"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
