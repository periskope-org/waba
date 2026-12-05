import { Activity, BookOpen, Bot, Boxes, Braces, Cable, CircleDot, CodeXml, Compass, FileCode2, FileText, GitBranch, Hand, Layers, LayoutGrid, MousePointerClick, Palette, PanelLeft, Ruler, Sparkles, TextCursorInput, Type, KeyRound, MessageSquareText, Phone, Plug, Rocket, Search, ShieldCheck, Webhook } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { ActionCard, Callout, Card, EmptyCard, FeatureCard, LinkCard, LiveCard, PathCard, PricingCard, QuickstartCard, RowCard, StatCard, TimelineRow } from "@/components/ds/cards";
import { CodeBlock } from "@/components/ds/code";
import { FlowDiagram, MotionLab, PressDemo, SidebarNav, SegmentedDemo, ThemeSwitch, ToastDemo } from "@/components/ds/interactive";
import { Crumbs, SideNav, SidebarShell, Toc, TopTabs, type NavSection } from "@/components/ds/nav";
import { Badge, Button, Input, Kbd, StatusBadge } from "@/components/ds/primitives";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";
import { BorderBeam } from "@/components/ui/border-beam";
import { DotPattern } from "@/components/ui/dot-pattern";
import { Marquee } from "@/components/ui/marquee";
import { ShineBorder } from "@/components/ui/shine-border";
import { cn } from "@/lib/utils";

export const metadata = { title: "Design system" };

const SECTIONS: NavSection[] = [
  { title: "Foundations", items: [
    { href: "#principles", icon: <Compass />, label: "Principles" },
    { href: "#color", icon: <Palette />, label: "Color" },
    { href: "#type", icon: <Type />, label: "Typography" },
    { href: "#space", icon: <Ruler />, label: "Spacing and radius" },
    { href: "#surfaces", icon: <Layers />, label: "Surfaces and depth" },
    { href: "#motion", icon: <Activity />, label: "Motion" },
    { href: "#feel", icon: <Hand />, label: "Feel" },
  ] },
  { title: "Components", items: [
    { href: "#buttons", icon: <MousePointerClick />, label: "Buttons" },
    { href: "#controls", icon: <TextCursorInput />, label: "Inputs and controls" },
    { href: "#status", icon: <CircleDot />, label: "Status and badges" },
    { href: "#code", icon: <CodeXml />, label: "Code" },
    { href: "#navigation", icon: <PanelLeft />, label: "Navigation" },
  ] },
  { title: "Cards", items: [
    { href: "#cards", icon: <LayoutGrid />, label: "Card patterns" },
    { href: "#magic", icon: <Sparkles />, label: "Magic UI" },
  ] },
  { title: "Patterns", items: [{ href: "#page", icon: <FileText />, label: "A docs page" }] },
];

const CURL = `curl https://mcp.waba.cloud/v1/message_send \\
  -H "Authorization: Bearer $WABA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
  "to": "+14155550123",
  "message": { "type": "text", "text": "Your order has shipped." },
  "idempotency_key": "order-1042-shipped"
}'`;
const NODE = `const res = await fetch("https://mcp.waba.cloud/v1/message_send", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.WABA_API_KEY}\`, "Content-Type": "application/json" },
  // Replies are free inside the 24-hour window.
  body: JSON.stringify({ to: "+14155550123", message: { type: "text", text: "Your order has shipped." } }),
});`;

// ───────────────────────── page building blocks ─────────────────────────

function Section({ id, eyebrow, title, children, lead }: { id: string; eyebrow: string; title: string; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-line pt-14 pb-4 first:border-t-0 first:pt-0">
      <p className="text-eyebrow text-ink-3">{eyebrow}</p>
      <h2 className="mt-1.5 text-title-2 text-ink">{title}</h2>
      {lead && <p className="mt-3 max-w-2xl text-lead text-ink-2">{lead}</p>}
      <div className="mt-8 space-y-6">{children}</div>
    </section>
  );
}

/** A design card: the thing itself on a quiet stage, then its name, token and the rule for using it. */
function Spec({ name, token, children, rule, stage = "plain", className }: { name: string; token?: string; children: React.ReactNode; rule: React.ReactNode; stage?: "plain" | "dots" | "none"; className?: string }) {
  return (
    <Card className={cn("flex flex-col overflow-hidden bg-background", className)}>
      <div className={cn("relative flex min-h-36 flex-1 items-center justify-center p-6", stage !== "none" && "bg-surface")}>
        {stage === "dots" && <DotPattern width={12} height={12} cr={0.8} className="text-line-strong [mask-image:radial-gradient(ellipse_at_center,white,transparent_75%)]" />}
        <div className="relative w-full min-w-0">{children}</div>
      </div>
      <div className="border-t border-line p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-ui font-medium text-ink">{name}</p>
          {token && <code className="rounded-tag bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px] text-ink-2">{token}</code>}
        </div>
        <p className="mt-1 text-small text-ink-3">{rule}</p>
      </div>
    </Card>
  );
}

function Grid({ cols = 3, children }: { cols?: 2 | 3 | 4; children: React.ReactNode }) {
  return <div className={cn("grid gap-4", cols === 2 && "md:grid-cols-2", cols === 3 && "md:grid-cols-2 xl:grid-cols-3", cols === 4 && "grid-cols-2 xl:grid-cols-4")}>{children}</div>;
}

