import Link from "next/link";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/components/ds/code";
import { Badge, StatusBadge } from "@/components/ds/primitives";
import { Inline, Markdown } from "@/components/docs/markdown";
import { DocsShell, PageHeader } from "@/components/docs/shell";
import { reference, toolAnchor, type Tool } from "@/lib/docs";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ group: string }> }) {
  const { group } = await params;
  const g = (await reference()).groups.find((x) => x.slug === group);
  return { title: g ? `${g.name} · API reference` : "API reference" };
}

/** The request as cURL, JavaScript and Python, built from the server's example. */
function examples(t: Tool) {
  const curl = t.example;
  const url = /curl (\S+)/.exec(curl)?.[1] ?? t.path;
  const i = curl.indexOf("-d '");
  const body = i < 0 ? "{}" : curl.slice(i + 4, curl.lastIndexOf("'")).replace(/'\\''/g, "'");
  const indented = (n: number) => body.split("\n").join("\n" + " ".repeat(n));
  return [
    { label: "cURL", code: curl },
    {
      label: "JavaScript",
      code: `const res = await fetch("${url}", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.WABA_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${indented(2)}),
});
const data = await res.json();`,
    },
    {
      label: "Python",
      code: `import os, requests

res = requests.post(
    "${url}",
    headers={"Authorization": f"Bearer {os.environ['WABA_API_KEY']}"},
    json=${indented(4).replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None")},
)
data = res.json()`,
    },
  ];
}

function ToolSection({ t }: { t: Tool }) {
  const id = toolAnchor(t.name);
  return (
    <section id={id} className="grid scroll-mt-20 gap-8 border-t border-line py-12 first:border-t-0 first:pt-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:gap-12">
      <div className="min-w-0">
        <h2 className="text-title-3 text-ink">
          <a href={`#${id}`}>{t.title}</a>
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Badge variant="mono" className="bg-brand-tint font-semibold text-brand-ink">
            POST
          </Badge>
          <Badge variant="mono">{t.path}</Badge>
          {t.scope && <Badge variant="outline">{t.scope}</Badge>}
          {t.read_only && <Badge>Read-only</Badge>}
          {t.idempotent && <Badge>Safe to retry</Badge>}
          {t.destructive && (
            <StatusBadge status="bad" pill className="h-5.5 text-caption">
              Can&apos;t be undone
            </StatusBadge>
          )}
        </div>
        <div className="mt-2">
          <Markdown md={t.description} />
        </div>
        <h3 className="mt-6 border-b border-line pb-2 text-small font-medium text-ink">Parameters</h3>
        {t.params.length ? (
          <ul>
            {t.params.map((p) => (
              <li key={p.name} className="border-b border-line py-3.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <code className="font-mono text-small font-medium text-ink">{p.name}</code>
                  <span className="font-mono text-caption break-all text-ink-3">{p.type}</span>
                  {p.required && <span className="text-caption font-medium text-warn">Required</span>}
                </div>
                {p.description && (
                  <p className="mt-1 text-small text-ink-2">
                    <Inline text={p.description} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3.5 text-small text-ink-3">No parameters.</p>
        )}
      </div>
      <div className="min-w-0">
        <div className="sticky top-20">
          <CodeBlock title="Request" tabs={examples(t)} maxHeight={520} />
        </div>
      </div>
    </section>
  );
}

export default async function ApiGroup({ params }: { params: Promise<{ group: string }> }) {
  const { group } = await params;
  const data = await reference();
  const g = data.groups.find((x) => x.slug === group);
  if (!g) notFound();
  return (
    <DocsShell
      data={data}
      path={`/docs/api/${g.slug}`}
      mdPath="/docs/api.md"
      crumbs={[{ href: "/docs", label: "Docs" }, { href: "/docs/api", label: "API reference" }, { label: g.name }]}
      toc={g.tools.map((t) => ({ id: toolAnchor(t.name), label: t.name }))}
      wide
    >
      <PageHeader
        eyebrow="API reference"
        title={g.name}
        lead={
          <>
            {g.tools.length} {g.tools.length === 1 ? "tool" : "tools"}. Call each with a POST and an API key, or from your AI agent over MCP. Authentication and errors are in the{" "}
            <Link href="/docs/api" className="font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
              introduction
            </Link>
            .
          </>
        }
      />
      {g.tools.map((t) => (
        <ToolSection key={t.name} t={t} />
      ))}
    </DocsShell>
  );
}
