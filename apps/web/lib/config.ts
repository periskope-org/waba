/** Where things live. Server-only values have no NEXT_PUBLIC_ prefix. */
export const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:8080";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
export const MCP_URL = process.env.NEXT_PUBLIC_MCP_URL ?? "https://mcp.waba.cloud/mcp";
export const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.waba.cloud";
export const REPO_URL = "https://github.com/periskope-org/waba";
export const SALES_URL = "mailto:support@waba.cloud?subject=waba.cloud%20Enterprise";
export const SUPPORT_EMAIL = "support@waba.cloud";
export const COMPANY = "Hashlabs Holdings Inc.";

export const setupPrompt = () => `Read ${SITE_URL}/setup.md and help me set up WhatsApp with waba.cloud.`;
