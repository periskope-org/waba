"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";

type Mode = "cloud_api" | "coexistence";
type Started = { onboarding_id: string; url: string };
type Status = { status: "pending" | "in_progress" | "completed" | "failed" | "cancelled" | "expired"; error: string | null };

const ENDED: Record<string, string> = {
  failed: "Connecting the number failed. Try again.",
  cancelled: "The signup was closed before it finished.",
  expired: "The signup link expired. Start again.",
};

/**
 * Opens Meta's signup (our hosted page with Facebook's Embedded Signup) in a new tab, then watches it and
 * refreshes Home when the number is connected. The tab is opened before the request so popup blockers allow it.
 */
function useConnect() {
  const router = useRouter();
  const [waiting, setWaiting] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const tab = useRef<Window | null>(null);

  useEffect(() => {
    if (!waiting) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await fetch(`/api/console/onboarding/${waiting}`, { credentials: "same-origin" });
        const s = (await r.json()) as Status;
        if (s.status === "completed") {
          setWaiting(null);
          toast.success("Your number is connected.");
          router.refresh();
          return;
        }
        if (ENDED[s.status]) {
          setWaiting(null);
          toast.error(s.error ?? ENDED[s.status]);
          return;
        }
      } catch {}
      setTimeout(tick, 3000);
    };
    const first = setTimeout(tick, 3000);
    return () => {
      stop = true;
      clearTimeout(first);
    };
  }, [waiting, router]);

  const start = async (mode: Mode) => {
    tab.current = window.open("about:blank", "_blank");
    setStarting(true);
    try {
      const s = await mutate<Started>("POST", "/onboarding", { mode });
      if (tab.current && !tab.current.closed) tab.current.location.href = s.url;
      else window.location.assign(s.url);
      setWaiting(s.onboarding_id);
    } catch (e) {
      tab.current?.close();
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const reopen = () => tab.current && !tab.current.closed && tab.current.focus();
  return { start, starting, waiting, cancel: () => setWaiting(null), reopen };
}

function Waiting({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]" role="status" aria-live="polite">
      <Spinner className="size-4" />
      <span>Finish connecting in the Facebook tab. This page updates by itself.</span>
      <button type="button" className="text-muted-foreground underline-offset-2 hover:underline" onClick={onCancel}>
        Stop waiting
      </button>
    </div>
  );
}

/** The big button in the empty numbers table, with the WhatsApp Business app route as a quiet link under it. */
export function ConnectFirstNumber() {
  const c = useConnect();
  if (c.waiting) return <Waiting onCancel={c.cancel} />;
  return (
    <div className="flex flex-col items-center gap-3">
      <Button size="lg" onClick={() => c.start("cloud_api")} disabled={c.starting}>
        {c.starting ? <Spinner /> : <Plus />}
        Connect a number
      </Button>
      <button
        type="button"
        onClick={() => c.start("coexistence")}
        disabled={c.starting}
        className="text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        Already on the WhatsApp Business app? Connect it and keep using the app
      </button>
    </div>
  );
}

/** "Add a number" above the numbers table: a new number, or one on the WhatsApp Business app. */
export function AddNumber() {
  const c = useConnect();
  if (c.waiting) return <Waiting onCancel={c.cancel} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={c.starting}>
          {c.starting ? <Spinner /> : <Plus />}
          Add a number
          <ChevronDown className="text-subtle" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onSelect={() => c.start("cloud_api")} className="flex-col items-start gap-0.5">
          <span className="font-medium">A new number</span>
          <span className="text-xs text-muted-foreground">Not on WhatsApp yet. Verified by SMS or a call.</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => c.start("coexistence")} className="flex-col items-start gap-0.5">
          <span className="font-medium">A number on the WhatsApp Business app</span>
          <span className="text-xs text-muted-foreground">Keep using the app on your phone, too.</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
