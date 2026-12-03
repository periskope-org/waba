import type { NextConfig } from "next";
import path from "node:path";

/** The Express server (apps/server) owns auth, the console API and the agent-readable markdown. */
const API = process.env.API_ORIGIN ?? "http://localhost:8080";
/** The docs app (apps/docs, basePath /docs). In production the load balancer routes /docs there directly. */
const DOCS_ORIGIN = process.env.DOCS_ORIGIN ?? "http://localhost:3001";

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
  "/globe.json",
  "/llms.txt",
  "/:page.md",
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  poweredByHeader: false,
  async rewrites() {
    const docs = ["/docs", "/docs/:path*"].map((source) => ({ source, destination: `${DOCS_ORIGIN}${source}` }));
    return { beforeFiles: docs, afterFiles: toApi.map((source) => ({ source, destination: `${API}${source}` })), fallback: [] };
  },
  async redirects() {
    return [{ source: "/setup", destination: "/docs/setup-with-your-ai", permanent: false }];
  },
};

export default nextConfig;
