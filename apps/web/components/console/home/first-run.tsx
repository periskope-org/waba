"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { AppLogo } from "@/components/brand/app-logos";
import { useAgent } from "@/components/console/agent/agent-panel";
import { Button } from "@/components/ui/button";

const PROMPT = "Connect my first WhatsApp number. Ask me whether it's a new number or one on the WhatsApp Business app, then create the signup link.";
const OPENED = "waba:first-run-opened";

/**
 * What a brand-new workspace sees: one job, connecting the first number. The assistant does it here, or the
 * person's own AI app does it over MCP. The assistant opens by itself the first time.
 */
export function FirstRun() {
  const { ask, setOpen } = useAgent();
  useEffect(() => {
    try {
      if (localStorage.getItem(OPENED)) return;
      localStorage.setItem(OPENED, "1");
    } catch {
      return;
    }
    setOpen(true);
  }, [setOpen]);

  return (
    <div className="animate-lift-up overflow-hidden rounded-xl border bg-background shadow-card">
      <div className="p-6 sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3Z" />
          </svg>
        </span>
        <h2 className="mt-5 text-xl font-semibold tracking-tight">Connect your first number</h2>
        <p className="mt-1.5 max-w-prose text-[13px] text-muted-foreground">
          A new number, or one already on the WhatsApp Business app (you keep the app). You log in with Facebook and confirm the
          number. About 5 minutes.
        </p>
        <Button className="mt-6" size="lg" onClick={() => ask(PROMPT)}>
          <Sparkles />
          Set it up with the assistant
        </Button>
      </div>
      <Link
        href="/app/mcp"
        className="group flex items-center gap-3 border-t bg-muted/40 px-6 py-3.5 text-[13px] transition-colors hover:bg-muted sm:px-8"
      >
        <span className="flex -space-x-1.5">
          {(["claude", "openai", "codex"] as const).map((n) => (
            <span key={n} className="flex size-7 items-center justify-center rounded-full border-2 border-muted bg-background">
              <AppLogo name={n} className="size-3.5" />
            </span>
          ))}
        </span>
        <span className="flex-1">
          <span className="font-medium">Or use your own AI app.</span>{" "}
          <span className="text-muted-foreground">Add waba.cloud to Claude, ChatGPT or Codex and ask it to connect your number.</span>
        </span>
        <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
