import { notFound } from 'next/navigation';

import { getLLMText, source } from '@/lib/source';

export const revalidate = false;

type RouteProperties = { params: Promise<{ slug?: string[] }> };

/** One page as Markdown. Public URLs are /<page>.md, rewritten here in next.config.mjs. */
export async function GET(_request: Request, { params }: RouteProperties) {
  const { slug } = await params;
  const page = source.getPage(slug?.slice(0, -1));
  if (!page) notFound();

  return new Response(await getLLMText(page), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({ slug: [...page.slugs, 'content.md'] }));
}
