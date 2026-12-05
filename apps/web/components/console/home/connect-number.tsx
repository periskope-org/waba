"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { RegisterPin } from "@/components/console/register-pin";
import { SALES_URL } from "@/lib/config";
import { mutate } from "@/lib/mutate";
import type { ConnectConfig } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Check, Cloud, Plus, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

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

const Ctx = createContext<{ choose: () => void; phase: Phase } | null>(null);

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
  const [choosing, setChoosing] = useState(false);
  const [pinFor, setPinFor] = useState<string | null>(null);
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
      const res = await mutate<{ needs_pin?: boolean; phone_number_id?: string }>("POST", "/onboarding/complete", {
        token: s.token,
        code: r.code,
        event: r.signup.event,
        waba_id: r.signup.waba_id,
        phone_number_id: r.signup.phone_number_id,
        business_id: r.signup.business_id,
      });
      router.refresh();
      // Already on the Cloud API elsewhere: it keeps its PIN, so ask for it before calling it connected.
      if (res.needs_pin && res.phone_number_id) setPinFor(res.phone_number_id);
      else toast.success("Your number is connected.");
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
        // CANCEL carries error_message and error_id when Meta refused something before the person closed it.
        r.done = true;
        setPhase("idle");
        const error = d.data?.error_message ?? (d.event === "ERROR" ? "Meta reported an error" : undefined);
        toast.error(error ? `Meta stopped the signup: ${error}` : "Signup closed before it finished.");
        const s = await r.started;
        if (s)
          await mutate("POST", "/onboarding/cancel", {
            token: s.token,
            current_step: d.data?.current_step,
            error,
            error_code: d.data?.error_id ? String(d.data.error_id) : undefined,
          }).catch(() => {});
        return;
      }
      r.signup = { event: d.event ?? "FINISH", ...d.data };
      void finish();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [finish]);

  const start = (mode: Mode) => {
    setChoosing(false);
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
        } else if (!run.current.signup && !run.current.done) {
          // Closed without Meta saying why: record it so the attempt doesn't sit as pending.
          run.current.done = true;
          setPhase("idle");
          void run.current.started?.then((s) => s && mutate("POST", "/onboarding/cancel", { token: s.token, current_step: "window_closed" }).catch(() => {}));
        }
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
    <Ctx.Provider value={{ choose: () => setChoosing(true), phase }}>
      {config && <Script src="https://connect.facebook.net/en_US/sdk.js" strategy="afterInteractive" crossOrigin="anonymous" />}
      {children}
      <ChooseKind open={choosing} onOpenChange={setChoosing} onPick={start} coexistence={config?.coexistence ?? false} />
      <Dialog open={!!pinFor} onOpenChange={(o) => !o && setPinFor(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>One more step: this number&rsquo;s PIN</DialogTitle>
            <DialogDescription>
              It&rsquo;s already on the WhatsApp Cloud API, so it has a two-step verification PIN. Enter it to finish connecting. You can also do this later from the number&rsquo;s page.
            </DialogDescription>
          </DialogHeader>
          {pinFor && <RegisterPin phoneNumberId={pinFor} onDone={() => setPinFor(null)} autoFocus />}
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}

function useConnect() {
  const c = useContext(Ctx);
  if (!c) throw new Error("ConnectProvider missing");
  return c;
}

const KINDS: { mode: Mode; icon: typeof Cloud; title: string; tag: string; points: string[]; youll: string }[] = [
  {
    mode: "cloud_api",
    icon: Cloud,
    title: "A Cloud API number",
    tag: "New, or moving from another provider",
    points: [
      "A new number that isn't on WhatsApp or the WhatsApp Business app",
      "Or one already on the Cloud API, from your own app or another provider",
      "Highest sending speed",
    ],
    youll: "New numbers verify with a code by SMS or call. Numbers already on the Cloud API need their two-step PIN.",
  },
  {
    mode: "coexistence",
    icon: Smartphone,
    title: "My WhatsApp Business app number",
    tag: "Coexistence",
    points: [
      "Keep using the WhatsApp Business app on your phone",
      "Chats sync both ways, and you can bring up to 6 months of history",
      "Open the app at least every 14 days to stay connected",
    ],
    youll: "Approve the connection in the WhatsApp Business app on your phone.",
  },
];

/** Two squares: a new number on the left, the WhatsApp Business app number on the right. Picking one opens Facebook. */
function ChooseKind({
  open,
  onOpenChange,
  onPick,
  coexistence,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (m: Mode) => void;
  coexistence: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Which number are you connecting?</DialogTitle>
          <DialogDescription>Meta has a different signup for each. Both take about 5 minutes with your Facebook login.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map((k) => {
            const soon = k.mode === "coexistence" && !coexistence;
            return (
              <button
                key={k.mode}
                type="button"
                disabled={soon}
                onClick={() => onPick(k.mode)}
                className="group relative flex flex-col rounded-xl border bg-background p-5 text-left shadow-card transition-shadow enabled:hover:border-foreground/20 enabled:hover:shadow-floating focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-muted/40 disabled:shadow-none"
              >
                {soon && (
                  <span className="absolute top-4 right-4 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">Coming soon</span>
                )}
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-[10px]",
                    soon ? "bg-muted text-muted-foreground" : "bg-brand-soft text-brand-ink",
                  )}
                >
                  <k.icon className="size-5" />
                </span>
                <span className="mt-4 font-semibold">{k.title}</span>
                <span className="text-xs text-muted-foreground">{k.tag}</span>
                <ul className="mt-3 flex-1 space-y-1.5 text-[13px]">
                  {k.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-brand" />
                      {p}
                    </li>
                  ))}
                </ul>
                <span className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                  {soon ? "Waiting on Meta's approval for waba.cloud. Use a new number for now." : k.youll}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          A personal WhatsApp number can&rsquo;t be connected as it is. Move it to the WhatsApp Business app first, or use a new number.
        </p>
      </DialogContent>
    </Dialog>
  );
}

function Busy({ phase }: { phase: Phase }) {
  return (
    <div className="flex items-center justify-center gap-2 text-[13px]" role="status" aria-live="polite">
      <Spinner className="size-4" />
      {phase === "facebook" ? "Finish the steps in the Facebook window." : "Connecting your number…"}
    </div>
  );
}

/** The button in the empty numbers card. */
export function ConnectFirstNumber() {
  const { choose, phase } = useConnect();
  if (phase !== "idle") return <Busy phase={phase} />;
  return (
    <Button size="lg" onClick={choose}>
      <Plus />
      Connect a number
    </Button>
  );
}

/** "Add a number" above the numbers. At the workspace's limit it points to Enterprise instead. */
export function AddNumber({ full }: { full?: boolean }) {
  const { choose, phase } = useConnect();
  if (phase !== "idle") return <Busy phase={phase} />;
  if (full)
    return (
      <Button size="sm" variant="outline" asChild>
        <a href={SALES_URL}>Need more numbers? Enterprise</a>
      </Button>
    );
  return (
    <Button size="sm" variant="outline" onClick={choose}>
      <Plus />
      Add a number
    </Button>
  );
}
