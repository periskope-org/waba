"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import type { ConnectConfig } from "@/lib/types";

type Mode = "cloud_api" | "coexistence";
type Started = { onboarding_id: string; url: string; token: string };
type Signup = { event: string; waba_id?: string; phone_number_id?: string; business_id?: string };
type Phase = "idle" | "facebook" | "connecting";

interface FB {
  init(o: Record<string, unknown>): void;
  login(cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>): void;
}
declare global {
  interface Window {
    FB?: FB;
    fbAsyncInit?: () => void;
  }
}

const Ctx = createContext<{ start: (m: Mode) => void; phase: Phase } | null>(null);

/**
 * Meta's Embedded Signup, opened by the console itself: one click on Connect a number opens Facebook's
 * window, and Home refreshes once the number is connected. Facebook's SDK must already be loaded, because
 * FB.login has to run inside the click (or the popup is blocked); the signup record is created alongside it.
 * Without the SDK (blocked by an extension), the button falls back to the hosted signup page.
 */
export function ConnectProvider({ config, children }: { config: ConnectConfig | null; children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const run = useRef<{ started?: Promise<Started | null>; code?: string; signup?: Signup; done?: boolean }>({});

  useEffect(() => {
    if (!config) return;
    window.fbAsyncInit = () => {
      window.FB!.init({ appId: config.app_id, autoLogAppEvents: true, xfbml: false, version: config.graph_version });
      setReady(true);
    };
    if (window.FB) window.fbAsyncInit();
  }, [config]);

  const finish = useCallback(async () => {
    const r = run.current;
    if (r.done || !r.code || !r.signup?.waba_id || !r.signup.phone_number_id) return;
    const s = await r.started;
    if (!s) return;
    r.done = true;
    setPhase("connecting");
    try {
      await mutate("POST", "/onboarding/complete", {
        token: s.token,
        code: r.code,
        event: r.signup.event,
        waba_id: r.signup.waba_id,
        phone_number_id: r.signup.phone_number_id,
        business_id: r.signup.business_id,
      });
      toast.success("Your number is connected.");
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPhase("idle");
    }
  }, [router]);

  // Facebook's window reports each step by postMessage: the WABA and number when it finishes, or where it stopped.
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      let host = "";
      try {
        host = new URL(e.origin).hostname;
      } catch {
        return;
      }
      if (!/(^|\.)facebook\.com$/.test(host)) return;
      let d: { type?: string; event?: string; data?: Record<string, string> };
      try {
        d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
      const r = run.current;
      if (d.event === "CANCEL" || d.event === "ERROR") {
        const s = await r.started;
        const error = d.event === "ERROR" ? (d.data?.error_message ?? "Meta reported an error") : undefined;
        if (s) await mutate("POST", "/onboarding/cancel", { token: s.token, current_step: d.data?.current_step, error }).catch(() => {});
        r.done = true;
        setPhase("idle");
        toast.error(error ? `Meta: ${error}` : "Signup closed before it finished.");
        return;
      }
      r.signup = { event: d.event ?? "FINISH", ...d.data };
      void finish();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [finish]);

  const start = (mode: Mode) => {
    if (!config) return;
    // No SDK: the hosted page does the same thing in its own tab.
    if (!ready || !window.FB) {
      const tab = window.open("about:blank", "_blank");
      mutate<Started>("POST", "/onboarding", { mode })
        .then((s) => (tab && !tab.closed ? (tab.location.href = s.url) : window.location.assign(s.url)))
        .catch((e) => {
          tab?.close();
          toast.error((e as Error).message);
        });
      return;
    }
    run.current = {};
    setPhase("facebook");
    run.current.started = mutate<Started>("POST", "/onboarding", { mode }).catch((e) => {
      toast.error((e as Error).message);
      setPhase("idle");
      return null;
    });
    window.FB.login(
      (resp) => {
        const code = resp.authResponse?.code;
        if (code) {
          run.current.code = code;
          void finish();
        } else if (!run.current.signup && !run.current.done) setPhase("idle");
      },
      {
        config_id: mode === "coexistence" ? config.coex_config_id : config.config_id,
        response_type: "code",
        override_default_response_type: true,
        extras: mode === "coexistence" ? { setup: {}, featureType: "whatsapp_business_app_onboarding" } : { setup: {} },
      },
    );
  };

  return (
    <Ctx.Provider value={{ start, phase }}>
      {config && <Script src="https://connect.facebook.net/en_US/sdk.js" strategy="afterInteractive" crossOrigin="anonymous" />}
      {children}
    </Ctx.Provider>
  );
}

function useConnect() {
  const c = useContext(Ctx);
  if (!c) throw new Error("ConnectProvider missing");
  return c;
}

function Busy({ phase }: { phase: Phase }) {
  return (
    <div className="flex items-center justify-center gap-2 text-[13px]" role="status" aria-live="polite">
      <Spinner className="size-4" />
      {phase === "facebook" ? "Finish the steps in the Facebook window." : "Connecting your number…"}
    </div>
  );
}

/** The button in the empty numbers table, with the WhatsApp Business app route as a quiet link under it. */
export function ConnectFirstNumber() {
  const { start, phase } = useConnect();
  if (phase !== "idle") return <Busy phase={phase} />;
  return (
    <div className="flex flex-col items-center gap-3">
      <Button size="lg" onClick={() => start("cloud_api")}>
        <Plus />
        Connect a number
      </Button>
      <button
        type="button"
        onClick={() => start("coexistence")}
        className="text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        Already on the WhatsApp Business app? Connect it and keep using the app
      </button>
    </div>
  );
}

/** "Add a number" above the numbers table: a new number, or one on the WhatsApp Business app. */
export function AddNumber() {
  const { start, phase } = useConnect();
  if (phase !== "idle") return <Busy phase={phase} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <Plus />
          Add a number
          <ChevronDown className="text-subtle" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onSelect={() => start("cloud_api")} className="flex-col items-start gap-0.5">
          <span className="font-medium">A new number</span>
          <span className="text-xs text-muted-foreground">Not on WhatsApp yet. Verified by SMS or a call.</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => start("coexistence")} className="flex-col items-start gap-0.5">
          <span className="font-medium">A number on the WhatsApp Business app</span>
          <span className="text-xs text-muted-foreground">Keep using the app on your phone, too.</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
