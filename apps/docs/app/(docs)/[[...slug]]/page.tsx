import { DocsBody, DocsDescription, DocsPage, DocsTitle, MarkdownCopyButton } from 'fumadocs-ui/layouts/docs/page';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { DocsSiteFooter } from '@/components/brand';
import { getMDXComponents } from '@/components/mdx';
import { getPageMarkdownUrl, source } from '@/lib/source';

type PageProperties = { params: Promise<{ slug?: string[] }> };

export default async function DocumentationPage({ params }: PageProperties) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();

  const Content = page.data.body;

  return (
    <DocsPage toc={page.data.toc} breadcrumb={{ enabled: false }} footer={{ children: <DocsSiteFooter /> }} tableOfContent={{ style: 'clerk' }}>
      <header>
        <DocsTitle className="docs-page-title">{page.data.title}</DocsTitle>
        <DocsDescription className="docs-page-subtitle mb-0">{page.data.description}</DocsDescription>
        <div className="docs-page-actions">
          <MarkdownCopyButton markdownUrl={getPageMarkdownUrl(page)} />
        </div>
      </header>
      <DocsBody className="docs-body">
        <Content components={getMDXComponents({ a: createRelativeLink(source, page) })} />
      </DocsBody>
    </DocsPage>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: PageProperties): Promise<Metadata> {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();
  const isHome = page.url === '/';

  return {
    title: isHome ? { absolute: 'waba.cloud Docs' } : page.data.title,
    description: page.data.description,
    alternates: {
      canonical: page.url,
      types: { 'text/markdown': getPageMarkdownUrl(page) },
    },
    openGraph: {
      title: isHome ? 'waba.cloud Docs' : `${page.data.title} · waba.cloud Docs`,
      description: page.data.description,
      url: page.url,
      siteName: 'waba.cloud Docs',
      type: 'article',
    },
  };
}
