import { LinkCard } from "@/components/ds/cards";
import { HashRedirect } from "@/components/docs/client";
import { Markdown, headings, splitTitle } from "@/components/docs/markdown";
import { DocsShell, PageHeader, groupIcon } from "@/components/docs/shell";
import { markdown, reference, toolAnchor } from "@/lib/docs";

export const dynamic = "force-dynamic";
export const metadata = { title: "API reference" };

/** Authentication, requests and errors, events; then a card per group of tools. */
export default async function ApiIntro() {
  const [md, data] = await Promise.all([markdown("/docs/api"), reference()]);
  const { title, lead, body } = splitTitle(md.split(/^## Tools$/m)[0]!);
  const where = Object.fromEntries(data.groups.flatMap((g) => g.tools.map((t) => [toolAnchor(t.name), `/docs/api/${g.slug}`])));
  return (
    <DocsShell data={data} path="/docs/api" mdPath="/docs/api.md" crumbs={[{ href: "/docs", label: "Docs" }, { label: "API reference" }]} toc={[...headings(body), { id: "tools", label: "Tools", depth: 1 }]}>
      <HashRedirect map={where} />
      <PageHeader title={title} lead={lead} mdPath="/docs/api.md" />
      <Markdown md={body} />
      <h2 id="tools" className="mt-12 mb-2 scroll-mt-20 text-title-3 text-ink">
        Tools
      </h2>
      <p className="mb-5 text-body text-ink-2">Every tool is a POST to its own path. They&apos;re grouped by what they work on.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.groups.map((g) => (
          <LinkCard key={g.slug} href={`/docs/api/${g.slug}`} icon={groupIcon(g.slug)} title={g.name}>
            {g.tools.length} {g.tools.length === 1 ? "tool" : "tools"}: {g.tools.slice(0, 3).map((t) => t.name).join(", ")}
            {g.tools.length > 3 ? ", …" : ""}
          </LinkCard>
        ))}
      </div>
    </DocsShell>
  );
}
