"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";

type State = { signed_in: boolean; google: boolean; invite_only: boolean };

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? "Something went wrong. Try again.");
  return j as T;
}

/** Email-code and Google sign-in. Used by the Log in dialog and the /login page. */
export function LoginForm({ next = "/app", onTitle }: { next?: string; onTitle?: (t: { title: string; sub: string }) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/login/state.json", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((s: State) => (s.signed_in ? location.assign(next) : setState(s)))
      .catch(() => setState({ signed_in: false, google: false, invite_only: false }));
  }, [next]);

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const j = await post<{ challenge: string; email: string }>("/login/email.json", { email, invite: invite || undefined });
      setChallenge(j.challenge);
      setEmail(j.email);
      setCode("");
      setStep("code");
      onTitle?.({ title: "Check your email", sub: `We sent a 6-digit code to ${j.email}. It expires in 15 minutes.` });
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      await post("/login/code.json", { challenge, code: value });
      location.assign(next);
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  };

  if (step === "code")
    return (
      <div className="grid gap-4">
        <InputOTP maxLength={6} value={code} onChange={(v) => (setCode(v), v.length === 6 && verify(v))} autoFocus disabled={busy} containerClassName="justify-center">
          <InputOTPGroup>
            {Array.from({ length: 6 }, (_, i) => (
              <InputOTPSlot key={i} index={i} className="size-11 text-base" />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error && <p className="text-center text-sm text-destructive" role="alert">{error}</p>}
        <Button size="lg" onClick={() => verify(code)} disabled={busy || code.length !== 6}>
          {busy && <Spinner />}Continue
        </Button>
        <Button variant="link" size="sm" className="text-muted-foreground" onClick={() => (setStep("email"), setError(""), onTitle?.({ title: "Log in to waba.cloud", sub: "" }))}>
          Use a different email
        </Button>
      </div>
    );

  return (
    <div className="grid gap-4">
      {state?.google && (
        <>
          <Button variant="outline" size="lg" asChild>
            <a href={`/login/google?next=${encodeURIComponent(next)}`}>
              <GoogleIcon />
              Continue with Google
            </a>
          </Button>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={sendCode} className="grid gap-3">
        <Input type="email" required autoComplete="email" placeholder="you@company.com" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10" autoFocus />
        {state?.invite_only && <Input placeholder="Invite code (new workspaces only)" aria-label="Invite code" value={invite} onChange={(e) => setInvite(e.target.value)} className="h-10" />}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <Button size="lg" disabled={busy || !email}>
          {busy && <Spinner />}Email me a code
        </Button>
      </form>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23" />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4" />
    </svg>
  );
}
