import { Markdown, headings, splitTitle } from "./markdown";
import { DocsShell, PageHeader } from "./shell";
import { markdown, reference } from "@/lib/docs";

/** A docs page that is one markdown document from the server: the setup guide, a cookbook. */
export async function MarkdownPage({ path, crumbs, eyebrow }: { path: string; crumbs: { href?: string; label: string }[]; eyebrow?: string }) {
  const [md, data] = await Promise.all([markdown(path), reference()]);
  const { title, lead, body } = splitTitle(md);
  return (
    <DocsShell data={data} path={path} mdPath={`${path}.md`} crumbs={[...crumbs, { label: title }]} toc={headings(body)}>
      <PageHeader eyebrow={eyebrow} title={title} lead={lead} mdPath={`${path}.md`} />
      <Markdown md={body} />
    </DocsShell>
  );
}
