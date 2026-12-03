"use client";

import { AlertTriangle, ArrowUpRight, Lightbulb, Sparkles } from "lucide-react";
import { useAgent } from "@/components/console/agent/agent-panel";
import { IconTile } from "@/components/console/icon-tile";
import type { Home } from "@/lib/types";

const KIND = {
  urgent: { icon: AlertTriangle, tone: "bad" as const, label: "Needs attention" },
  next: { icon: Sparkles, tone: "brand" as const, label: "Up next" },
  idea: { icon: Lightbulb, tone: "muted" as const, label: "Try" },
};

/** Home's right column. The server works these out on every load; each one opens the assistant. */
export function NextCards({ items }: { items: Home["suggestions"] }) {
  const { ask, setOpen } = useAgent();
  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <ul>
        {items.map((s) => {
          const k = KIND[s.kind];
          return (
            <li key={s.prompt} className="border-b">
              <button
                type="button"
                onClick={() => ask(s.prompt)}
                className="group flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
              >
                <IconTile icon={k.icon} tone={k.tone} className="size-8 rounded-lg [&_svg]:size-4" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">{k.label}</span>
                  <span className="mt-0.5 block text-[13px] font-semibold">{s.title}</span>
                  {s.detail && <span className="block text-[13px] text-muted-foreground">{s.detail}</span>}
                </span>
                <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 bg-muted/50 px-3.5 py-3 text-left text-[13px] text-subtle transition-colors hover:text-foreground"
      >
        <Sparkles className="size-4 text-brand-ink" />
        Ask the assistant anything…
      </button>
    </div>
  );
}
