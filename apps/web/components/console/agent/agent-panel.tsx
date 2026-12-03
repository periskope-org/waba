"use client";

/**
 * STUB. The right-hand agent panel. This whole file is replaced by the real panel; keep every piece of
 * panel logic in here so the swap is one file.
 *
 * Contract the console relies on:
 *   AgentProvider({ children })  wraps the console and holds the state
 *   AgentPanel()                 the right column (380px) when open; a sheet on narrow screens
 *   AgentToggle()                a small icon button for the page header area
 *   useAgent()                   { open, setOpen(v), ask(prompt) }: ask opens the panel with that prompt
 */

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { PanelRightClose, Sparkles } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

type AgentState = { open: boolean; setOpen(v: boolean): void; ask(prompt: string): void };
type Internal = AgentState & { prompt: string | null };

const Ctx = createContext<Internal | null>(null);

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  const ask = useCallback((p: string) => {
    setPrompt(p);
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ open, setOpen, ask, prompt }), [open, ask, prompt]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAgent(): AgentState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAgent must be used inside <AgentProvider>");
  return { open: c.open, setOpen: c.setOpen, ask: c.ask };
}

function Body({ prompt }: { prompt: string | null }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
        <Sparkles className="size-5" />
      </div>
      <p className="text-sm font-medium">The agent panel goes here</p>
      {prompt ? (
        <p className="text-sm text-muted-foreground">
          Asked: <span className="text-foreground">“{prompt}”</span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Ask it to do anything in this workspace.</p>
      )}
    </div>
  );
}

export function AgentPanel() {
  const c = useContext(Ctx);
  const mobile = useIsMobile();
  if (!c) return null;
  return (
    <>
      {c.open && !mobile && (
        <aside aria-label="Agent" className="sticky top-0 hidden h-svh w-[380px] shrink-0 flex-col border-l bg-background md:flex">
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Sparkles className="size-4 text-brand-ink" />
              Agent
            </p>
            <Button variant="ghost" size="icon-sm" aria-label="Close agent" onClick={() => c.setOpen(false)}>
              <PanelRightClose />
            </Button>
          </div>
          <Body prompt={c.prompt} />
        </aside>
      )}
      <Sheet open={c.open && mobile} onOpenChange={c.setOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[380px]">
          <SheetHeader className="h-14 justify-center border-b px-4">
            <SheetTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="size-4 text-brand-ink" />
              Agent
            </SheetTitle>
            <SheetDescription className="sr-only">Ask the agent to do things in this workspace.</SheetDescription>
          </SheetHeader>
          <Body prompt={c.prompt} />
        </SheetContent>
      </Sheet>
    </>
  );
}

export function AgentToggle({ className }: { className?: string }) {
  const { open, setOpen } = useAgent();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={open ? "Close agent" : "Open agent"}
          aria-pressed={open}
          onClick={() => setOpen(!open)}
          className={className}
        >
          <Sparkles className={open ? "text-brand-ink" : undefined} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{open ? "Close agent" : "Ask the agent"}</TooltipContent>
    </Tooltip>
  );
}
