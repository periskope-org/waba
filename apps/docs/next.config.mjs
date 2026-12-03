import { createMDX } from 'fumadocs-mdx/next';
import { fileURLToPath } from 'node:url';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Served at waba.cloud/docs: the load balancer sends /docs and /docs/* here.
  basePath: '/docs',
  output: 'standalone',
  // The monorepo root, so the standalone build traces hoisted workspace dependencies.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  async rewrites() {
    return [
      // Every page as Markdown: /index.md, /quickstart.md, /api/messages.md.
      { source: '/index.md', destination: '/llms.mdx/content.md' },
      { source: '/:path*.md', destination: '/llms.mdx/:path*/content.md' },
    ];
  },
};

export default withMDX(config);
