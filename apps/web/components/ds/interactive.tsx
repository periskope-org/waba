"use client";

/** The design system's interactive parts: segmented control, theme switch, toast demo, motion lab, flow diagram. */
import { Bot, Moon, Server, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import * as React from "react";
import { toast } from "sonner";
import { AnimatedBeam } from "@/components/ui/animated-beam";
import { cn } from "@/lib/utils";
import { SideNav, type NavSection } from "./nav";
import { Button } from "./primitives";

/** A small choice among 2 to 4 options that changes the view in place (Light / Dark, cURL / Node). */
export function Segmented({ options, value, onChange, className }: { options: string[]; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <div role="radiogroup" className={cn("inline-flex h-8 items-center gap-0.5 rounded-control bg-surface-2 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={o === value}
          onClick={() => onChange(o)}
          className={cn(
            "h-7 rounded-[6px] px-2.5 text-small font-medium transition-[background-color,color,box-shadow] duration-150 ease-snappy",
            o === value ? "bg-background text-ink shadow-[0_0_0_1px_var(--ds-line),0_1px_2px_rgb(0_0_0/0.06)]" : "text-ink-3 hover:text-ink",
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function SegmentedDemo() {
  const [v, setV] = React.useState("Day");
  return <Segmented options={["Day", "Week", "Month"]} value={v} onChange={setV} />;
}

export function ThemeSwitch() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" aria-label="Switch between light and dark" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Moon className="dark:hidden" />
      <Sun className="hidden dark:block" />
    </Button>
  );
}

export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => toast("Template submitted", { description: "Meta usually reviews it within a few minutes." })}>
        Show a toast
      </Button>
      <Button
        variant="secondary"
        onClick={() =>
          toast("Number removed from the blocklist", {
            action: { label: "Undo", onClick: () => toast("Put back on the blocklist") },
          })
        }
      >
        Toast with Undo
      </Button>
    </div>
  );
}

const EASES = {
  "ease-out (snappy)": "cubic-bezier(0.23, 1, 0.32, 1)",
  "ease-in-out (move)": "cubic-bezier(0.77, 0, 0.175, 1)",
  "ease-in (never)": "cubic-bezier(0.55, 0, 1, 0.45)",
} as const;

/** Run the same 240ms move with each curve, so the difference is felt rather than described. */
export function MotionLab() {
  const [run, setRun] = React.useState(false);
  return (
    <div className="space-y-3">
      {Object.entries(EASES).map(([name, curve]) => (
        <div key={name} className="flex items-center gap-4">
          <span className={cn("w-40 shrink-0 text-small", name.includes("never") ? "text-bad" : "text-ink-2")}>{name}</span>
          <div className="@container relative h-8 flex-1 rounded-control bg-surface-2">
            <span
              className="absolute top-1 left-1 size-6 rounded-[6px] bg-ink"
              style={{ transform: run ? "translateX(min(420px, calc(100cqw - 2rem)))" : "none", transition: `transform 240ms ${curve}` }}
            />
          </div>
        </div>
      ))}
      <Button variant="secondary" size="sm" onClick={() => setRun((r) => !r)}>
        {run ? "Back" : "Play"}
      </Button>
    </div>
  );
}

/** Press-and-hold demo: buttons scale to 0.97 while pressed; a popover grows from its trigger at 0.96. */
export function PressDemo() {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="relative flex items-start gap-2">
      <Button onClick={() => setOpen((o) => !o)}>Open menu</Button>
      <Button variant="secondary">Press and hold</Button>
      {open && (
        <div className="absolute top-10 left-0 z-10 w-52 origin-top-left animate-enter rounded-card bg-background p-1 shadow-float">
          {["Rename", "Duplicate", "Archive"].map((x) => (
            <button key={x} onClick={() => setOpen(false)} className="flex h-8 w-full items-center rounded-[7px] px-2 text-ui text-ink-2 hover:bg-surface-2 hover:text-ink">
              {x}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Node({ ref, icon, label, brand }: { ref: React.RefObject<HTMLDivElement | null>; icon: React.ReactNode; label: string; brand?: boolean }) {
  return (
    <div className="z-10 flex flex-col items-center gap-2">
      <div ref={ref} className={cn("flex size-12 items-center justify-center rounded-card border bg-background [&_svg]:size-5", brand ? "border-brand-ink/40 text-brand-ink" : "border-line-strong text-ink-2")}>
        {icon}
      </div>
      <span className="text-small text-ink-3">{label}</span>
    </div>
  );
}

/** How waba.cloud works, as a diagram: your agent → waba.cloud → WhatsApp. Beams only for real data flow. */
export function FlowDiagram() {
  const box = React.useRef<HTMLDivElement>(null);
  const a = React.useRef<HTMLDivElement>(null);
  const b = React.useRef<HTMLDivElement>(null);
  const c = React.useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className="relative flex items-center justify-between px-6 py-8 sm:px-16">
      <Node ref={a} icon={<Bot />} label="Your agent" />
      <Node ref={b} icon={<Server />} label="waba.cloud" brand />
      <Node
        ref={c}
        icon={
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Z" />
          </svg>
        }
        label="WhatsApp"
      />
      <AnimatedBeam containerRef={box} fromRef={a} toRef={b} pathColor="var(--ds-line-strong)" pathOpacity={1} gradientStartColor="var(--ds-brand-ink)" gradientStopColor="var(--ds-brand-ink)" duration={4} />
      <AnimatedBeam containerRef={box} fromRef={b} toRef={c} pathColor="var(--ds-line-strong)" pathOpacity={1} gradientStartColor="var(--ds-brand-ink)" gradientStopColor="var(--ds-brand-ink)" duration={4} delay={1} />
    </div>
  );
}

/** The sidebar of a long page, with the section you're reading highlighted as you scroll. */
export function ScrollSpyNav({ sections }: { sections: NavSection[] }) {
  const [current, setCurrent] = React.useState("");
  React.useEffect(() => {
    const ids = sections.flatMap((s) => s.items.map((i) => i.href.slice(1)));
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const onScroll = () => {
      let cur = "";
      for (const e of els) if (e.getBoundingClientRect().top < 140) cur = e.id;
      setCurrent(cur ? `#${cur}` : "");
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => removeEventListener("scroll", onScroll);
  }, [sections]);
  return <SideNav sections={sections} current={current} />;
}
