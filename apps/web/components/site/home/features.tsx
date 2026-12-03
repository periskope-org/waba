import { Activity, Bot, Code, FileText, ShieldCheck, Smartphone } from "lucide-react";
import { BentoCard, BentoGrid } from "@/components/ui/bento-grid";
import { DOCS_URL, REPO_URL } from "@/lib/config";
import { Section } from "./section";
import { AgentsVisual, EventsVisual, TemplatesVisual, UptimeVisual } from "./visuals";

const CARDS = [
  {
    Icon: Bot,
    name: "Works with your AI",
    description: "One MCP server with OAuth sign-in. Claude, ChatGPT, Grok, Claude Code and Codex connect in one step. Your code calls the same tools over HTTP.",
    href: `${DOCS_URL}/quickstart`,
    cta: "Connect your agent",
    className: "col-span-3 lg:col-span-2",
    background: <AgentsVisual />,
  },
  {
    Icon: FileText,
    name: "Templates",
    description: "Your agent drafts, checks and submits templates. Meta's decision comes back as an event.",
    href: `${DOCS_URL}/guides/templates`,
    cta: "Learn more",
    className: "col-span-3 lg:col-span-1",
    background: <TemplatesVisual />,
  },
  {
    Icon: Activity,
    name: "Every event, delivered",
    description: "Messages, receipts and template updates are signed and pushed to your webhook, with retries and replay.",
    href: `${DOCS_URL}/guides/receive-events`,
    cta: "Learn more",
    className: "col-span-3 lg:col-span-1",
    background: <EventsVisual />,
  },
  {
    Icon: ShieldCheck,
    name: "Industry-grade uptime",
    description: "Runs on Google Cloud and is checked every minute from outside. Uptime and incidents are public.",
    href: "/status",
    cta: "Live status",
    className: "col-span-3 lg:col-span-2",
    background: <UptimeVisual />,
  },
];

const SMALL = [
  { Icon: Smartphone, title: "Keep your number", text: "Coexistence adds the API to the number you already use in the WhatsApp Business app." },
  { Icon: ShieldCheck, title: "Guardrails built in", text: "Opt-ins, the 24-hour window and spam signals are checked before every send." },
  { Icon: Code, title: "Open source", text: "Use the hosted service for free, or run the same code on your own cloud.", href: REPO_URL },
];

export function Features() {
  return (
    <Section id="features" title="Built for agents" sub="Your agent signs up, connects a number and runs it. You see everything it does in the console.">
      <BentoGrid>
        {CARDS.map((c) => (
          <BentoCard key={c.name} {...c} />
        ))}
      </BentoGrid>
      <div className="mt-12 grid gap-8 sm:grid-cols-3">
        {SMALL.map((s) => (
          <div key={s.title} className="space-y-2">
            <s.Icon className="size-5 text-muted-foreground" strokeWidth={1.75} />
            <h3 className="font-medium">{s.title}</h3>
            <p className="text-sm text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
