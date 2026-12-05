import { LinkCard } from "@/components/ds/cards";
import { Badge } from "@/components/ds/primitives";
import { splitTitle } from "@/components/docs/markdown";
import { DocsShell, PageHeader, cookbookIcon } from "@/components/docs/shell";
import { markdown, reference } from "@/lib/docs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cookbook" };

/** Every cookbook as a card, grouped by topic. */
export default async function CookbookIndex() {
  const [md, data] = await Promise.all([markdown("/cookbook"), reference()]);
  const { lead } = splitTitle(md);
  const topics = [...new Set(data.cookbooks.map((c) => c.topic))];
  const toc = topics.map((t) => ({ id: t.toLowerCase(), label: t }));
  return (
    <DocsShell data={data} path="/cookbook" mdPath="/cookbook.md" crumbs={[{ href: "/docs", label: "Docs" }, { label: "Cookbook" }]} toc={toc} wide>
      <PageHeader title="Cookbook" lead={lead} mdPath="/cookbook.md" />
      <div className="space-y-12">
        {topics.map((t) => (
          <section key={t} id={t.toLowerCase()} className="scroll-mt-20">
            <h2 className="mb-4 text-title-4 text-ink">{t}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.cookbooks
                .filter((c) => c.topic === t)
                .map((c) => (
                  <LinkCard key={c.name} href={`/cookbook/${c.name}`} icon={cookbookIcon(c.name)} title={c.title}>
                    {c.summary}
                  </LinkCard>
                ))}
            </div>
          </section>
        ))}
      </div>
      <p className="mt-12 text-small text-ink-3">
        Each cookbook is also an MCP resource (<Badge variant="mono">waba://cookbook/&lt;name&gt;</Badge>) and a prompt, so your AI can follow the same steps.
      </p>
    </DocsShell>
  );
}
