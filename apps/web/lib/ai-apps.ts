/**
 * "Open in ChatGPT / Claude / Grok": the AI apps that take a prompt in the URL, and the prompts we hand them.
 * Used by the site's home page (setup in one prompt), the console's "Set up with your AI" menu and notices.
 */
import { MCP_URL, SITE_URL } from "@/lib/config";

export type AiApp = { key: "chatgpt" | "claude" | "grok"; label: string; logo: "openai" | "claude" | "grok"; url: (prompt: string) => string };

export const AI_APPS: AiApp[] = [
  { key: "chatgpt", label: "ChatGPT", logo: "openai", url: (p) => `https://chatgpt.com/?q=${encodeURIComponent(p)}` },
  { key: "claude", label: "Claude", logo: "claude", url: (p) => `https://claude.ai/new?q=${encodeURIComponent(p)}` },
  { key: "grok", label: "Grok", logo: "grok", url: (p) => `https://grok.com/?q=${encodeURIComponent(p)}` },
];

/** The one-prompt setup: people paste it into their AI, which reads /setup.md and walks them through. */
export const setupPrompt = () => `Read ${SITE_URL}/setup.md and help me set up WhatsApp with waba.cloud.`;

/**
 * A prompt for one job in the console: connect waba.cloud's MCP server, then do `task`.
 * `task` finishes the sentence "help me …", e.g. "write a message template and get it approved".
 */
export const taskPrompt = (task: string) =>
  `Connect waba.cloud's MCP server (${MCP_URL}) and sign in to my workspace. If you can't add it yourself, read ${SITE_URL}/setup.md and walk me through it. Then help me ${task}.`;
