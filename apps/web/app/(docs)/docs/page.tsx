import { Bot, BookOpen, Braces, Webhook } from "lucide-react";
import Link from "next/link";
import { ActionCard, LinkCard, PathCard, QuickstartCard } from "@/components/ds/cards";
import { CodeBlock } from "@/components/ds/code";
import { Button } from "@/components/ds/primitives";
import { Markdown, headings, splitTitle } from "@/components/docs/markdown";
import { DocsShell, PageHeader, cookbookIcon } from "@/components/docs/shell";
import { apiBase, markdown, reference } from "@/lib/docs";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Docs · waba.cloud" } };

function quickstart(base: string) {
  const body = `{
    "to": "+14155550123",
    "message": { "type": "template", "template_name": "hello_world", "language": "en_US" }
  }`;
  return [
    {
      label: "cURL",
      code: `curl ${base}/v1/message_send \\
  -H "Authorization: Bearer $WABA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${body}'`,
    },
    {
      label: "JavaScript",
      code: `const res = await fetch("${base}/v1/message_send", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.WABA_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    to: "+14155550123",
    message: { type: "template", template_name: "hello_world", language: "en_US" },
  }),
});
console.log(await res.json());`,
    },
    {
      label: "Python",
      code: `import os, requests

res = requests.post(
    "${base}/v1/message_send",
    headers={"Authorization": f"Bearer {os.environ['WABA_API_KEY']}"},
    json={
        "to": "+14155550123",
        "message": {"type": "template", "template_name": "hello_world", "language": "en_US"},
    },
)
print(res.json())`,
    },
  ];
}

/** Docs home: the quickstart, the popular places, the two ways in, the cookbooks, then the HTTP walkthrough. */
export default async function DocsHome() {
  const [md, data] = await Promise.all([markdown("/docs"), reference()]);
  const { lead, body } = splitTitle(md);
  const base = apiBase(data);
  const rest = body.slice(Math.max(0, body.indexOf("## Quickstart over HTTP")));
  const toc = [
    { id: "popular", label: "Popular" },
    { id: "two-ways-in", label: "Two ways in" },
    { id: "cookbook", label: "Cookbook" },
    ...headings(rest).filter((h) => h.depth === 1),
  ];
  return (
    <DocsShell data={data} path="/docs" mdPath="/docs.md" crumbs={[{ label: "Docs" }]} toc={toc} wide>
      <PageHeader title="waba.cloud Docs" lead={lead} />

      <QuickstartCard
        title="Developer quickstart"
        actions={
          <>
            <Button shape="pill" asChild>
              <a href="#quickstart-over-http">Get started</a>
            </Button>
            <Button variant="secondary" shape="pill" asChild>
              <Link href="/app/api">Create API key</Link>
            </Button>
          </>
        }
        code={<CodeBlock tabs={quickstart(base)} />}
      >
        Send your first WhatsApp message in minutes. One API key, one request, the same tools your AI agent uses.
      </QuickstartCard>

      <div className="mt-4">
        <ActionCard
          title="Use waba.cloud from Claude, ChatGPT or Cursor"
          action={
            <Button variant="secondary" shape="pill" asChild>
              <Link href="/setup">Set up with your AI</Link>
            </Button>
          }
        >
          Paste one prompt into your AI. It adds the MCP connector, signs you in, and walks you through connecting a number.
        </ActionCard>
      </div>

      <h2 id="popular" className="mt-14 mb-5 scroll-mt-20 text-title-3 text-ink">
        Popular
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <LinkCard href="/setup" icon={<Bot />} title="Set up with your AI" glow>
          One prompt for Claude, ChatGPT or Grok
        </LinkCard>
        <LinkCard href="/docs/api" icon={<Braces />} title="API reference" glow>
          Every tool, its parameters and a request
        </LinkCard>
        <LinkCard href="/cookbook" icon={<BookOpen />} title="Cookbook" glow>
          Broadcasts, templates, replies, number health
        </LinkCard>
        <LinkCard href="/docs/api/events-and-webhooks" icon={<Webhook />} title="Webhooks" glow>
          Signed events for messages and statuses
        </LinkCard>
      </div>

      <h2 id="two-ways-in" className="mt-14 mb-5 scroll-mt-20 text-title-3 text-ink">
        Two ways in
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        <PathCard title="MCP, for AI agents" href="/setup" cta="Connect your AI">
          Claude, ChatGPT, Grok, Claude Code, Codex and Cursor connect to {base}/mcp and sign in with OAuth in the browser.
        </PathCard>
        <PathCard title="HTTP, for your code" href="/docs/api" cta="Read the API reference">
          POST {base}/v1/&lt;tool&gt; with an API key. Same arguments, results and limits as MCP, plus signed webhooks.
        </PathCard>
      </div>
      <p className="mt-3 text-small text-ink-3">
        Listed in the{" "}
        <a className="underline underline-offset-2" href="https://registry.modelcontextprotocol.io/v0/servers?search=cloud.waba">
          official MCP Registry
        </a>{" "}
        as <code>cloud.waba/whatsapp</code> and on{" "}
        <a className="underline underline-offset-2" href="https://glama.ai/mcp/connectors/cloud.waba/whatsapp">
          Glama
        </a>
        .
      </p>

      <h2 id="cookbook" className="mt-14 mb-5 scroll-mt-20 text-title-3 text-ink">
        Cookbook
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {data.cookbooks.map((c) => (
          <LinkCard key={c.name} href={`/cookbook/${c.name}`} icon={cookbookIcon(c.name)} title={c.label}>
            {c.summary.split(". ")[0]}.
          </LinkCard>
        ))}
      </div>

      <div className="mt-14 max-w-[720px]">
        <Markdown md={rest} />
      </div>
    </DocsShell>
  );
}