function Principle({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line pt-4">
      <p className="font-mono text-small text-ink-4">{n}</p>
      <p className="mt-2 text-title-4 text-ink">{title}</p>
      <p className="mt-1.5 text-body text-ink-3">{children}</p>
    </div>
  );
}

const SWATCHES: { group: string; items: [string, string, string, string, string][] }[] = [
  { group: "Surfaces", items: [
    ["canvas", "--ds-canvas", "#ffffff", "#08090a", "The page."],
    ["surface", "--ds-surface", "#fbfbfb", "#0f1011", "Cards, sidebar, code."],
    ["surface-2", "--ds-surface-2", "#f4f4f5", "#161718", "Hover, inset, quiet fill."],
    ["surface-3", "--ds-surface-3", "#ececee", "#1d1e20", "Selected, pressed."],
  ] },
  { group: "Lines", items: [
    ["line", "--ds-line", "#ebebed", "#1f2023", "Every hairline and card border."],
    ["line-strong", "--ds-line-strong", "#dcdce0", "#2d2e33", "Inputs, secondary buttons, dividers that must read."],
  ] },
  { group: "Ink", items: [
    ["ink", "--ds-ink", "#0c0c0d", "#f7f8f8", "Titles, primary text, primary button."],
    ["ink-2", "--ds-ink-2", "#46474c", "#c3c6cc", "Body copy."],
    ["ink-3", "--ds-ink-3", "#76777e", "#8a8f98", "Secondary text, captions, icons."],
    ["ink-4", "--ds-ink-4", "#a5a6ac", "#5b5f66", "Placeholders, line numbers, disabled."],
  ] },
  { group: "Brand", items: [
    ["brand", "--ds-brand", "#25d366", "#25d366", "The logo only."],
    ["brand-ink", "--ds-brand-ink", "#128c4a", "#3ddc84", "Focus ring, live dot, the one hero CTA."],
    ["brand-tint", "--ds-brand-tint", "9%", "12%", "Behind brand-ink: live pill, brand icon tile."],
  ] },
  { group: "Status", items: [
    ["ok", "--ds-ok", "#1f8f50", "#4cc77f", "Healthy, delivered, passed."],
    ["warn", "--ds-warn", "#b26b00", "#e3a646", "Needs attention soon."],
    ["bad", "--ds-bad", "#cf3b2d", "#f0705f", "Failed, blocked, destructive."],
    ["info", "--ds-info", "#3f65a8", "#86a6dc", "Neutral notes."],
  ] },
];

const TYPE: [string, string, string, string][] = [
  ["display", "text-display", "56 / 1.05 · 600 · −3.5%", "One per marketing page."],
  ["title-1", "text-title-1", "40 / 1.10 · 600 · −3%", "Docs home, pricing figures."],
  ["title-2", "text-title-2", "32 / 1.15 · 600 · −2.5%", "Page titles."],
  ["title-3", "text-title-3", "24 / 1.25 · 600 · −2%", "Sections in a page."],
  ["title-4", "text-title-4", "17 / 1.35 · 600 · −1.2%", "Card titles, sub-sections."],
  ["lead", "text-lead", "17 / 1.60 · 400 · −1.1%", "The sentence under a title."],
  ["body", "text-body", "15 / 1.65 · 400 · −0.6%", "Docs and marketing prose."],
  ["ui", "text-ui", "14 / 1.45 · 400–500", "Buttons, nav, inputs, console tables."],
  ["small", "text-small", "13 / 1.45 · 400–500", "Meta, captions in lists, dense console."],
  ["caption", "text-caption", "12 / 1.40 · 400–500", "Badges, footnotes."],
  ["eyebrow", "text-eyebrow", "12 / 1.30 · 500 · +1%", "Sentence-case labels above titles. Never uppercase."],
  ["code", "font-mono text-code", "13 / 1.65 · Geist Mono", "Code and identifiers."],
];

// ───────────────────────── the page ─────────────────────────

