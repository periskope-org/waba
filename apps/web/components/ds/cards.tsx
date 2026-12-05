/**
 * Cards (DESIGN-SYSTEM.md › Cards). One family: a 12px-radius surface with a hairline border and no shadow.
 * Each pattern below has one job; pick by the job, not the look. Magic UI is used only where the spec allows it.
 */
import { ArrowRight, ArrowUpRight, ChevronRight, Info, Lightbulb, TriangleAlert } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { BorderBeam } from "@/components/ui/border-beam";
import { DotPattern } from "@/components/ui/dot-pattern";
import { MagicCard } from "@/components/ui/magic-card";
import { NumberTicker } from "@/components/ui/number-ticker";
import { ShineBorder } from "@/components/ui/shine-border";
import { cn } from "@/lib/utils";
import { IconTile, StatusBadge, type Status } from "./primitives";

/** The base surface. Everything else is built from it. */
export function Card({ className, interactive, ...props }: React.ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-card border border-line bg-surface",
        interactive && "transition-[background-color,border-color] duration-150 ease-snappy hover:border-line-strong hover:bg-surface-2",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Navigation card (Linear docs' "Popular" tiles): an icon area, a hairline, then title and one line. For index
 * pages that send people somewhere. `glow` adds Magic UI's cursor light, for marketing and docs home only.
 */
export function LinkCard({ href, icon, title, children, glow, external }: { href: string; icon: React.ReactNode; title: string; children: React.ReactNode; glow?: boolean; external?: boolean }) {
  const body = (
    <>
      <div className="flex h-24 items-start p-4 text-ink-2 [&_svg]:size-4.5">{icon}</div>
      <div className="border-t border-line p-4 pt-3.5">
        <p className="flex items-center gap-1 text-ui font-medium text-ink">
          {title}
          {external ? <ArrowUpRight className="size-3.5 text-ink-3" /> : <ArrowRight className="size-3.5 -translate-x-1 text-ink-3 opacity-0 transition-[opacity,transform] duration-150 ease-snappy group-hover:translate-x-0 group-hover:opacity-100" />}
        </p>
        <p className="mt-1 text-small text-ink-3">{children}</p>
      </div>
    </>
  );
  const cls = "group block h-full rounded-card outline-none focus-visible:ring-2 focus-visible:ring-brand-ink/40";
  if (glow)
    return (
      <Link href={href} className={cls}>
        <MagicCard className="h-full rounded-card border border-line bg-surface" gradientColor="var(--ds-surface-3)" gradientFrom="var(--ds-line-strong)" gradientTo="var(--ds-line-strong)" gradientOpacity={0.6}>
          {body}
        </MagicCard>
      </Link>
    );
  return (
    <Link href={href} className={cls}>
      <Card interactive className="h-full">
        {body}
      </Card>
    </Link>
  );
}

/** Explains one capability: icon tile, title, two lines, optional visual underneath. Marketing and docs home. */
export function FeatureCard({ icon, title, children, visual, className }: { icon: React.ReactNode; title: string; children: React.ReactNode; visual?: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <div className="p-5">
        <IconTile>{icon}</IconTile>
        <h3 className="mt-4 text-title-4 text-ink">{title}</h3>
        <p className="mt-1.5 text-body text-ink-3">{children}</p>
      </div>
      {visual && <div className="mt-auto border-t border-line bg-background/40">{visual}</div>}
    </Card>
  );
}

/** One number that matters, counted up once when it scrolls into view. */
export function StatCard({ label, value, suffix, delta, decimals = 0 }: { label: string; value: number; suffix?: string; delta?: { value: string; good: boolean }; decimals?: number }) {
  return (
    <Card className="p-4">
      <p className="text-small text-ink-3">{label}</p>
      <p className="mt-2 flex items-baseline gap-1 text-title-2 text-ink tabular-nums">
        <NumberTicker value={value} decimalPlaces={decimals} className="tracking-[-0.03em] text-ink" />
        {suffix && <span className="text-title-4 text-ink-3">{suffix}</span>}
      </p>
      {delta && <p className={cn("mt-1 text-small", delta.good ? "text-ok" : "text-bad")}>{delta.value}</p>}
    </Card>
  );
}

const CALLOUT = {
  note: { icon: Info, cls: "text-info" },
  tip: { icon: Lightbulb, cls: "text-ok" },
  warning: { icon: TriangleAlert, cls: "text-warn" },
} as const;

/** An aside in prose. Tinted icon only; the surface stays neutral so a page of callouts doesn't shout. */
export function Callout({ kind = "note", title, children }: { kind?: keyof typeof CALLOUT; title?: string; children: React.ReactNode }) {
  const { icon: I, cls } = CALLOUT[kind];
  return (
    <Card className="flex gap-3 p-4">
      <I className={cn("mt-0.5 size-4 shrink-0", cls)} />
      <div className="text-body text-ink-2">
        {title && <p className="mb-0.5 font-medium text-ink">{title}</p>}
        {children}
      </div>
    </Card>
  );
}

/** OpenAI's quickstart: the pitch and two buttons on the left, the code on the right, on a tinted panel. */
export function QuickstartCard({ title, children, actions, code }: { title: string; children: React.ReactNode; actions: React.ReactNode; code: React.ReactNode }) {
  return (
    <div className="grid items-center gap-6 rounded-panel bg-surface-2 p-3 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="min-w-0 p-4 md:p-6">
        <h3 className="text-title-3 text-ink">{title}</h3>
        <p className="mt-2 text-body text-ink-3">{children}</p>
        <div className="mt-5 flex flex-wrap gap-2">{actions}</div>
      </div>
      <div className="min-w-0 [&>div]:bg-background">{code}</div>
    </div>
  );
}

/** A one-line offer with its action on the right ("Use waba.cloud from Claude"). */
export function ActionCard({ title, children, action }: { title: string; children: React.ReactNode; action: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-4 bg-background p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-ui font-semibold text-ink">{title}</p>
        <p className="mt-1 text-body text-ink-3">{children}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </Card>
  );
}

/** A path to choose between (OpenAI's "Build paths"): title, two lines, a link with an arrow. */
export function PathCard({ title, children, href, cta }: { title: string; children: React.ReactNode; href: string; cta: string }) {
  return (
    <Card className="flex flex-col bg-background p-5">
      <h3 className="text-title-4 text-ink">{title}</h3>
      <p className="mt-2 text-body text-ink-3">{children}</p>
      <Link href={href} className="group mt-5 inline-flex items-center gap-1 self-start text-ui font-medium text-ink">
        {cta}
        <ArrowUpRight className="size-3.5 transition-transform duration-150 ease-snappy group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </Link>
    </Card>
  );
}

/** A record in a short list: a WhatsApp number, a webhook, a key. Whole row is the link. */
export function RowCard({ href, avatar, title, meta, status, statusLabel }: { href: string; avatar: React.ReactNode; title: string; meta: string; status: Status; statusLabel: string }) {
  return (
    <Link href={href} className="group block rounded-card outline-none focus-visible:ring-2 focus-visible:ring-brand-ink/40">
      <Card interactive className="flex items-center gap-3 p-3 pr-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-small font-semibold text-ink-2">{avatar}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui font-medium text-ink tabular-nums">{title}</span>
          <span className="block truncate text-small text-ink-3">{meta}</span>
        </span>
        <StatusBadge status={status}>{statusLabel}</StatusBadge>
        <ChevronRight className="size-4 shrink-0 text-ink-4 transition-transform duration-150 ease-snappy group-hover:translate-x-0.5" />
      </Card>
    </Link>
  );
}

/** Nothing here yet: what this is for, and the one action that fills it. Dot pattern fades out from the top. */
export function EmptyCard({ icon, title, children, action }: { icon: React.ReactNode; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card className="relative flex flex-col items-center overflow-hidden px-6 py-12 text-center">
      <DotPattern width={14} height={14} cr={1} className="text-line-strong [mask-image:radial-gradient(260px_circle_at_50%_0%,white,transparent)]" />
      <IconTile size="lg" className="relative bg-background">
        {icon}
      </IconTile>
      <p className="relative mt-4 text-title-4 text-ink">{title}</p>
      <p className="relative mt-1.5 max-w-sm text-body text-ink-3">{children}</p>
      {action && <div className="relative mt-5">{action}</div>}
    </Card>
  );
}

/**
 * Something running now (a signup in progress, a broadcast sending). The border beam is the one moving thing
 * on the screen and means "live"; nothing else may use it.
 */
export function LiveCard({ title, children, steps }: { title: string; children?: React.ReactNode; steps: { label: string; state: "done" | "now" | "next" }[] }) {
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-ui font-semibold text-ink">{title}</p>
        <StatusBadge status="live" pill>
          Live
        </StatusBadge>
      </div>
      {children && <p className="mt-1 text-body text-ink-3">{children}</p>}
      <ol className="mt-4 space-y-2.5">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-2.5 text-small">
            <span
              className={cn(
                "flex size-4.5 items-center justify-center rounded-full border text-[10px]",
                s.state === "done" && "border-transparent bg-ok text-white",
                s.state === "now" && "border-brand-ink text-brand-ink",
                s.state === "next" && "border-line-strong",
              )}
            >
              {s.state === "done" ? "✓" : s.state === "now" ? <span className="size-1.5 animate-live rounded-full bg-brand-ink text-brand-ink" /> : null}
            </span>
            <span className={s.state === "next" ? "text-ink-4" : "text-ink-2"}>{s.label}</span>
          </li>
        ))}
      </ol>
      <BorderBeam size={90} duration={7} colorFrom="var(--ds-brand-ink)" colorTo="transparent" borderWidth={1} />
    </Card>
  );
}

