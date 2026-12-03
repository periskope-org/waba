import { llms } from 'fumadocs-core/source';

import { MCP_URL, SITE_URL, source } from '@/lib/source';

export const revalidate = false;

export function GET() {
  const intro = `> The free, open-source WhatsApp Cloud API for developers and their AI agents. MCP server: ${MCP_URL}. HTTP API: POST https://mcp.waba.cloud/v1/<tool>.

Every page is also available as Markdown: append .md to its URL (for example ${SITE_URL}/quickstart.md). The whole site in one file: ${SITE_URL}/llms-full.txt

`;
  const [title, ...rest] = llms(source).index().split('\n');
  return new Response(`${title}\n\n${intro}${rest.join('\n').trimStart()}`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