export default function DesignSystemPage() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-background/85 backdrop-blur-md">
        <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 text-ui font-semibold tracking-[-0.01em]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mark.png" alt="" width={22} height={22} className="rounded-[6px]" />
            waba.cloud
          </Link>
          <span className="h-4 w-px bg-line-strong" />
          <span className="text-ui text-ink-2">Design system</span>
          <Badge variant="outline" className="ml-1">v1</Badge>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="sm" className="hidden sm:inline-flex" asChild>
              <a href="https://github.com/periskope-org/waba/blob/main/apps/web/DESIGN-SYSTEM.md">DESIGN-SYSTEM.md</a>
            </Button>
            <ThemeSwitch />
          </div>
        </div>
      </header>

      <div className="grid lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] border-r border-line lg:block">
          <SidebarShell
            brand={<span className="text-small text-ink-3">Version 1 · Dec 2026</span>}
            nav={<SidebarNav sections={SECTIONS} spy />}
            footer={[
              { href: "https://github.com/periskope-org/waba/blob/main/apps/web/DESIGN-SYSTEM.md", label: "DESIGN-SYSTEM.md", icon: <FileCode2 /> },
              { href: "/docs", label: "Docs", icon: <BookOpen /> },
              { href: "https://github.com/periskope-org/waba", label: "GitHub", icon: <GitBranch /> },
            ]}
          />
        </aside>

        <main className="min-w-0 px-4 py-10 sm:px-8 lg:px-14 lg:py-14">
          <div className="mx-auto max-w-[1080px]">
            <div className="relative overflow-hidden pb-14">
              <AnimatedShinyText className="mx-0 inline-flex h-7 items-center rounded-full border border-line px-3 text-small">
                One system for the site, the docs and the console
              </AnimatedShinyText>
              <h1 className="mt-5 max-w-3xl text-display text-ink">Quiet, exact, and the same everywhere.</h1>
              <p className="mt-5 max-w-2xl text-lead text-ink-2">
                waba.cloud is ink on paper with one green accent used scarcely. Hierarchy comes from surfaces and hairlines, not shadows or colour. Type is
                tight at the top and calm in the body. Motion is fast, and only where it tells you something.
              </p>
            </div>

            {/* ── Principles ── */}
            <Section id="principles" eyebrow="Foundations" title="Principles">
              <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
                <Principle n="01" title="Restraint is the brand">
                  One accent, used for the logo, focus, live state and one hero action. If green appears twice on a screen, one is wrong.
                </Principle>
                <Principle n="02" title="Surfaces, not shadows">
                  Depth is a ladder of four surfaces and two hairlines. Only things that float above the page (menus, dialogs, toasts) cast a shadow.
                </Principle>
                <Principle n="03" title="Ink carries meaning">
                  The current item, the important number, the selected tab: shown by ink and weight. Colour is reserved for status.
                </Principle>
                <Principle n="04" title="Fast, or not at all">
                  Under 300ms, ease-out, transform and opacity only. Anything people do many times a day (typing, keyboard actions, tab switches) does not animate.
                </Principle>
                <Principle n="05" title="Forgive the user">
                  Grace periods, big hit areas, Undo instead of confirm for anything reversible. Build for how people behave, not the rules.
                </Principle>
                <Principle n="06" title="One component per job">
                  Pick the card or control by its job (navigate, explain, show status, show a record). Never invent a variant for one screen.
                </Principle>
              </div>
            </Section>

            {/* ── Color ── */}
            <Section id="color" eyebrow="Foundations" title="Color" lead="Five families, each a CSS variable with a light and a dark value. Utilities are named after the role: bg-surface-2, text-ink-3, border-line.">
              {SWATCHES.map((g) => (
                <div key={g.group}>
                  <p className="mb-3 text-ui font-medium text-ink">{g.group}</p>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {g.items.map(([name, v, light, dark, use]) => (
                      <Card key={name} className="overflow-hidden bg-background">
                        <div className="h-16 border-b border-line" style={{ background: `var(${v})` }} />
                        <div className="p-3">
                          <p className="text-ui font-medium text-ink">{name}</p>
                          <p className="mt-0.5 font-mono text-[11.5px] text-ink-3">
                            {light} · {dark}
                          </p>
                          <p className="mt-1.5 text-small text-ink-3">{use}</p>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              ))}
            </Section>

            {/* ── Type ── */}
            <Section id="type" eyebrow="Foundations" title="Typography" lead="Inter with optical sizing for everything, Geist Mono for code. Tracking tightens as size grows; body stays close to zero. Sentence case everywhere, including labels.">
              <Card className="divide-y divide-line bg-background">
                {TYPE.map(([name, cls, spec, use]) => (
                  <div key={name} className="grid items-baseline gap-2 p-5 md:grid-cols-[120px_minmax(0,1fr)_220px]">
                    <code className="font-mono text-small text-ink-3">{name}</code>
                    <p className={cn(cls, "truncate text-ink")}>{name === "code" ? "message_send({ to })" : name === "eyebrow" ? "Getting started" : "Send WhatsApp from your agent"}</p>
                    <div className="text-small">
                      <p className="text-ink-2 tabular-nums">{spec}</p>
                      <p className="text-ink-4">{use}</p>
                    </div>
                  </div>
                ))}
              </Card>
            </Section>

            {/* ── Space ── */}
            <Section id="space" eyebrow="Foundations" title="Spacing and radius" lead="A 4px grid. Gaps inside a component are 4 to 16; between components 24 to 48; between page sections 56 to 96.">
              <Grid cols={2}>
                <Spec name="Spacing" token="4px base" rule="4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 · 96. Nothing in between.">
                  <div className="flex items-end justify-center gap-2">
                    {[4, 8, 12, 16, 24, 32, 48, 64].map((s) => (
                      <div key={s} className="flex flex-col items-center gap-2">
                        <div className="w-4 rounded-[3px] bg-ink/80" style={{ height: s }} />
                        <span className="font-mono text-[10.5px] text-ink-3">{s}</span>
                      </div>
                    ))}
                  </div>
                </Spec>
                <Spec name="Radius" token="rounded-*" rule="tag 6 · control 8 · card 12 · panel 16 · full for pills and avatars. Nested corners shrink by the padding.">
                  <div className="flex items-end justify-center gap-4">
                    {[["tag", "rounded-tag"], ["control", "rounded-control"], ["card", "rounded-card"], ["panel", "rounded-panel"], ["full", "rounded-full"]].map(([n, c]) => (
                      <div key={n} className="flex flex-col items-center gap-2">
                        <div className={cn("size-12 border border-line-strong bg-background", c)} />
                        <span className="text-caption text-ink-3">{n}</span>
                      </div>
                    ))}
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Surfaces ── */}
            <Section id="surfaces" eyebrow="Foundations" title="Surfaces and depth" lead="Lift is a step up the surface ladder with a hairline. A shadow means the thing floats above the page and will go away.">
              <Grid cols={3}>
                <Spec name="The ladder" token="canvas → surface-3" rule="Each step is one level of nesting: page, card, inset, selected." stage="none">
                  <div className="rounded-card border border-line bg-background p-3">
                    <div className="rounded-[10px] border border-line bg-surface p-3">
                      <div className="rounded-[8px] bg-surface-2 p-3">
                        <div className="rounded-[6px] bg-surface-3 p-2 text-center text-caption text-ink-2">surface-3</div>
                      </div>
                    </div>
                  </div>
                </Spec>
                <Spec name="Float" token="shadow-float" rule="Menus, popovers, dialogs, toasts. Never on a card in the page.">
                  <div className="mx-auto w-48 rounded-card bg-background p-1 shadow-float">
                    {["Copy link", "Rename", "Delete"].map((x) => (
                      <div key={x} className={cn("rounded-[7px] px-2 py-1.5 text-ui", x === "Rename" ? "bg-surface-2 text-ink" : "text-ink-2", x === "Delete" && "text-bad")}>
                        {x}
                      </div>
                    ))}
                  </div>
                </Spec>
                <Spec name="Hairline" token="border-line" rule="1px, always. Two lines touching become one: use divide-y, not borders on both sides.">
                  <div className="mx-auto w-56 divide-y divide-line rounded-card border border-line bg-background">
                    {["Webhooks", "API keys", "Team"].map((x) => (
                      <div key={x} className="px-3 py-2 text-ui text-ink-2">
                        {x}
                      </div>
                    ))}
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Motion ── */}
            <Section id="motion" eyebrow="Foundations" title="Motion" lead="After Emil Kowalski's rules: frequency decides motion, ease-out for anything entering or leaving, under 300ms, transform and opacity only.">
              <Grid cols={3}>
                <Spec name="Durations" token="duration-*" rule="press 120 · hover 120–150 · tooltip 150 · menu 180 · dialog 240. Nothing over 300." stage="none">
                  <div className="space-y-2">
                    {[["press", 120], ["tooltip", 150], ["menu", 180], ["dialog", 240], ["max", 300]].map(([n, ms]) => (
                      <div key={n} className="flex items-center gap-3">
                        <span className="w-14 text-small text-ink-3">{n}</span>
                        <div className="h-1.5 rounded-full bg-ink/80" style={{ width: `${(Number(ms) / 300) * 100}%` }} />
                        <span className="font-mono text-[11px] text-ink-3">{ms}</span>
                      </div>
                    ))}
                  </div>
                </Spec>
                <Spec name="Easing" token="ease-snappy · ease-move" rule="snappy (0.23, 1, 0.32, 1) for enter, exit and press. move (0.77, 0, 0.175, 1) only for things already on screen changing place. Never ease-in.">
                  <svg viewBox="0 0 100 60" className="mx-auto h-24 w-40 overflow-visible">
                    <path d="M0 60 C 23 0, 32 0, 100 0" fill="none" stroke="var(--ds-ink)" strokeWidth="1.5" />
                    <path d="M0 60 C 77 60, 17.5 0, 100 0" fill="none" stroke="var(--ds-ink-4)" strokeWidth="1.5" strokeDasharray="3 3" />
                  </svg>
                </Spec>
                <Spec name="Physics" token="scale 0.97 / 0.96" rule="Press scales to 0.97. Popovers grow from their trigger at 0.96, never from 0. Modals stay centred.">
                  <PressDemo />
                </Spec>
              </Grid>
              <Card className="bg-background p-5">
                <p className="mb-4 text-ui font-medium text-ink">Same move, three curves</p>
                <MotionLab />
              </Card>
            </Section>

            {/* ── Feel ── */}
            <Section id="feel" eyebrow="Foundations" title="Feel" lead="Four ideas borrowed from games. They're why one app feels fair and fast and another, with the same features, feels cheap.">
              <Grid cols={2}>
                <Spec name="Coyote time" rule="Keep things working a moment past the edge: menus close 150ms after the pointer leaves, hit areas are at least 32px, Undo for 5 seconds instead of 'Are you sure?'." stage="dots">
                  <div className="mx-auto flex w-fit items-center gap-3 rounded-card bg-background px-3 py-2 shadow-float">
                    <span className="text-ui text-ink-2">Number removed from blocklist</span>
                    <Button variant="ghost" size="sm" className="text-ink">
                      Undo
                    </Button>
                  </div>
                </Spec>
                <Spec name="Hitstop" rule="Hold the moment of success before resetting: Copied stays 1.4s; a sent message settles before the list moves." stage="dots">
                  <div className="mx-auto w-fit">
                    <CodeBlock tabs={[{ label: "Key", code: "wk_live_5xq…f2a" }]} numbered={false} className="w-72" />
                  </div>
                </Spec>
                <Spec name="Impact frame" rule="Break the pattern once, for the moment that matters most: the first number connected, the first message delivered. Once per account, never on routine success." stage="dots">
                  <div className="mx-auto w-fit rounded-card border border-brand-ink/30 bg-brand-tint px-4 py-3 text-center">
                    <p className="text-ui font-semibold text-brand-ink">Your number is live</p>
                    <p className="text-small text-ink-2">+91 98107 08044 can send and receive.</p>
                  </div>
                </Spec>
                <Spec name="Perceived latency" rule="Show progress in the shape of what's coming: skeletons that match the layout, steps for Meta's signup, optimistic rows. A blank spinner feels twice as long." stage="dots">
                  <div className="mx-auto w-64 space-y-2">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex items-center gap-3 rounded-card border border-line bg-background p-2.5">
                        <div className="size-7 animate-pulse rounded-full bg-surface-3" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-2 w-3/4 animate-pulse rounded-full bg-surface-3" />
                          <div className="h-2 w-1/2 animate-pulse rounded-full bg-surface-2" />
                        </div>
                      </div>
                    ))}
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Buttons ── */}
            <Section id="buttons" eyebrow="Components" title="Buttons" lead="Five variants and three sizes. A screen has one primary. Brand green is for the single conversion action on a marketing page, nowhere else.">
              <Grid cols={3}>
                <Spec name="Primary" token="variant=primary" rule="The main action. One per view.">
                  <div className="flex justify-center gap-2">
                    <Button>Create API key</Button>
                    <Button shape="pill">Get started</Button>
                  </div>
                </Spec>
                <Spec name="Secondary" token="variant=secondary" rule="Next to a primary, or alone when no action dominates.">
                  <div className="flex justify-center gap-2">
                    <Button variant="secondary">View docs</Button>
                    <Button variant="secondary" size="icon" aria-label="Search">
                      <Search />
                    </Button>
                  </div>
                </Spec>
                <Spec name="Brand" token="variant=brand" rule="Marketing hero only: 'Connect WhatsApp'. Never in the console or docs.">
                  <div className="flex justify-center">
                    <Button variant="brand" size="lg" shape="pill">
                      Connect WhatsApp
                    </Button>
                  </div>
                </Spec>
                <Spec name="Ghost" token="variant=ghost" rule="Toolbars, table rows, the theme toggle. Text-only until hovered.">
                  <div className="flex justify-center gap-1">
                    <Button variant="ghost">Copy page</Button>
                    <Button variant="ghost">Markdown</Button>
                  </div>
                </Spec>
                <Spec name="Danger" token="variant=danger" rule="Only inside the confirm for something that can't be undone. Reversible? Use Undo instead.">
                  <div className="flex justify-center gap-2">
                    <Button variant="secondary">Cancel</Button>
                    <Button variant="danger">Delete webhook</Button>
                  </div>
                </Spec>
                <Spec name="Sizes" token="sm 28 · md 32 · lg 40" rule="md everywhere; sm in dense rows; lg only for marketing CTAs.">
                  <div className="flex items-center justify-center gap-2">
                    <Button size="sm">Small</Button>
                    <Button>Medium</Button>
                    <Button size="lg">Large</Button>
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Controls ── */}
            <Section id="controls" eyebrow="Components" title="Inputs and controls">
              <Grid cols={3}>
                <Spec name="Text input" token="h 32 · control" rule="Label above, hint below in ink-3, error below in bad. Focus is a brand-ink ring at 15%.">
                  <div className="mx-auto max-w-64 space-y-1.5">
                    <label className="text-small font-medium text-ink">Webhook URL</label>
                    <Input placeholder="https://example.com/hooks/whatsapp" />
                    <p className="text-caption text-ink-3">We sign every request with your secret.</p>
                  </div>
                </Spec>
                <Spec name="Segmented" token="Segmented" rule="Two to four options that change the view in place. More than four: a select.">
                  <div className="flex justify-center">
                    <SegmentedDemo />
                  </div>
                </Spec>
                <Spec name="Keys" token="Kbd" rule="Shortcuts in menus, tooltips and docs. One key per box.">
                  <p className="text-center text-ui text-ink-2">
                    Search <Kbd>⌘</Kbd> <Kbd>K</Kbd> · New <Kbd>C</Kbd>
                  </p>
                </Spec>
                <Spec name="Toast" token="sonner" rule="Bottom right, one line, an action when it can be undone. Never for errors that need a decision." className="md:col-span-2 xl:col-span-3">
                  <div className="flex justify-center">
                    <ToastDemo />
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Status ── */}
            <Section id="status" eyebrow="Components" title="Status and badges" lead="Status is a dot and one word. A badge is a neutral label. Neither is a button.">
              <Grid cols={2}>
                <Spec name="Status" token="StatusBadge" rule="ok · warn · bad · info · neutral · live. Plain in lists; pill when it must stand out on a card.">
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex flex-wrap justify-center gap-4">
                      <StatusBadge status="ok">Healthy</StatusBadge>
                      <StatusBadge status="warn">Quality medium</StatusBadge>
                      <StatusBadge status="bad">Disconnected</StatusBadge>
                      <StatusBadge status="neutral">Pending</StatusBadge>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <StatusBadge status="ok" pill>Delivered</StatusBadge>
                      <StatusBadge status="warn" pill>Paused</StatusBadge>
                      <StatusBadge status="bad" pill>Failed</StatusBadge>
                      <StatusBadge status="live" pill>Sending</StatusBadge>
                    </div>
                  </div>
                </Spec>
                <Spec name="Badge" token="Badge" rule="Scopes, topics, plan names, counts. soft by default; mono for identifiers.">
                  <div className="flex flex-wrap justify-center gap-2">
                    <Badge>Marketing</Badge>
                    <Badge variant="outline">Enterprise</Badge>
                    <Badge variant="mono">messages.send</Badge>
                    <Badge variant="mono">POST</Badge>
                  </div>
                </Spec>
              </Grid>
            </Section>

            {/* ── Code ── */}
            <Section id="code" eyebrow="Components" title="Code" lead="Code sits on surface with a hairline, a header for language tabs and copy, and line numbers in ink-4. Four quiet syntax colours.">
              <CodeBlock tabs={[{ label: "cURL", code: CURL }, { label: "JavaScript", code: NODE }]} />
              <p className="text-body text-ink-2">
                Inline code looks like <code className="rounded-tag bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em] text-ink">message_send</code>: surface-2, no border.
              </p>
            </Section>

            {/* ── Navigation ── */}
            <Section id="navigation" eyebrow="Components" title="Navigation" lead="The current place is ink on surface-3. Sections are sentence-case eyebrows. The right column says where you are on the page.">
              <Grid cols={3}>
                <Spec name="Sidebar" token="SideNav" rule="Icon 16, label 14. Children indent under a hairline when their parent is open." stage="none">
                  <SideNav
                    current="/numbers"
                    sections={[
                      { title: "Getting started", items: [{ href: "/start", label: "Start guide", icon: <Rocket /> }] },
                      { title: "Messaging", items: [{ href: "/numbers", label: "Numbers", icon: <Phone />, children: [{ href: "/numbers", label: "Connect a number" }, { href: "/x", label: "Quality" }] }, { href: "/templates", label: "Templates", icon: <FileText /> }, { href: "/hooks", label: "Webhooks", icon: <Webhook /> }] },
                    ]}
                  />
                </Spec>
                <Spec name="Top tabs" token="TopTabs" rule="Sections of a product area. Ink underline, 2px." stage="none">
                  <TopTabs current="/a" items={[{ href: "/a", label: "Overview" }, { href: "/b", label: "Guides" }, { href: "/c", label: "Cookbook" }, { href: "/d", label: "API reference" }]} />
                  <div className="mt-6">
                    <Crumbs items={[{ href: "/docs", label: "Docs" }, { href: "/docs/api", label: "API reference" }, { label: "Messages" }]} />
                  </div>
                </Spec>
                <Spec name="On this page" token="Toc" rule="Long pages only. The current section is ink with an ink line." stage="none">
                  <Toc current="b" items={[{ id: "a", label: "Overview" }, { id: "b", label: "Creating templates" }, { id: "c", label: "Variables", depth: 2 }, { id: "d", label: "Review times" }]} />
                </Spec>
              </Grid>
            </Section>

            {/* ── Cards ── */}
            <Section id="cards" eyebrow="Cards" title="Card patterns" lead="Every card is the same surface: 12px radius, hairline, no shadow. What changes is the job. Pick by the job.">
              <div>
                <p className="mb-3 text-ui font-medium text-ink">Navigate: LinkCard</p>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <LinkCard href="#" icon={<Rocket />} title="Start guide">
                    Connect a number and send your first message
                  </LinkCard>
                  <LinkCard href="#" icon={<Bot />} title="Use with your AI">
                    Claude, ChatGPT, Cursor over MCP
                  </LinkCard>
                  <LinkCard href="#" icon={<Braces />} title="API reference" glow>
                    Every tool, its parameters and a request
                  </LinkCard>
                  <LinkCard href="#" icon={<BookOpen />} title="Cookbook" glow>
                    Broadcasts, templates, replies, number health
                  </LinkCard>
                </div>
                <p className="mt-2 text-small text-ink-3">The last two have Magic UI&apos;s cursor light (glow). Docs home and marketing only.</p>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Start: QuickstartCard and ActionCard</p>
                <div className="space-y-3">
                  <QuickstartCard
                    title="Developer quickstart"
                    actions={
                      <>
                        <Button shape="pill">Get started</Button>
                        <Button variant="secondary" shape="pill">
                          Create API key
                        </Button>
                      </>
                    }
                    code={<CodeBlock tabs={[{ label: "cURL", code: CURL }, { label: "JavaScript", code: NODE }]} />}
                  >
                    Send your first WhatsApp message in minutes. One API key, one request.
                  </QuickstartCard>
                  <ActionCard title="Use waba.cloud from Claude and ChatGPT" action={<Button variant="secondary" shape="pill">Add the connector</Button>}>
                    The MCP connector signs in with your waba.cloud account and gives your AI every tool, with the same limits as the API.
                  </ActionCard>
                </div>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Choose: PathCard</p>
                <Grid cols={2}>
                  <PathCard title="HTTP API" href="#" cta="Start with the API">
                    Call every tool from your own code with an API key, and receive signed webhooks.
                  </PathCard>
                  <PathCard title="MCP" href="#" cta="Connect your AI">
                    Let Claude, ChatGPT or Cursor run WhatsApp for you, asking before anything sends.
                  </PathCard>
                </Grid>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Explain: FeatureCard</p>
                <Grid cols={3}>
                  <FeatureCard icon={<ShieldCheck />} title="Guardrails built in">
                    Opt-ins, template checks and quality monitoring that slows sending before Meta does.
                  </FeatureCard>
                  <FeatureCard icon={<Webhook />} title="Signed webhooks">
                    Standard Webhooks signatures, retries with backoff, and replay from the console.
                  </FeatureCard>
                  <FeatureCard icon={<Cable />} title="Same tools, two doors" visual={<FlowDiagram />}>
                    Your agent over MCP and your code over HTTP call exactly the same tools.
                  </FeatureCard>
                </Grid>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Measure: StatCard</p>
                <Grid cols={4}>
                  <StatCard label="Messages today" value={1284} delta={{ value: "+12% vs yesterday", good: true }} />
                  <StatCard label="Delivered" value={98.6} decimals={1} suffix="%" />
                  <StatCard label="Read" value={71.2} decimals={1} suffix="%" />
                  <StatCard label="Opt-outs" value={0.4} decimals={1} suffix="%" delta={{ value: "+0.2 pts", good: false }} />
                </Grid>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">List: RowCard</p>
                <div className="max-w-2xl space-y-2">
                  <RowCard href="#" avatar="B" title="+91 98107 08044" meta="Basis Money · Cloud API · 2,000 / day" status="ok" statusLabel="Healthy" />
                  <RowCard href="#" avatar="B" title="+91 92057 59988" meta="Basis Support · Cloud API · 250 / day" status="warn" statusLabel="Quality medium" />
                </div>
              </div>

              <Grid cols={2}>
                <div>
                  <p className="mb-3 text-ui font-medium text-ink">Running now: LiveCard</p>
                  <LiveCard
                    title="Connecting +91 98107 08044"
                    steps={[
                      { label: "Signed in with Facebook", state: "done" },
                      { label: "Business portfolio chosen", state: "done" },
                      { label: "Verifying the number by SMS", state: "now" },
                      { label: "Registering on the Cloud API", state: "next" },
                    ]}
                  >
                    Finish the steps in Meta&apos;s window. This page updates by itself.
                  </LiveCard>
                </div>
                <div>
                  <p className="mb-3 text-ui font-medium text-ink">Nothing yet: EmptyCard</p>
                  <EmptyCard icon={<Phone />} title="Connect your WhatsApp number" action={<Button>Connect a number</Button>}>
                    Log in with Facebook, pick your business and verify the number. About 5 minutes.
                  </EmptyCard>
                </div>
              </Grid>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Aside: Callout</p>
                <div className="max-w-2xl space-y-2">
                  <Callout kind="note" title="Replies are free">
                    Messages inside the 24-hour window after a customer writes don&apos;t cost anything.
                  </Callout>
                  <Callout kind="warning">Marketing templates need a recorded opt-in for every recipient.</Callout>
                </div>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Price: PricingCard</p>
                <Grid cols={2}>
                  <PricingCard name="Free" price="$0" note="You pay Meta directly, at its rates." features={["Every feature and API", "Up to 2 WhatsApp numbers", "Signed webhooks with retries", "Community support on GitHub"]} action={<Button variant="secondary" className="w-full">Get started</Button>} />
                  <PricingCard featured name="Enterprise" price="Custom" note="For teams with more numbers and stricter needs." features={["Dedicated WhatsApp group with our team", "Custom migration and implementation", "On-prem hosting", "More than 2 numbers"]} action={<Button className="w-full">Contact sales</Button>} />
                </Grid>
              </div>

              <div>
                <p className="mb-3 text-ui font-medium text-ink">Dated: TimelineRow</p>
                <div className="max-w-3xl border-b border-line">
                  <TimelineRow date="Dec 5, 2026" title="Docs redesigned" tag={<Badge>Docs</Badge>}>
                    One page per tool group, parameters beside each request.
                  </TimelineRow>
                  <TimelineRow date="Dec 4, 2026" title="Two numbers per workspace" tag={<Badge>Console</Badge>}>
                    Numbers are cards with their health; more is Enterprise.
                  </TimelineRow>
                </div>
              </div>
            </Section>

            {/* ── Magic UI ── */}
            <Section id="magic" eyebrow="Cards" title="Magic UI, and where it's allowed" lead="Each effect has one job. Used anywhere else it turns into decoration, and decoration is what makes a UI feel cheap.">
              <Grid cols={3}>
                <Spec name="Magic card" token="LinkCard glow" rule="A soft light that follows the cursor. Navigation cards on the docs home and marketing pages. Never in the console.">
                  <LinkCard href="#" icon={<KeyRound />} title="Authentication" glow>
                    API keys and OAuth
                  </LinkCard>
                </Spec>
                <Spec name="Border beam" token="LiveCard" rule="Something is running right now. One on screen at most. Stops when it finishes.">
                  <Card className="relative overflow-hidden bg-background p-4">
                    <StatusBadge status="live" pill>
                      Sending 1,240 of 5,000
                    </StatusBadge>
                    <BorderBeamDemo />
                  </Card>
                </Spec>
                <Spec name="Shine border" token="PricingCard featured" rule="The recommended plan. Once per pricing table.">
                  <PricingMini />
                </Spec>
                <Spec name="Number ticker" token="StatCard" rule="Counts up once when the number scrolls into view. Headline numbers only, never in tables.">
                  <StatCard label="Messages this month" value={48210} />
                </Spec>
                <Spec name="Shiny text" token="AnimatedShinyText" rule="The announcement pill above a hero. One per page.">
                  <div className="flex justify-center">
                    <AnimatedShinyText className="mx-0 inline-flex h-7 items-center rounded-full border border-line px-3 text-small">New: Marketing Messages API</AnimatedShinyText>
                  </div>
                </Spec>
                <Spec name="Dot pattern" token="DotPattern" rule="Behind a hero or an empty state, faded with a mask. line-strong at most." stage="dots">
                  <p className="text-center text-small text-ink-3">The stage behind this card</p>
                </Spec>
                <Spec name="Animated beam" token="FlowDiagram" rule="Diagrams of real data flow. The beam travels the way data does." stage="none" className="md:col-span-2">
                  <FlowDiagram />
                </Spec>
                <Spec name="Marquee" token="Marquee" rule="Customer and partner logos. Slow, pauses on hover, stops with reduced motion." stage="none">
                  <Marquee pauseOnHover className="[--duration:30s] [--gap:2rem]">
                    {["Claude", "ChatGPT", "Cursor", "Codex", "Grok", "VS Code"].map((x) => (
                      <span key={x} className="text-ui font-medium text-ink-3">
                        {x}
                      </span>
                    ))}
                  </Marquee>
                </Spec>
              </Grid>
            </Section>

            {/* ── Pattern ── */}
            <Section id="page" eyebrow="Patterns" title="A docs page" lead="Everything above, put together: sidebar, breadcrumbs, title with Copy page, lead, cards, code, and On this page.">
              <Card className="overflow-hidden bg-background">
                <div className="grid md:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_180px]">
                  <div className="hidden border-r border-line p-3 md:block">
                    <SideNav
                      current="/m"
                      sections={[
                        { title: "Get started", items: [{ href: "/o", label: "Overview", icon: <Boxes /> }, { href: "/s", label: "Set up with your AI", icon: <Bot /> }] },
                        { title: "API reference", items: [{ href: "/i", label: "Introduction", icon: <Plug /> }, { href: "/m", label: "Messages", icon: <MessageSquareText /> }, { href: "/t", label: "Templates", icon: <FileText /> }] },
                      ]}
                    />
                  </div>
                  <div className="min-w-0 p-6 md:p-8">
                    <Crumbs items={[{ href: "#", label: "API reference" }, { label: "Messages" }]} />
                    <div className="mt-3 flex items-start justify-between gap-4">
                      <h3 className="text-title-2 text-ink">Messages</h3>
                      <div className="flex gap-1">
                        <Button variant="secondary" size="sm">
                          Copy page
                        </Button>
                      </div>
                    </div>
                    <p className="mt-2 text-lead text-ink-2">Send messages from your numbers and read what customers send back.</p>
                    <h4 className="mt-8 text-title-4 text-ink">Send a message</h4>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="mono" className="bg-brand-tint text-brand-ink">POST</Badge>
                      <Badge variant="mono">/v1/message_send</Badge>
                      <Badge>messages.send</Badge>
                    </div>
                    <p className="mt-3 text-body text-ink-2">Free-form messages need an open 24-hour window; otherwise send an approved template.</p>
                    <div className="mt-4">
                      <CodeBlock tabs={[{ label: "cURL", code: CURL }]} />
                    </div>
                  </div>
                  <div className="hidden border-l border-line p-5 xl:block">
                    <Toc current="s" items={[{ id: "s", label: "Send a message" }, { id: "r", label: "Mark as read" }, { id: "l", label: "List messages" }]} />
                  </div>
                </div>
              </Card>
            </Section>

            <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-small text-ink-3">
              <span>waba.cloud design system v1 · tokens in app/globals.css, components in components/ds</span>
              <span>
                Built after Linear&apos;s discipline, OpenAI&apos;s docs, and Emil Kowalski&apos;s motion rules.
              </span>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}

// Small wrappers for the Magic UI demos (the effects themselves are client components).

function BorderBeamDemo() {
  return <BorderBeam size={80} duration={6} colorFrom="var(--ds-brand-ink)" colorTo="transparent" borderWidth={1} />;
}

function PricingMini() {
  return (
    <div className="relative mx-auto w-52 rounded-card border border-line bg-background p-4">
      <ShineBorder borderWidth={1} duration={16} shineColor={["var(--ds-brand-ink)", "transparent", "var(--ds-line-strong)"]} />
      <p className="text-small text-ink-3">Enterprise</p>
      <p className="mt-1 text-title-3 text-ink">Custom</p>
    </div>
  );
}