/** A plan. `featured` gets the shine border, once per pricing table. */
export function PricingCard({ name, price, note, features, action, featured }: { name: string; price: string; note: string; features: string[]; action: React.ReactNode; featured?: boolean }) {
  return (
    <Card className={cn("relative flex flex-col p-6", featured && "bg-background")}>
      {featured && <ShineBorder borderWidth={1} duration={16} shineColor={["var(--ds-brand-ink)", "transparent", "var(--ds-line-strong)"]} />}
      <p className="text-ui font-medium text-ink-2">{name}</p>
      <p className="mt-3 text-title-1 text-ink">{price}</p>
      <p className="mt-1 text-small text-ink-3">{note}</p>
      <ul className="mt-6 mb-8 space-y-2.5">
        {features.map((f) => (
          <li key={f} className="flex gap-2.5 text-body text-ink-2">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" />
            {f}
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </Card>
  );
}

/** A dated entry (changelog, incident, event): date on the left, content on the right, hairline between. */
export function TimelineRow({ date, title, children, tag }: { date: string; title: string; children: React.ReactNode; tag?: React.ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-line py-5 sm:grid-cols-[140px_minmax(0,1fr)]">
      <p className="text-small text-ink-3 tabular-nums">{date}</p>
      <div>
        <p className="flex items-center gap-2 text-ui font-medium text-ink">
          {title}
          {tag}
        </p>
        <p className="mt-1 text-body text-ink-3">{children}</p>
      </div>
    </div>
  );
}
