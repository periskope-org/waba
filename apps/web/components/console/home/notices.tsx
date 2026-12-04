"use client";

import { AlertTriangle, ChevronDown, Copy, Info, OctagonAlert, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AppLogo } from "@/components/brand/app-logos";
import { useAgent } from "@/components/console/agent/agent-panel";
import { IconTile } from "@/components/console/icon-tile";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ago } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Notice } from "@/lib/types";

const LOOK = {
  urgent: { icon: OctagonAlert, tone: "bad" },
  warning: { icon: AlertTriangle, tone: "warn" },
  info: { icon: Info, tone: "info" },
} as const;

/** What the person's own AI is asked: enough to find the notice over MCP, plus the notice's instruction. */
const external = (n: Notice) => `On waba.cloud, notice ${n.id}: "${n.title}". ${n.prompt}${n.live ? "" : " When it's done, resolve the notice."}`;

/**
 * Things that need a person: posted by waba.cloud or by any AI agent (notice_post). Each opens straight into
 * work, with the console assistant or the person's own AI app.
 */
export function Notices({ notices }: { notices: Notice[] }) {
  const { ask } = useAgent();
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const shown = notices.filter((n) => !hidden.includes(n.id));
  if (!shown.length) return null;

  const dismiss = async (n: Notice) => {
    setHidden((h) => [...h, n.id]);
    try {
      await mutate("POST", `/notices/${n.id}/dismiss`);
      router.refresh();
    } catch (e) {
      setHidden((h) => h.filter((x) => x !== n.id));
      toast.error((e as Error).message);
    }
  };
  const copy = async (n: Notice) => {
    try {
      await navigator.clipboard.writeText(external(n));
      toast.success("Copied. Paste it into your AI app.");
    } catch {
      toast.error("Couldn't copy. Your browser blocked it.");
    }
  };

  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-background shadow-card" aria-label="Notices">
      {shown.map((n) => {
        const look = LOOK[n.severity];
        return (
          <li key={n.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 gap-3">
              <IconTile icon={look.icon} tone={look.tone} />
              <div className="min-w-0">
                <p className="font-medium">{n.title}</p>
                {n.body && <p className="mt-0.5 text-[13px] text-muted-foreground">{n.body}</p>}
                <p className="mt-1 text-xs text-subtle">
                  {n.posted_by}
                  {n.number?.display_phone_number ? ` · ${n.number.display_phone_number}` : ""}
                  {n.live ? "" : ` · ${ago(n.updated_at)}`}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 max-sm:pl-12">
              <Button size="sm" onClick={() => ask(n.prompt)}>
                <Sparkles />
                Open with assistant
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline">
                    Open with your AI
                    <ChevronDown className="text-subtle" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <a href={`https://claude.ai/new?q=${encodeURIComponent(external(n))}`} target="_blank" rel="noreferrer">
                      <AppLogo name="claude" />
                      Claude
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href={`https://chatgpt.com/?q=${encodeURIComponent(external(n))}`} target="_blank" rel="noreferrer">
                      <AppLogo name="openai" />
                      ChatGPT
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => copy(n)}>
                    <Copy />
                    Copy the prompt
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {!n.live && (
                <Button size="icon-sm" variant="ghost" aria-label="Dismiss" title="Dismiss" onClick={() => dismiss(n)}>
                  <X />
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
