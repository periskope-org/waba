"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { RegisterPin } from "@/components/console/register-pin";
import { SALES_URL } from "@/lib/config";
import { mutate } from "@/lib/mutate";
import type { ConnectConfig } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Cloud, Plus, Smartphone } from "lucide-react";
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

/** Shown beside Facebook's window while someone connects a WhatsApp Business app number: the part they do on their phone. */
const PHONE_STEPS_TOAST = "coexistence-phone-steps";
const showPhoneSteps = () =>
  toast.info("Next, you\u2019ll need your phone", {
    id: PHONE_STEPS_TOAST,
    description: (
      <ol className="list-decimal space-y-1 pl-4">
        <li>Enter your number in Facebook&rsquo;s window. It shows a code.</li>
        <li>In the WhatsApp Business app, open the message from Facebook Business.</li>
        <li>Tap Connect, then Connect to the Business Platform, then Confirm.</li>
        <li>Go back to Facebook&rsquo;s window, enter the code if it asks, and finish there.</li>
      </ol>
    ),
    duration: Infinity,
    closeButton: true,
  });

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

  useEffect(() => {
    if (phase !== "facebook") toast.dismiss(PHONE_STEPS_TOAST);
  }, [phase]);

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
    const openedAt = Date.now();
    setPhase("facebook");
    if (mode === "coexistence") showPhoneSteps();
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
          // Closed without Meta saying why: say so, and record it (with how long it was open) so the attempt doesn't
          // sit as pending. A window open for a second or two was blocked or refused, not closed by the person.
          run.current.done = true;
          setPhase("idle");
          const seconds = Math.round((Date.now() - openedAt) / 1000);
          toast.error("Your number isn\u2019t connected: Facebook\u2019s window closed before signup finished.", {
            description: "If you didn\u2019t close it, allow pop-ups for waba.cloud and try again. If it happens again, or Facebook showed an error, email support@waba.cloud.",
            duration: 30_000,
            closeButton: true,
          });
          void run.current.started?.then(
            (s) => s && mutate("POST", "/onboarding/cancel", { token: s.token, current_step: `window_closed after ${seconds}s` }).catch(() => {}),
          );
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

const KINDS: { mode: Mode; icon: typeof Cloud; title: string; line: string }[] = [
  { mode: "cloud_api", icon: Cloud, title: "Cloud API number", line: "A new number, or one already on the Cloud API." },
  { mode: "coexistence", icon: Smartphone, title: "WhatsApp Business app number", line: "Keep using the app on your phone. Chats sync both ways." },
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
          <DialogDescription>
            Numbers are connected through Meta, so Facebook&rsquo;s window opens next. It takes about 5 minutes.
          </DialogDescription>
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
                  <span className="absolute top-4 right-4 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Coming soon</span>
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
                <span className="mt-1 text-[13px] text-muted-foreground">{k.line}</span>
              </button>
            );
          })}
        </div>
        <div className="text-[13px]">
          <p className="font-medium">What Facebook will ask for</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
            <li>A Facebook login that manages your business. We never see your password.</li>
            <li>Your business, and a WhatsApp Business account. You can create both there.</li>
            {coexistence ? (
              <li>
                For a new number, a code sent by text or call. For a WhatsApp Business app number, your phone with the app open, to approve it there. A number on
                personal WhatsApp has to leave it first.
              </li>
            ) : (
              <li>For a new number, a code sent by text or call. If the number is in use in a WhatsApp app, its account there has to be deleted first.</li>
            )}
            <li>Your approval for waba.cloud to manage that WhatsApp account and send messages from it. Without it, the number can&rsquo;t connect.</li>
          </ul>
          <p className="mt-2 text-muted-foreground">To disconnect later, ask the Assistant.</p>
        </div>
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

/**
 * "Add a number". `used` and `limit` are the server's number allowance (the same count that refuses a new
 * signup with number_limit), so at the limit it explains that and offers Enterprise instead of opening Facebook.
 */
export function AddNumber({ used, limit, variant = "default" }: { used: number; limit: number; variant?: "default" | "outline" }) {
  const { choose, phase } = useConnect();
  const [atLimit, setAtLimit] = useState(false);
  if (phase !== "idle") return <Busy phase={phase} />;
  const full = used >= limit;
  return (
    <>
      <Button variant={variant} onClick={() => (full ? setAtLimit(true) : choose())}>
        <Plus />
        Add a number
      </Button>
      <Dialog open={atLimit} onOpenChange={setAtLimit}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>You&rsquo;ve reached your number limit</DialogTitle>
            <DialogDescription>
              This workspace can connect {limit === 1 ? "1 number" : `${limit} numbers`}, and all of them are in use. To connect more, talk to us about an Enterprise
              plan. Or disconnect a number you no longer use.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAtLimit(false)}>
              Close
            </Button>
            <Button asChild>
              <a href={SALES_URL} onClick={() => setAtLimit(false)}>
                Contact us about Enterprise
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
