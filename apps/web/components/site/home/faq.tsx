import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { DOCS_URL, REPO_URL, SALES_URL } from "@/lib/config";
import { Section } from "./section";

const FAQ: [string, React.ReactNode][] = [
  [
    "Is waba.cloud really free?",
    "Yes. waba.cloud doesn't charge for anything. You pay Meta directly, per message: Meta bills template messages to your WhatsApp Business Account at its own rates. Replies within 24 hours of a customer's message are free.",
  ],
  ["Do I need a Meta developer account?", "No. Your AI opens a Meta sign-up link for you. You log in with Facebook, pick or create a business and verify your number. waba.cloud handles the app, tokens and webhooks."],
  ["Can I keep using the WhatsApp Business app on my number?", "Yes. With Coexistence, your existing WhatsApp Business app number also works through the API. Chats stay on your phone and the API sees new messages too."],
  [
    "Which AI apps work with it?",
    <>
      Any app that supports MCP connectors: Claude, ChatGPT, Grok, Claude Code, Codex, Cursor and VS Code. Without MCP, your code calls the same tools over HTTP (see the{" "}
      <a className="underline underline-offset-4" href={`${DOCS_URL}/api`}>
        API reference
      </a>
      ).
    </>,
  ],
  ["Where is the dashboard?", "Log in from the top of this page with Google or an email code. Or ask your agent to open the console: it can sign you in with a link."],
  ["Will my number get banned?", "Built-in guardrails help prevent it: opt-in records, template checks, rate limits and quality monitoring that slows sending when quality drops. You still need to follow WhatsApp's Business Messaging Policy."],
  [
    "Can I host it myself?",
    <>
      Yes. waba.cloud is open source under the AGPL-3.0. The{" "}
      <a className="underline underline-offset-4" href={REPO_URL}>
        GitHub repo
      </a>{" "}
      has everything you need.
    </>,
  ],
  [
    "What does Enterprise include?",
    <>
      Uptime and support SLAs, our SOC 2 and ISO 27001 reports, help with security questionnaires and a dedicated WhatsApp group with our team.{" "}
      <a className="underline underline-offset-4" href={SALES_URL}>
        Contact sales
      </a>
      .
    </>,
  ],
];

export function Faq() {
  return (
    <Section id="faq" title="Questions">
      <Accordion type="single" collapsible className="max-w-3xl">
        {FAQ.map(([q, a]) => (
          <AccordionItem key={q} value={q}>
            <AccordionTrigger className="text-base">{q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </Section>
  );
}
