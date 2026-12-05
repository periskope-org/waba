"use client";

/** The docs' interactive pieces: Copy page, "On this page" that follows the scroll, and the phone menu. */
import { Check, Copy, Menu } from "lucide-react";
import * as React from "react";
import { Toc } from "@/components/ds/nav";
import { Button } from "@/components/ds/primitives";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** Copies the page's markdown, for pasting into an AI. The check holds for a moment (hitstop). */
export function CopyPage({ mdPath }: { mdPath: string }) {
  const [state, setState] = React.useState<"idle" | "done" | "failed">("idle");
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={async () => {
        try {
          const r = await fetch(mdPath);
          await navigator.clipboard.writeText(await r.text());
          setState("done");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 1400);
      }}
    >
      {state === "done" ? <Check className="text-ok" /> : <Copy />}
      {state === "done" ? "Copied" : state === "failed" ? "Open Markdown instead" : "Copy page"}
    </Button>
  );
}

/** "On this page", with the section you're reading in ink. */
export function PageToc({ items }: { items: { id: string; label: string; depth?: 1 | 2 }[] }) {
  const [current, setCurrent] = React.useState<string | undefined>(items[0]?.id);
  React.useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const onScroll = () => {
      let cur: string | undefined = els[0]?.id;
      for (const e of els) if (e.getBoundingClientRect().top < 120) cur = e.id;
      // At the bottom of the page the last section may never reach the top; light it anyway.
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = els.at(-1)?.id;
      setCurrent(cur);
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => removeEventListener("scroll", onScroll);
  }, [items]);
  if (!items.length) return null;
  return <Toc items={items} current={current} />;
}

/** On phones the sidebar opens from a menu button in the top bar. */
export function MobileNav({ children, label }: { children: React.ReactNode; label: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open navigation" className="lg:hidden">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className={cn("ds w-[288px] gap-0 border-line bg-background p-0")} onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
        <SheetTitle className="sr-only">{label}</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}

/** Old links point at /docs/api#<tool>; send them to the tool on its group page. */
export function HashRedirect({ map }: { map: Record<string, string> }) {
  React.useEffect(() => {
    const h = location.hash.slice(1);
    if (map[h]) location.replace(`${map[h]}#${h}`);
  }, [map]);
  return null;
}
