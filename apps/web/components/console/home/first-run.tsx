"use client";

import { ArrowRight, MessageCircle, Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { AppLogo } from "@/components/brand/app-logos";
import { useAgent } from "@/components/console/agent/agent-panel";
import { IconTile } from "@/components/console/icon-tile";

const PATHS = [
  {
    icon: Smartphone,
    title: "Use a new number",
    text: "A number that isn't on WhatsApp yet. You log in with Facebook, pick the number and confirm it with a code.",
    meta: "About 5 minutes · needs a Facebook account",
    prompt: "Connect a new WhatsApp number to my waba.cloud account. Walk me through it step by step.",
  },
  {
    icon: MessageCircle,
    title: "Keep your WhatsApp Business app",
    text: "Your number stays on the app on your phone, chats and all. The API works alongside it.",
    meta: "About 5 minutes · needs the app on your phone",
    prompt: "Connect my existing WhatsApp Business app number and keep using the app. Walk me through it step by step.",
  },
];

const OPENED = "waba:first-run-opened";

/**
 * What a brand-new workspace sees: two ways to get a number live, both done with the assistant. The assistant
 * opens by itself the first time, so there's a next step on screen without hunting for it.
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
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {PATHS.map((p, i) => (
          <button
            key={p.title}
            type="button"
            onClick={() => ask(p.prompt)}
            style={{ animationDelay: `${i * 60}ms` }}
            className="group flex animate-lift-up flex-col items-start rounded-xl border bg-background p-5 text-left shadow-card transition-shadow outline-none hover:shadow-floating focus-visible:ring-2 focus-visible:ring-ring"
          >
            <IconTile icon={p.icon} tone={i === 0 ? "brand" : "info"} className="size-10" />
            <span className="mt-4 text-[15px] font-semibold">{p.title}</span>
            <span className="mt-1 text-[13px] text-muted-foreground">{p.text}</span>
            <span className="mt-4 flex w-full items-center justify-between border-t pt-3 text-[11px] text-subtle">
              {p.meta}
              <ArrowRight className="size-4 text-foreground transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        ))}
      </div>

      <Link
        href="/app/mcp"
        className="group flex items-center gap-3 rounded-xl bg-muted/60 px-4 py-3 text-[13px] transition-colors hover:bg-muted"
      >
        <span className="flex -space-x-1.5">
          {(["claude", "openai", "codex"] as const).map((n) => (
            <span key={n} className="flex size-7 items-center justify-center rounded-full border-2 border-muted bg-background">
              <AppLogo name={n} className="size-3.5" />
            </span>
          ))}
        </span>
        <span className="flex-1">
          <span className="font-semibold">Rather do it from your own AI app?</span>{" "}
          <span className="text-muted-foreground">Add waba.cloud to Claude, ChatGPT or Codex and ask it to set up your number.</span>
        </span>
        <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
