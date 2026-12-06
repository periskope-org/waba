import type { NextConfig } from "next";
import path from "node:path";

/** The Express server (apps/server) owns auth, the console API and the agent-readable markdown. */
const API = process.env.API_ORIGIN ?? "http://localhost:8080";

/** Served by the API server. In production the load balancer sends most of these there directly. */
const toApi = [
  "/api/:path*",
  "/login/google",
  "/login/google/callback",
  "/login/state.json",
  "/login/email.json",
  "/login/code.json",
  "/login/link",
  "/logout",
  "/status.json",
  "/status.md",
  "/llms.txt",
  "/robots.txt",
];

/**
 * Markdown versions of pages (/index.md, /docs/api.md, /cookbook/campaigns.md, /changelog.md, /blog/<slug>.md) and
 * the blog and changelog Atom feeds: before the pages, so /cookbook/[name] and /blog/[slug] don't take them.
 */
const markdown = ["/:page.md", "/docs/:page.md", "/cookbook/:page.md", "/blog/:page.md", "/blog/feed.xml", "/changelog/feed.xml"];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  poweredByHeader: false,
  async rewrites() {
    return {
      beforeFiles: markdown.map((source) => ({ source, destination: `${API}${source}` })),
      afterFiles: toApi.map((source) => ({ source, destination: `${API}${source}` })),
      fallback: [],
    };
  },
};

export default nextConfig;
