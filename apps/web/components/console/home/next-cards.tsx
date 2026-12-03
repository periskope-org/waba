"use client";

import { useAgent } from "@/components/console/agent/agent-panel";
import type { Home } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ArrowUpRight } from "lucide-react";

const KIND = {
  urgent: { label: "Needs attention", dot: "bg-destructive" },
  next: { label: "Up next", dot: "bg-brand" },
  idea: { label: "Try", dot: "bg-muted-foreground/40" },
} as const;

/** Home's right column. The server works these out on every load; each one opens the assistant. */
export function NextCards({ items }: { items: Home["suggestions"] }) {
  const { ask } = useAgent();
  return (
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.prompt}>
          <button
            type="button"
            onClick={() => ask(s.prompt)}
            className={cn(
              "group w-full rounded-xl border bg-background p-3.5 text-left transition-colors outline-none hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring",
              s.kind === "urgent" && "border-destructive/30",
            )}
          >
            <span className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              <span className={cn("size-1.5 rounded-full", KIND[s.kind].dot)} />
              {KIND[s.kind].label}
              <ArrowUpRight className="ml-auto size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
            </span>
            <span className="mt-1.5 block text-sm font-medium">{s.title}</span>
            {s.detail && <span className="mt-0.5 block text-sm text-muted-foreground">{s.detail}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
