import { loader } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { defineDocs } from 'fumadocs-mdx/macro';

import { normalizeLLMMarkdown } from './llm-markdown';

export const SITE_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? 'https://docs.waba.cloud';
export const MCP_URL = 'https://mcp.waba.cloud/mcp';
export const CONSOLE_URL = 'https://waba.cloud/login';
export const REPO_URL = 'https://github.com/periskope-org/waba';

const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema,
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
  meta: {
    schema: metaSchema,
  },
});

export const source = loader({
  baseUrl: '/',
  source: docs.toFumadocsSource(),
});

export type DocsPage = (typeof source)['$inferPage'];

/** The page as Markdown, at /<page>.md (rewritten to /llms.mdx/<page>/content.md). */
export function getPageMarkdownUrl(page: DocsPage) {
  return page.slugs.length ? `/${page.slugs.join('/')}.md` : '/index.md';
}

export async function getLLMText(page: DocsPage) {
  const processed = normalizeLLMMarkdown(await page.data.getText('processed'));
  const url = new URL(page.url, SITE_URL);
  const description = page.data.description ? `${page.data.description}\n\n` : '';
  return `# ${page.data.title}\n\nCanonical URL: ${url}\n\n${description}${processed}`;
}
