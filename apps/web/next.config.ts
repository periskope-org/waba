import type { NextConfig } from "next";
import path from "node:path";

/** The Express server (apps/server) owns auth, the console API and the agent-readable markdown. */
const API = process.env.API_ORIGIN ?? "http://localhost:8080";
const DOCS = process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.waba.cloud";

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
    return { beforeFiles: [], afterFiles: toApi.map((source) => ({ source, destination: `${API}${source}` })), fallback: [] };
  },
  async redirects() {
    return [
      { source: "/docs", destination: DOCS, permanent: false },
      { source: "/docs/api", destination: `${DOCS}/api`, permanent: false },
      { source: "/docs/:path*", destination: `${DOCS}/:path*`, permanent: false },
      { source: "/setup", destination: `${DOCS}/setup-with-your-ai`, permanent: false },
    ];
  },
};

export default nextConfig;
