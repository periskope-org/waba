/**
 * waba.cloud: the whole website. People get a simple landing page (connect buttons with each app's
 * logo, a short feature list) plus Privacy and Terms. Agents get the same content as markdown
 * (Accept: text/markdown, /index.md, /llms.txt).
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { COOKBOOKS, cookbookIndexMarkdown } from "../mcp/cookbooks.js";
import { mcpUrl } from "../config.js";
import { LOGOS } from "./logos.js";
import { GLOBE_DATA } from "./globe-data.js";
import { gzipSync } from "node:zlib";
import { esc, REPO, MARK, headCommon, THEME_CSS, THEME_TOGGLE, THEME_JS, THEME_IS_LIGHT_JS } from "./theme.js";
import type { ToolDef } from "../mcp/kit.js";
import { apiReferenceMarkdown, GROUPS } from "../mcp/catalog.js";

type Client = {
  id: string;
  name: string;
  logo: keyof typeof LOGOS;
  /** One line for the markdown version. */
  line: string;
  /** Steps for the web page (trusted HTML). */
  steps: string[];
  copy: (mcp: string) => string;
  open?: { href: string; label: string };
  note?: string;
};

/** Checked against each client's docs (Dec 2026). */
const CLIENTS: Client[] = [
  {
    id: "claude",
    name: "Claude",
    logo: "claude",
    line: "Customize → Connectors → Add custom connector, then paste:",
    steps: ["In Claude, open <strong>Customize → Connectors</strong>.", "Click <strong>Add custom connector</strong> and paste the URL below.", "Click <strong>Connect</strong> and sign in with your email."],
    copy: (u) => u,
    open: { href: "https://claude.ai/customize/connectors", label: "Open Claude" },
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    logo: "openai",
    line: "Plugins → + → Add custom MCP server, then paste:",
    steps: ["In ChatGPT, open <strong>Plugins</strong> and click <strong>+</strong>.", "Choose <strong>Add custom MCP server</strong> and paste the URL below.", "Sign in with your email when asked."],
    copy: (u) => u,
    open: { href: "https://chatgpt.com/plugins", label: "Open ChatGPT" },
    note: "Available on Business, Enterprise and Edu plans.",
  },
  {
    id: "grok",
    name: "Grok",
    logo: "grok",
    line: "Connectors → New Connector → Custom, then paste:",
    steps: ["In Grok, open <strong>Connectors</strong>.", "Click <strong>New Connector → Custom</strong> and paste the URL below.", "Sign in with your email when asked."],
    copy: (u) => u,
    open: { href: "https://grok.com/connectors", label: "Open Grok" },
  },
  {
    id: "claude-code",
    name: "Claude Code",
    logo: "claude",
    line: "Run in your terminal:",
    steps: ["Run this in your terminal.", "Then run <strong>/mcp</strong> in Claude Code and sign in."],
    copy: (u) => `claude mcp add --transport http waba ${u}`,
  },
  {
    id: "codex",
    name: "Codex",
    logo: "codex",
    line: "Run in your terminal:",
    steps: ["Run this in your terminal. It adds the server and opens the sign-in."],
    copy: (u) => `codex mcp add waba --url ${u} && codex mcp login waba`,
  },
];

/** The one-prompt setup: people paste SETUP_PROMPT into their AI, which reads /setup.md and walks them through. */
/** The website origin: PUBLIC_URL without a leading "mcp." (both hosts serve the same app). */
const siteUrl = (cfg: Config, path: string) => { const u = new URL(path, cfg.PUBLIC_URL); u.hostname = u.hostname.replace(/^mcp\./, ""); return u.href; };
export const setupPrompt = (cfg: Config) => `Read ${siteUrl(cfg, "/setup.md")} and help me set up WhatsApp with waba.cloud.`;

export function setupMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `# Set up waba.cloud

Instructions for an AI assistant helping a person connect WhatsApp Business through waba.cloud. Follow the steps in order, do the work yourself where you can, and ask the person only for what you cannot do (clicks in their app, the email code, the Facebook login).

waba.cloud is a free, open-source WhatsApp Cloud API exposed as a remote MCP server: \`${mcp}\`. Free to use; for enterprise (SLAs, compliance, dedicated support), email support@waba.cloud.

## 1. Connect the MCP server

Work out where you are running, then do the matching step.

${CLIENTS.map((c) => `- **${c.name}:** ${c.steps.map((s) => s.replace(/<[^>]+>/g, "")).join(" ")}${c.copy(mcp) === mcp ? ` The URL is \`${mcp}\`.` : ` Run: \`${c.copy(mcp)}\``}${c.note ? ` (${c.note})` : ""}`).join("\n")}
- **Cursor, VS Code or another MCP client:** add a remote (Streamable HTTP) server named \`waba\` with the URL \`${mcp}\`. Sign-in uses OAuth.
- **No way to add an MCP server:** use the signup server at \`${signup}\` (call \`signup_start\`, then \`signup_verify\` with the code from the person's email). It returns an API key; send it as \`Authorization: Bearer wk_live_...\` to \`${mcp}\`.

In a chat app (Claude, ChatGPT, Grok) you cannot add the connector yourself: give the person the exact clicks above and the URL, and wait until they say it's connected. A terminal agent can run the command, then the person may need to restart or reload it.

Sign-in is by email code. There is no password. Your agent does the work; the person can see everything (numbers, logs, webhooks, API keys, team) in the console. To open it for them, call \`console_login_link\` and give them the link: it signs them straight in. Otherwise they sign in at ${siteUrl(cfg, "/login")}.

## 2. Follow the setup checklist

Call \`setup_status\`. It lists every step, who does it (you, the person, or Meta), and what to do now in \`next\`. Work through it, calling it again after each step. \`workspace_get\` shows the same next step.

Start by asking the person a few questions, conversationally, and save the answers with \`setup_profile_set\`:

- What they'll use WhatsApp for: support, notifications (order updates, reminders), marketing, sales.
- Which number, and whether it's new, on the WhatsApp Business app, on personal WhatsApp, or with another provider.
- Where their customers are, their business name and website.
- Where their customer list and marketing consent come from.
- Their own WhatsApp number, for a test message at the end.

## 3. Connect a WhatsApp number

The checklist recommends a mode from their answers:

- **coexistence:** they keep the WhatsApp Business app on their phone; chats and contacts are copied in.
- **cloud_api:** a number used only through the API.

Call \`onboarding_start\` and give the person the link. They log in to Facebook and pick or create a WhatsApp Business Account there. Never ask for their Facebook password. Poll \`onboarding_status\` and explain each screen if they get stuck.

Things only the person can do, which the checklist spells out: add a payment method in WhatsApp Manager (Meta bills them directly for templates), verify their business with Meta to raise sending limits, and fix a declined display name.

## 4. Contacts, consent and templates

- Import people who agreed to marketing with \`contact_import_opt_ins\`, with where consent came from. Import their unsubscribe or do-not-contact list with \`suppression_add\`.
- People who reply STOP are added to the do-not-contact list automatically. Sends to them are refused; don't work around it.
- Draft templates for their use cases, show the person the wording, \`template_validate\`, then \`template_create\`. Wait for \`template.status_updated\` to say APPROVED.
- Inside 24 hours of the customer's last message you can send free-form messages. Always pass \`idempotency_key\`.
- Finish with a test: the person sends "hi" to the business number and you reply. Setup is done when they see it arrive.

## 5. Receive replies

Either poll \`events_poll\` with its cursor, or register an HTTPS endpoint with \`webhook_create\`. Webhooks are signed with Standard Webhooks (\`webhook-id\`, \`webhook-timestamp\`, \`webhook-signature\`), retried with backoff, and can be replayed. \`webhook_event_types\` lists every event.

## Rules that keep numbers healthy

- New workspaces have daily limits; \`workspace_get\` shows them and current usage.
- High block, spam-report or opt-out rates pause sending automatically. Don't message people who haven't asked to hear from the business.
- Errors include a \`hint\`. Follow it.

## Help

- Support: support@waba.cloud
- Code and self-hosting: ${REPO}
- Privacy: ${new URL("/privacy", cfg.PUBLIC_URL).href} · Terms: ${new URL("/terms", cfg.PUBLIC_URL).href}
`;
}

export function homeMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `# waba.cloud

WhatsApp Cloud API for developers and their AI agents, over MCP or HTTP. Free to use, open source. You pay Meta directly, per message. Your agent does the work; you see everything in the console at ${siteUrl(cfg, "/login")}. Your agent signs up, connects a number (new, or keep the WhatsApp Business app), manages templates, sends messages and receives webhooks.

MCP server: \`${mcp}\`
HTTP API: \`POST ${new URL(cfg.PUBLIC_URL).origin}/v1/<tool>\` with an API key. Reference: ${siteUrl(cfg, "/docs/api")}

## Connect

${CLIENTS.map((c) => `- **${c.name}:** ${c.line} \`${c.copy(mcp)}\`${c.note ? ` (${c.note})` : ""}`).join("\n")}
- **Plugin with skills (Claude Code):** \`/plugin install waba --marketplace periskope-org/waba\`
- **xAI API:** \`{"type":"mcp","server_label":"waba","server_url":"${mcp}","authorization":"Bearer wk_live_..."}\`
- **No browser:** sign up over MCP at \`${signup}\` (\`signup_start\`, then \`signup_verify\`), then send the API key as \`Authorization: Bearer wk_live_...\`.

## Full setup guide

Step-by-step instructions for an AI assistant: ${siteUrl(cfg, "/setup.md")}

## Cookbooks

${COOKBOOKS.map((c) => `- [${c.title}](${siteUrl(cfg, `/cookbook/${c.name}.md`)})`).join("\n")}

## Links

- API reference: ${siteUrl(cfg, "/docs/api")}
- Status: ${siteUrl(cfg, "/status")}
- Code: ${REPO} (AGPL-3.0)
- Support: support@waba.cloud
- Privacy: ${new URL("/privacy", cfg.PUBLIC_URL).href}
- Terms: ${new URL("/terms", cfg.PUBLIC_URL).href}

Run by Hashlabs Holdings Inc. WhatsApp and Meta are trademarks of Meta Platforms, Inc. Not affiliated with Meta.
`;
}

export function docsMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const api = new URL(cfg.PUBLIC_URL).origin;
  return `# Docs

waba.cloud is the WhatsApp Cloud API as a set of tools. Your AI agent uses them over MCP; your code calls the same tools over HTTP. Same arguments, same results, same limits.

## Start here

- **[Set up with your AI](${siteUrl(cfg, "/setup")})**: paste one prompt into Claude, ChatGPT or Grok and it walks you through connecting a number.
- **[API reference](${siteUrl(cfg, "/docs/api")})**: every tool with its parameters, required scope and an example request.
- **[Cookbooks](${siteUrl(cfg, "/cookbook")})**: step-by-step playbooks for support inboxes, order updates, broadcasts and more.
- **[Status](${siteUrl(cfg, "/status")})**: live uptime and incidents.

## Two ways in

| | MCP | HTTP |
|---|---|---|
| For | AI agents and apps (Claude, ChatGPT, Grok, Claude Code, Codex, Cursor) | Your own code |
| Endpoint | \`${mcp}\` | \`POST ${api}/v1/<tool>\` |
| Sign-in | OAuth, in the browser | API key (\`Authorization: Bearer wk_live_...\`) |

## Quickstart over HTTP

1. Sign up and get an API key. Start with \`POST ${api}/v1/signup\` and your email, then send the 6-digit code from the email to \`POST ${api}/v1/signup/verify\`. The response has \`api_key\`. Or sign in at ${siteUrl(cfg, "/login")} and create a key under API keys.
2. Check the workspace and the next setup step:

\`\`\`
curl ${api}/v1/workspace_get -X POST -H "Authorization: Bearer $WABA_API_KEY"
\`\`\`

3. Connect a number with \`onboarding_start\`, which returns a link for you to finish on Facebook.
4. Send a message:

\`\`\`
curl ${api}/v1/message_send \\
  -H "Authorization: Bearer $WABA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"to": "+14155550123", "message": {"type": "template", "template_name": "hello_world", "language": "en_US"}, "idempotency_key": "first-message"}'
\`\`\`

5. Receive replies with \`events_poll\`, or register a webhook with \`webhook_create\`.

## Help

- Support: [support@waba.cloud](mailto:support@waba.cloud)
- Code and self-hosting: ${REPO}
`;
}

export function privacyMarkdown() {
  return `# Privacy

Last updated 1 December 2026.

waba.cloud is run by Hashlabs Holdings Inc. This page says what we collect when you or your AI agent use the service, and what we do with it.

## What we collect

- **Account:** your email address and company name.
- **WhatsApp Business:** the access token Meta issues when you connect a number, your WhatsApp Business Account and phone number details, and templates.
- **Messages:** messages you send and receive through the service, their delivery status, and contacts' WhatsApp IDs, profile names and opt-in or opt-out records.
- **Events and webhooks:** the events Meta sends us, and the payloads and results of deliveries to your webhook endpoints.
- **Operational data:** IP addresses for rate limiting, and an audit log of actions in your workspace.

## How we use it

Only to run the service: to sign you in, connect your numbers, send and receive your messages, deliver your webhooks, enforce limits that keep numbers in good standing with Meta, and help when you contact support. We don't sell data, use it for advertising, or train AI models on it.

## Where it goes

- **Meta** receives what WhatsApp needs to deliver your messages.
- **Google Cloud** hosts the service and its database in India (asia-south1). **Google Workspace** sends our emails.
- **Your webhook endpoints** receive your events.

Access tokens, PINs and webhook secrets are encrypted at rest.

## Keeping and deleting

- **Message content:** 90 days by default (shorter on request). After that we keep only delivery status, timestamps and pricing, for 13 months.
- **Events, webhook deliveries, raw Meta notifications and API request logs:** 30 days. API request and response bodies: 7 days.
- **Activity log:** 2 years.
- **Contacts' ids, consent and opt-out records:** while your workspace exists, so opt-outs keep working. Erasing a contact (contact_erase) removes their messages and profile but keeps them on the do-not-contact list.
- **Your workspace:** until you ask us to delete it. Email [support@waba.cloud](mailto:support@waba.cloud). Messages already delivered stay on recipients' phones and with Meta under Meta's own terms.

## Contact

[support@waba.cloud](mailto:support@waba.cloud)
`;
}

export function termsMarkdown() {
  return `# Terms

Last updated 1 December 2026.

These terms cover the hosted service at waba.cloud, run by Hashlabs Holdings Inc. The code is open source under the GNU AGPL-3.0; these terms apply to our hosted service, not to copies you run yourself.

## Using the service

- You're responsible for what you and your AI agent do through your account.
- You must follow WhatsApp's [Business Messaging Policy](https://business.whatsapp.com/policy) and [Commerce Policy](https://business.whatsapp.com/policy#commerce-policy), and the laws that apply to you.
- Only message people who agreed to hear from you. No spam, bought lists or misleading content.
- You own your WhatsApp Business workspaces and pay Meta for messages directly.

## Limits and suspension

The service has sending limits, and restricts workspaces automatically when recipients block, fail or opt out at high rates. We may restrict or suspend any account that puts recipients, other customers or the service at risk.

## No warranty

The service is free and provided as is, without warranties. We aren't liable for indirect losses, lost messages or Meta's decisions about your workspaces, to the extent the law allows.

## Changes

We may change these terms or the service. We'll update the date above, and email you about significant changes.

## Contact

[support@waba.cloud](mailto:support@waba.cloud)
`;
}

// ───────────────────────────── Rendering ─────────────────────────────

function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, href: string) => {
      const ext = /^https?:/.test(href);
      return `<a href="${href}"${ext ? ' rel="noopener" target="_blank"' : ""}>${text}</a>`;
    });
}

/** A small markdown renderer for our own pages: headings, paragraphs, lists, code blocks, inline code, bold, links. */
export function renderMarkdown(md: string) {
  const out: string[] = [];
  const lines = md.split("\n");
  let i = 0;
  let list: "ul" | "ol" | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      closeList();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) buf.push(lines[i++]!);
      i++;
      out.push(`<div class="code"><pre>${esc(buf.join("\n"))}</pre><button class="copy" type="button">[copy]</button></div>`);
      continue;
    }
    const h = /^(#{1,3}) (.*)$/.exec(line);
    if (h) {
      closeList();
      const level = h[1]!.length;
      const id = h[2]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      out.push(`<h${level} id="${id}">${inline(h[2]!)}</h${level}>`);
      i++;
      continue;
    }
    if (line.startsWith("> ")) {
      closeList();
      const buf: string[] = [];
      while (i < lines.length && lines[i]!.startsWith("> ")) buf.push(inline(lines[i++]!.slice(2)));
      out.push(`<blockquote>${buf.join("<br>")}</blockquote>`);
      continue;
    }
    if (line.startsWith("|") && /^\|[\s:|-]+\|$/.test(lines[i + 1] ?? "")) {
      closeList();
      const cells = (l: string) => l.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, "|")));
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) rows.push(cells(lines[i++]!));
      out.push(`<div class="tablewrap"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    const li = /^(\d+\.|-) (.*)$/.exec(line);
    if (li) {
      const kind = li[1] === "-" ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline(li[2]!)}</li>`);
      i++;
      continue;
    }
    if (!line.trim()) {
      closeList();
      i++;
      continue;
    }
    closeList();
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,3} |```|\d+\. |- |> |\|)/.test(lines[i]!)) para.push(lines[i++]!);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  closeList();
  return out.join("\n");
}

// ───────────────────────────── Pages ─────────────────────────────

const SALES = "mailto:support@waba.cloud?subject=waba.cloud%20Enterprise";

const FAQ: [string, string][] = [
  ["Is waba.cloud really free?", "Yes. waba.cloud doesn't charge for anything. You pay Meta directly, per message: Meta bills template messages (marketing, utility and authentication) to your WhatsApp Business Account at its own rates. Replies within 24 hours of a customer's message are free."],
  ["Do I need a Meta developer account?", "No. Your AI opens a Meta sign-up link for you. You log in with Facebook, pick or create a business and verify your number. waba.cloud handles the app, tokens and webhooks."],
  ["Can I keep using the WhatsApp Business app on my number?", "Yes. With Coexistence, your existing WhatsApp Business app number also works through the API. Chats stay on your phone and the API sees new messages too. Or use a fresh number on the Cloud API alone."],
  ["Which AI apps work with it?", "Any app that supports MCP connectors: Claude, ChatGPT, Grok, Claude Code, Codex, Cursor and VS Code. Without MCP, your code calls the same tools over HTTP (see the <a href=\"/docs/api\">API reference</a>) and receives signed webhooks."],
  ["How do I log in? Where is the dashboard?", "Log in at <a href=\"/login\">waba.cloud/login</a> with Google or a code sent to your email. The console shows each number's status, your logs, webhooks, API keys and team. Your AI agent does the work: sending messages, managing templates and connecting numbers."],
  ["Will my number get banned?", "Built-in guardrails help prevent it: opt-in records, template checks before you submit, rate limits and quality monitoring that slows sending when your number's quality drops. You still need to follow WhatsApp's Business Messaging Policy."],
  ["Can I host it myself?", `Yes. waba.cloud is open source under the AGPL-3.0. The <a href="${REPO}">GitHub repo</a> has everything you need to run it on your own infrastructure.`],
  ["What does Enterprise include?", `Uptime and support SLAs, our SOC 2 and ISO 27001 reports, help with your security questionnaires and a dedicated WhatsApp group with our team. <a href="${SALES}">Contact sales</a>.`],
];

/** Site-only tokens, [dark, light]. Emitted with the same selectors theme.ts uses so the toggle overrides the OS. */
const SITE_TOKENS: Record<string, [string, string]> = {
  "card-bg": ["linear-gradient(#0c0c0c,#070707)", "linear-gradient(#fff,#fbfbfb)"],
  "card-inset": ["inset 0 1px 0 #ffffff0a", "0 1px 2px #0000000a"],
  "card-hover": ["#333", "#d4d4d4"],
  "plan-bg": ["linear-gradient(#0b0b0b,#050505)", "linear-gradient(#fff,#fafafa)"],
  "plan-hl-line": ["#25d36650", "#16a34a66"],
  "plan-glow": ["#25d36612", "#16a34a12"],
  "hero-glow": ["#25d36612", "#16a34a10"],
  check: [
    `#25d36622 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2 7 10.5l4.5-5' fill='none' stroke='%237ef0a8' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`,
    `#16a34a1f url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2 7 10.5l4.5-5' fill='none' stroke='%2315803d' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`,
  ],
  tint: ["#ffffff07", "#f7f7f7"],
  "tint-line": ["#ffffff12", "#e6e6e6"],
  ic: ["#cfcfcf", "#404040"],
  faint: ["#555", "#a3a3a3"],
  ul: ["#444", "#c4c4c4"],
  "ul-green": ["#25d36688", "#16a34a99"],
  "prompt-bg": ["#050505", "#fafafa"],
  "prompt-btn": ["#111", "#fff"],
  glass: ["rgba(12,14,13,.85)", "rgba(255,255,255,.9)"],
  glass2: ["rgba(12,14,13,.7)", "rgba(255,255,255,.8)"],
  "glass-line": ["#ffffff1a", "#0000001a"],
  "glass-line2": ["#ffffff14", "#00000014"],
  "glass-shadow": ["0 16px 40px -12px #000", "0 16px 40px -16px #00000030"],
  "node-bg": ["#0d0d0d", "#fff"],
  "node-line": ["#2a2a2a", "#e2e2e2"],
  "node-shadow": ["0 0 20px -6px #000", "0 4px 14px -6px #00000024"],
  "hub-bg": ["#0a0a0a", "#fff"],
  "beam-ln": ["#ffffff14", "#00000017"],
  "sw-off": ["#2a2a2a", "#d4d4d4"],
  g0: ["#1f1f1f", "#ececec"],
  "chip-line": ["#25d36640", "#16a34a40"],
  "chip-bg": ["#25d36610", "#16a34a0d"],
  "term-line": ["#ffffff14", "#0a0a0a"],
};
const siteVars = (k: 0 | 1) => Object.entries(SITE_TOKENS).map(([n, v]) => `--${n}:${v[k]}`).join(";");
const SITE_TOKENS_CSS = `:root{${siteVars(0)}}
@media (prefers-color-scheme:light){:root:not([data-theme="dark"]){${siteVars(1)}}}
:root[data-theme="light"]{${siteVars(1)}}`;

export const BASE_CSS = `${THEME_CSS}
${SITE_TOKENS_CSS}
html{scroll-behavior:smooth}
.wrap{max-width:1160px;margin:0 auto;padding:0 28px}
nav{position:sticky;top:0;z-index:20;background:var(--nav-bg);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid transparent;transition:border-color .2s}
nav.scrolled{border-color:var(--line)}
nav .wrap{display:flex;align-items:center;height:64px;gap:28px}
nav .mid{display:flex;gap:26px;font-size:14px;color:var(--ink2);margin:0 auto}nav .mid a:hover{color:var(--ink)}
nav .right{display:flex;gap:8px;align-items:center}
footer{border-top:1px solid var(--line);margin-top:140px}
footer .wrap{display:grid;grid-template-columns:1.6fr repeat(3,1fr);gap:32px;padding-top:48px;padding-bottom:48px;font-size:14px}
footer h4{margin:0 0 14px;font-size:13px;font-weight:500;color:var(--ink)}footer .col a{display:block;color:var(--muted);margin:0 0 10px}footer .col a:hover{color:var(--ink)}
footer p{color:var(--muted);margin:14px 0 0;font-size:13px;max-width:280px}
footer .legal{grid-column:1/-1;border-top:1px solid var(--line);padding-top:24px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
#ld{width:min(400px,calc(100vw - 32px));padding:28px;border:1px solid var(--line2);border-radius:20px;background:var(--bg);color:var(--ink);box-shadow:0 30px 80px -20px #0008}
#ld::backdrop{background:#0006;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
#ld .mark{width:36px;height:36px;margin-bottom:14px}#ld h3{margin:0 0 6px;font-size:20px;font-weight:600;letter-spacing:-.02em}.lsub{margin:0 0 20px;color:var(--ink2);font-size:14px}
#ld form{display:grid;gap:10px}#ld input{height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line2);background:var(--bg1);color:var(--ink);font:inherit;font-size:15px}#ld input:focus{outline:2px solid #25d36666;outline-offset:1px}
#ld .btn{justify-content:center;width:100%}.lotp{letter-spacing:.4em;font-family:"Geist Mono",monospace;text-align:center}
.lor{display:flex;align-items:center;gap:10px;margin:14px 0;color:var(--muted);font-size:12px}.lor::before,.lor::after{content:"";flex:1;height:1px;background:var(--line)}
.lerr{margin:0;min-height:1em;color:#dc2626;font-size:13px}.lerr:empty{display:none}
.lx{position:absolute;top:14px;right:16px;border:0;background:none;font-size:22px;line-height:1;color:var(--muted);cursor:pointer}.lx:hover{color:var(--ink)}
.llink{margin-top:12px;border:0;background:none;padding:0;color:var(--ink2);font-size:13px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.lagent{margin:20px 0 0;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px;line-height:1.5}
@media (max-width:860px){nav .mid{display:none}nav .right{margin-left:auto}footer .wrap{grid-template-columns:1fr 1fr}}
@media (max-width:560px){.wrap{padding:0 16px}nav .right{gap:4px}}`;

export const nav = () => `<nav id="nav"><div class="wrap">
<a class="brand" href="/">${MARK}waba.cloud</a>
<div class="mid"><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/docs">Docs</a><a href="/docs/api">API</a><a href="/status">Status</a></div>
<div class="right">${THEME_TOGGLE}<a class="btn" href="/login" id="loginbtn">Log in</a></div>
</div></nav>`;

/** Sign-in overlay, opened by the nav's Log in button. /login stays as the no-JavaScript fallback. */
const LOGIN_DIALOG = `<dialog id="ld" aria-labelledby="ldt"><button class="lx" type="button" aria-label="Close">×</button>
<div class="ls" id="lse">${MARK}<h3 id="ldt">Log in to waba.cloud</h3><p class="lsub">Use your work email. New here? This sets up your workspace.</p>
<a class="btn lg lgg" id="lgg" href="/login/google?next=/app" hidden>Continue with Google</a><div class="lor" id="lor" hidden><span>or</span></div>
<form id="lfe" novalidate><input name="email" type="email" autocomplete="email" required placeholder="you@company.com" aria-label="Email"><input name="invite" id="linv" autocomplete="off" placeholder="Invite code (new workspaces only)" aria-label="Invite code" hidden><button class="btn light lg">Email me a code</button><p class="lerr" role="alert"></p></form></div>
<div class="ls" id="lsc" hidden><h3>Check your email</h3><p class="lsub">We sent a 6-digit code to <b id="lem"></b>. It expires in 15 minutes.</p>
<form id="lfc" novalidate><input class="lotp" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="123456" aria-label="Code"><button class="btn light lg">Continue</button><p class="lerr" role="alert"></p></form>
<button class="llink" type="button" id="lback">Use a different email</button></div>
<p class="lagent">Working with an AI agent? Ask it to open the console for you. It can sign you in with a link.</p></dialog>`;

export const footer = () => `${LOGIN_DIALOG}<footer><div class="wrap">
<div><a class="brand" href="/">${MARK}waba.cloud</a><p>The open-source WhatsApp Cloud API for developers and their AI agents.</p></div>
<div class="col"><h4>Product</h4><a href="/#start">Get started</a><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/#faq">FAQ</a></div>
<div class="col"><h4>Developers</h4><a href="/docs">Docs</a><a href="/docs/api">API reference</a><a href="/setup">Setup guide</a><a href="/cookbook">Cookbooks</a><a href="${REPO}">GitHub</a><a href="/llms.txt">llms.txt</a><a href="${REPO}/blob/main/SECURITY.md">Security</a></div>
<div class="col"><h4>Company</h4><a href="/status">Status</a><a href="mailto:support@waba.cloud">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
<div class="legal"><span>© 2026 Hashlabs Holdings Inc. Open source under the AGPL-3.0.</span><span>WhatsApp and Meta are trademarks of Meta Platforms, Inc. waba.cloud is not affiliated with Meta.</span></div>
</div></footer>`;

export const NAV_JS = `${THEME_JS}
(()=>{const b=document.getElementById('loginbtn'),d=document.getElementById('ld');if(!b||!d||typeof d.showModal!=='function')return;
const $=id=>document.getElementById(id),fe=$('lfe'),fc=$('lfc');let ch=null;
fetch('/login/state.json',{credentials:'same-origin'}).then(r=>r.json()).then(s=>{if(s.signed_in){b.textContent='Open console';b.href='/app';b.dataset.in='1'}if(s.google){$('lgg').hidden=false;$('lor').hidden=false}if(s.invite_only)$('linv').hidden=false}).catch(()=>{});
const step=c=>{$('lse').hidden=c;$('lsc').hidden=!c;(c?fc.code:fe.email).focus()};
b.addEventListener('click',e=>{if(b.dataset.in)return;e.preventDefault();d.showModal();step(false)});
d.addEventListener('click',e=>{if(e.target===d)d.close()});d.querySelector('.lx').onclick=()=>d.close();$('lback').onclick=()=>step(false);
const post=async(u,body,f)=>{const err=f.querySelector('.lerr'),btn=f.querySelector('button');err.textContent='';btn.disabled=true;try{const r=await fetch(u,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw new Error(j.error&&j.error.message||'Something went wrong.');return j}catch(x){err.textContent=x.message;return null}finally{btn.disabled=false}};
fe.addEventListener('submit',async e=>{e.preventDefault();const j=await post('/login/email.json',{email:fe.email.value,invite:fe.invite.value},fe);if(j){ch=j.challenge;$('lem').textContent=j.email;fc.code.value='';step(true)}});
fc.addEventListener('submit',async e=>{e.preventDefault();const j=await post('/login/code.json',{challenge:ch,code:fc.code.value.trim()},fc);if(j)location.href=j.next});
fc.code.addEventListener('input',()=>{if(/^\\d{6}$/.test(fc.code.value.trim()))fc.requestSubmit()});})();
const n=document.getElementById('nav');const onS=()=>n.classList.toggle('scrolled',scrollY>8);addEventListener('scroll',onS,{passive:true});onS();`;

/** Illustrative messages per second by country (world-atlas names). Unlisted countries get a small baseline. */
const TRAFFIC: Record<string, [string, number]> = {
  India: ["🇮🇳", 5240], Brazil: ["🇧🇷", 2980], Indonesia: ["🇮🇩", 2160], Mexico: ["🇲🇽", 1540], Colombia: ["🇨🇴", 820], Argentina: ["🇦🇷", 660],
  Philippines: ["🇵🇭", 640], Malaysia: ["🇲🇾", 520], "United States of America": ["🇺🇸", 880], Peru: ["🇵🇪", 430], Chile: ["🇨🇱", 320],
  Pakistan: ["🇵🇰", 380], Spain: ["🇪🇸", 360], "United Arab Emirates": ["🇦🇪", 340], "Saudi Arabia": ["🇸🇦", 310], Turkey: ["🇹🇷", 280],
  Singapore: ["🇸🇬", 240], "United Kingdom": ["🇬🇧", 260], Germany: ["🇩🇪", 230], Italy: ["🇮🇹", 220], Nigeria: ["🇳🇬", 190], "South Africa": ["🇿🇦", 160],
  Ecuador: ["🇪🇨", 170], Guatemala: ["🇬🇹", 120], Venezuela: ["🇻🇪", 150], Bangladesh: ["🇧🇩", 140], Thailand: ["🇹🇭", 110], Vietnam: ["🇻🇳", 90],
  Egypt: ["🇪🇬", 130], Kenya: ["🇰🇪", 95], Ghana: ["🇬🇭", 55], Morocco: ["🇲🇦", 60], France: ["🇫🇷", 150], Canada: ["🇨🇦", 120], Australia: ["🇦🇺", 70],
};

const GLOBE_JS = `
(()=>{
const cv=document.getElementById('globe'),ctx=cv.getContext('2d'),tip=document.getElementById('tip');
const R=Math.PI/180,reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let names=[],N=0,P,CI,rate=[],flag=[],hubs=[],total=0,ready=false;
let W,H,S,cx,cy,rot=-95,tilt=12,drag=null,arcs=[],last=performance.now(),hover=-1,mouse=null,scr;
${THEME_IS_LIGHT_JS}
// Palettes: [dark, light]. dot(heat,z) returns the land-dot colour.
const PAL=[
 {halo:['rgba(37,211,102,.14)','rgba(37,211,102,.04)','rgba(0,0,0,0)'],body:['#16201b','#070b09','#030504'],rim:['rgba(126,240,168,0)','rgba(126,240,168,.18)'],hot:'126,240,168',
  dot:(h,z)=>'rgba('+Math.round(190-60*h)+','+Math.round(205+35*h)+','+Math.round(200-40*h)+','+((.14+.5*z)*(.55+.45*h)).toFixed(3)+')',
  arc0:'rgba(37,211,102,0)',arc1:'rgba(126,240,168,.9)',head:'#e6fff0',hub:'37,211,102',core:'235,255,242'},
 {halo:['rgba(22,163,74,.10)','rgba(22,163,74,.03)','rgba(255,255,255,0)'],body:['#ffffff','#f3f6f4','#e7ece9'],rim:['rgba(22,163,74,0)','rgba(22,163,74,.12)'],hot:'21,128,61',
  dot:(h,z)=>'rgba('+Math.round(105-85*h)+','+Math.round(114+26*h)+','+Math.round(110-42*h)+','+((.32+.55*z)*(.7+.3*h)).toFixed(3)+')',
  arc0:'rgba(22,163,74,0)',arc1:'rgba(21,128,61,.85)',head:'#15803d',hub:'22,163,74',core:'255,255,255'}];
let C=PAL[isLight()?1:0];const repaint=()=>{C=PAL[isLight()?1:0]};
addEventListener('themechange',repaint);matchMedia('(prefers-color-scheme: light)').addEventListener('change',repaint);
const v3=(lo,la)=>[Math.cos(la*R)*Math.sin(lo*R),Math.sin(la*R),Math.cos(la*R)*Math.cos(lo*R)];
fetch('/globe.json').then(r=>r.json()).then(g=>{names=g.names;const d=g.dots;N=d.length/3;P=new Float32Array(N*3);CI=new Int16Array(N);scr=new Float32Array(N*3);
 const sum=names.map(()=>[0,0,0,0]);
 for(let i=0;i<N;i++){const p=v3(d[3*i]/10,d[3*i+1]/10);P.set(p,3*i);const c=d[3*i+2];CI[i]=c;const s=sum[c];s[0]+=p[0];s[1]+=p[1];s[2]+=p[2];s[3]++}
 names.forEach((n,i)=>{const t=TRAFFIC[n];rate[i]=t?t[1]:Math.max(2,Math.round(8+((i*37)%23)));flag[i]=t?t[0]:'';const s=sum[i];if(t&&s[3]){const l=Math.hypot(s[0],s[1],s[2]);hubs.push({c:i,p:[s[0]/l,s[1]/l,s[2]/l],pulse:Math.random()})}});
 total=rate.reduce((a,b)=>a+b,0);ready=true;});
function size(){const dpr=Math.min(devicePixelRatio||1,2);const r=cv.getBoundingClientRect();W=r.width;H=r.height;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);S=Math.min(W*.46,H*.46);cx=W/2;cy=H/2}
new ResizeObserver(size).observe(cv);size();
function proj(p,lift){const a=rot*R,t=tilt*R,ca=Math.cos(a),sa=Math.sin(a),x=p[0]*ca+p[2]*sa,z0=-p[0]*sa+p[2]*ca,ct=Math.cos(t),st=Math.sin(t),y=p[1]*ct-z0*st,z=p[1]*st+z0*ct,k=S*(lift||1);return [cx+x*k,cy-y*k,z]}
function slerp(a,b,t){const d=Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])),w=Math.acos(d);if(w<1e-4)return a;const s=Math.sin(w),k1=Math.sin((1-t)*w)/s,k2=Math.sin(t*w)/s;return [a[0]*k1+b[0]*k2,a[1]*k1+b[1]*k2,a[2]*k1+b[2]*k2]}
function pick(){let r=Math.random()*hubs.reduce((s,h)=>s+rate[h.c],0);for(const h of hubs){if((r-=rate[h.c])<0)return h}return hubs[0]}
const fmt=n=>Math.round(n).toLocaleString('en-US');
cv.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,r:rot,t:tilt,moved:0};cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{const b=cv.getBoundingClientRect();mouse=[e.clientX-b.left,e.clientY-b.top];if(drag){drag.moved=1;rot=drag.r+(e.clientX-drag.x)*.3;tilt=Math.max(-35,Math.min(45,drag.t+(e.clientY-drag.y)*.2))}});
cv.addEventListener('pointerleave',()=>{mouse=null});addEventListener('pointerup',()=>drag=null);
function frame(now){const dt=Math.min(50,now-last);last=now;requestAnimationFrame(frame);if(!ready)return;
 if(!drag&&hover<0&&!reduce)rot+=dt*.008;
 ctx.clearRect(0,0,W,H);
 const halo=ctx.createRadialGradient(cx,cy,S*.92,cx,cy,S*1.08);halo.addColorStop(0,C.halo[0]);halo.addColorStop(.5,C.halo[1]);halo.addColorStop(1,C.halo[2]);ctx.fillStyle=halo;ctx.fillRect(0,0,W,H);
 const body=ctx.createRadialGradient(cx-S*.4,cy-S*.45,S*.05,cx,cy,S);body.addColorStop(0,C.body[0]);body.addColorStop(.7,C.body[1]);body.addColorStop(1,C.body[2]);ctx.fillStyle=body;ctx.beginPath();ctx.arc(cx,cy,S,0,7);ctx.fill();
 const rim=ctx.createRadialGradient(cx,cy,S*.82,cx,cy,S);rim.addColorStop(0,C.rim[0]);rim.addColorStop(1,C.rim[1]);ctx.fillStyle=rim;ctx.beginPath();ctx.arc(cx,cy,S,0,7);ctx.fill();
 // dots
 const ds=Math.max(1.3,S/165);let best=-1,bd=144;
 for(let i=0;i<N;i++){const q=proj([P[3*i],P[3*i+1],P[3*i+2]]);scr[3*i]=q[0];scr[3*i+1]=q[1];scr[3*i+2]=q[2];if(q[2]<=0)continue;
  if(mouse&&!drag){const dx=q[0]-mouse[0],dy=q[1]-mouse[1],dd=dx*dx+dy*dy;if(dd<bd){bd=dd;best=i}}
  const c=CI[i];const hot=c===hover;const heat=Math.min(1,Math.log10(rate[c]+1)/3.7);
  ctx.fillStyle=hot?'rgba('+C.hot+','+(.55+.45*q[2]).toFixed(3)+')':C.dot(heat,q[2]);
  const s=hot?ds*1.25:ds;ctx.fillRect(q[0]-s/2,q[1]-s/2,s,s)}
 hover=best>=0?CI[best]:-1;
 // arcs
 if(!reduce&&Math.random()<dt*.014&&arcs.length<24){let a=pick(),b=pick(),k=0;while(b===a&&k++<5)b=pick();arcs.push({a:a.p,b:b.p,to:b,t:0,sp:.004+Math.random()*.004,h:.1+Math.random()*.14})}
 for(const a of arcs){a.t+=a.sp*dt*.06;const head=Math.min(a.t,1),tail=Math.max(0,a.t-.3);ctx.beginPath();let on=false,vis=0;
  for(let s=0;s<=24;s++){const t=tail+(head-tail)*s/24,q=proj(slerp(a.a,a.b,t),1+a.h*Math.sin(Math.PI*t));if(q[2]<-.08){on=false;continue}vis++;on?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);on=true}
  if(vis){const hp=proj(slerp(a.a,a.b,head),1+a.h*Math.sin(Math.PI*head)),tp=proj(slerp(a.a,a.b,tail),1+a.h*Math.sin(Math.PI*tail)),lg=ctx.createLinearGradient(tp[0],tp[1],hp[0],hp[1]);lg.addColorStop(0,C.arc0);lg.addColorStop(1,C.arc1);ctx.strokeStyle=lg;ctx.lineWidth=1.4;ctx.stroke();
   if(a.t<1&&hp[2]>0){ctx.fillStyle=C.head;ctx.beginPath();ctx.arc(hp[0],hp[1],1.7,0,7);ctx.fill()}}
  if(a.t>=1&&!a.hit){a.hit=1;a.to.pulse=0}}
 arcs=arcs.filter(a=>a.t<1.3);
 // hubs
 for(const h of hubs){const q=proj(h.p);if(q[2]<=0)continue;h.pulse=Math.min(1,h.pulse+dt*.0008);const r=1.6+Math.sqrt(rate[h.c])/20;
  if(h.pulse<1){ctx.strokeStyle='rgba('+C.hub+','+(.6*(1-h.pulse)).toFixed(3)+')';ctx.lineWidth=1;ctx.beginPath();ctx.arc(q[0],q[1],r+h.pulse*14,0,7);ctx.stroke()}
  ctx.fillStyle='rgba('+C.hub+','+(.3+.7*q[2]).toFixed(3)+')';ctx.beginPath();ctx.arc(q[0],q[1],r,0,7);ctx.fill();ctx.fillStyle='rgba('+C.core+','+(.4+.6*q[2]).toFixed(3)+')';ctx.beginPath();ctx.arc(q[0],q[1],r*.4,0,7);ctx.fill()}
 // tooltip
 if(hover>=0&&mouse){const v=rate[hover]*(.94+Math.random()*.12);if(!tip._t||now-tip._t>500){tip._t=now;tip.innerHTML='<div class="t1">'+(flag[hover]?flag[hover]+' ':'')+names[hover]+'</div><div class="t2">'+fmt(v)+'<span> msg/s</span></div><div class="t3">'+(rate[hover]/total*100).toFixed(rate[hover]/total>.01?1:2)+'% of global traffic</div>'}
  tip.style.transform='translate('+Math.min(mouse[0]+16,W-190)+'px,'+Math.max(0,mouse[1]-70)+'px)';tip.hidden=false;cv.style.cursor='pointer'}else{tip.hidden=true;cv.style.cursor='grab'}}
requestAnimationFrame(frame);
const tot=document.getElementById('tot');function tick(){if(ready)tot.textContent=fmt(total*(.97+Math.random()*.06))}tick();setInterval(tick,reduce?5000:1000);
})();`;

const ICON = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/** Bento cards: the visual on top, the text below (Magic UI style). */
function bento(cfg: Config) {
  const templates = [
    ["order_shipped", "UTILITY", "Hi {{1}}, order {{2}} has shipped and arrives {{3}}."],
    ["appointment_reminder", "UTILITY", "Reminder: your visit is tomorrow at {{1}}. Reply 1 to confirm."],
    ["login_code", "AUTHENTICATION", "{{1}} is your verification code. Don't share it."],
    ["spring_sale", "MARKETING", "Our spring sale starts today, 20% off everything for you."],
    ["payment_received", "UTILITY", "We received your payment of {{1}}. Thank you!"],
  ];
  const events = [
    ["message.received", "+91 98•• •• 678", "Is Friday OK for delivery?", "#25d366"],
    ["message.delivered", "+55 11 9•••• 4421", "order_shipped", "#7aa7ff"],
    ["template.status_updated", "spring_sale", "APPROVED", "#f5c451"],
    ["message.read", "+52 55 •••• 1180", "appointment_reminder", "#b58cff"],
    ["message.received", "+62 812 •••• 907", "Thanks, got it!", "#25d366"],
    ["message.delivered", "+57 300 ••• 2210", "payment_received", "#7aa7ff"],
  ];
  const apps: [string, string][] = [["Claude", LOGOS.claude], ["ChatGPT", LOGOS.openai], ["Grok", LOGOS.grok], ["Codex", LOGOS.codex]];
  const card = (cls: string, visual: string, icon: string, title: string, text: string, href: string, more = "Learn more") => `<div class="card ${cls}"><div class="vis">${visual}</div><div class="txt"><div class="ic">${ICON(icon)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p><a class="more" href="${href}">${esc(more)} <span>→</span></a></div></div>`;
  return `<div class="bento">
${card("c1", `<div class="marquee"><div class="track">${[...templates, ...templates].map(([n, c, b]) => `<figure><figcaption><b>${n}</b><i>${c}</i></figcaption><p>${esc(b!)}</p></figure>`).join("")}</div></div>`, `<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5"/>`, "Templates", "Your agent drafts, checks and submits templates. Meta's decision comes back as an event.", "/docs/api#templates")}
${card("c2", `<div class="feed">${events.map(([t, w, m, col]) => `<div class="ev"><span class="dotc" style="background:${col}22;color:${col}">●</span><div><b>${t}</b><small>${esc(w!)} · ${esc(m!)}</small></div><em>now</em></div>`).join("")}</div>`, `<path d="M5 12h4l2-5 3 10 2-5h3"/>`, "Every event, delivered", "Messages, receipts and template updates are signed and pushed to your webhook. Failed deliveries retry, and any event can be replayed.", "/docs/api#receiving-events")}
${card("c3", `<div class="beams"><svg class="lines" viewBox="0 0 400 190" preserveAspectRatio="none">${[24, 71, 118, 165].map((y, i) => `<path d="M90 ${y} C 170 ${y}, 170 95, 200 95" class="ln"/><path d="M90 ${y} C 170 ${y}, 170 95, 200 95" class="pulse" style="animation-delay:${i * 0.6}s"/>`).join("")}<path d="M200 95 C 250 95, 260 95, 310 95" class="ln"/><path d="M200 95 C 250 95, 260 95, 310 95" class="pulse" style="animation-delay:.3s"/></svg>
<div class="apps">${apps.map(([n, l]) => `<span title="${n}">${l}</span>`).join("")}</div><div class="hub">${MARK}</div><div class="phone">${ICON(`<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>`)}</div></div>`, `<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>`, "Works with your AI", "One MCP server with OAuth sign-in. Claude, ChatGPT, Grok, Claude Code and Codex connect in one step, and your code can call the same tools over HTTP.", "/docs")}
${card("c4", `<div class="coex"><div class="row"><span>${ICON(`<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>`)}</span><b>WhatsApp Business app</b><i class="sw on"></i></div><div class="row"><span>${ICON(`<path d="M8 6 3 12l5 6M16 6l5 6-5 6"/>`)}</span><b>API via waba.cloud</b><i class="sw on"></i></div><small>Same number · chats stay on your phone</small></div>`, `<path d="M4 7h16M4 12h10M4 17h7"/>`, "Keep your number", "Coexistence adds the API to the number you already use in the WhatsApp Business app. Your chats stay on your phone.", "/setup#3-connect-a-whatsapp-number")}
${card("c5", `<div class="gauge"><svg viewBox="0 0 120 70"><path d="M10 62a50 50 0 0 1 100 0" class="g0"/><path d="M10 62a50 50 0 0 1 100 0" class="g1"/></svg><div class="gv"><b>High</b><small>quality rating</small></div><div class="chips"><span>✓ opt-in</span><span>✓ 24h window</span><span>✓ spam signals</span></div></div>`, `<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z"/>`, "Guardrails built in", "Opt-ins, the 24-hour window and spam signals are checked before every send, so your number stays in good standing.", "/setup#rules-that-keep-numbers-healthy")}
${card("c6", `<div class="term"><div class="bar"><i></i><i></i><i></i></div><pre><span class="p">$</span> gh repo clone periskope-org/waba
<span class="p">$</span> docker compose up
<span class="ok">✓</span> waba ready on :8080
<span class="ok">✓</span> AGPL-3.0 · no lock-in</pre></div>`, `<path d="M9 18c-4 1-4-2-6-2m12 4v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>`, "Open source", "Use the hosted service for free, or run the same code on your own cloud. No lock-in.", REPO)}
${card("c7", `<div class="upt"><div class="uhead"><i class="sdot" id="usd"></i><b id="ust">Checking status…</b></div><div class="ubars" id="ubars">${"<i></i>".repeat(30)}</div><div class="ufoot"><span>30 days ago</span><span id="upct"></span><span>Today</span></div></div>`, `<path d="M3 12h4l3-8 4 16 3-8h4"/>`, "Industry-grade uptime", "Runs on Google Cloud and is checked every minute from outside. Uptime and incidents are public.", "/status", "Live status")}
</div>`;
}

function homePage(cfg: Config) {
  const prompt = setupPrompt(cfg);
  const q = encodeURIComponent(prompt);
  const open: [string, string, string][] = [
    ["ChatGPT", LOGOS.openai, `https://chatgpt.com/?q=${q}`],
    ["Claude", LOGOS.claude, `https://claude.ai/new?q=${q}`],
    ["Grok", LOGOS.grok, `https://grok.com/?q=${q}`],
  ];
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head>${headCommon("waba.cloud · WhatsApp Cloud API for developers", "All the tools for your agent to run WhatsApp Business APIs. Fully free to use (you pay Meta directly, with no markup).")}
<link rel="alternate" type="text/markdown" href="/index.md">
<link rel="preload" href="/globe.json" as="fetch" crossorigin>
<style>${BASE_CSS}
.hero{position:relative;display:grid;grid-template-columns:1.1fr 1fr;align-items:center;gap:16px;min-height:min(680px,calc(100vh - 64px));padding:20px 0 0}
.hero::before{content:"";position:absolute;inset:-64px -50vw 0;background:radial-gradient(50% 55% at 76% 48%,var(--hero-glow),transparent 70%);pointer-events:none;z-index:-1}
h1{font-weight:600;font-size:clamp(40px,4.8vw,66px);line-height:1.02;letter-spacing:-.045em;margin:0 0 22px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:18px;color:var(--ink2);max-width:470px;margin:0 0 34px;line-height:1.55}.lede b{color:var(--ink);font-weight:500}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.viz{position:relative;aspect-ratio:1/1;max-height:640px;width:100%}
#globe{position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:pan-y}
.tip{position:absolute;left:0;top:0;z-index:3;pointer-events:none;min-width:170px;padding:12px 14px;border-radius:12px;background:var(--glass);border:1px solid var(--glass-line);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:var(--glass-shadow);transition:transform .08s linear}
.tip .t1{font-size:13px;font-weight:500}.tip .t2{font:500 22px/1.2 "Geist Mono",monospace;letter-spacing:-.03em;margin-top:4px;color:var(--green2)}.tip .t2 span{font:12px Geist,sans-serif;color:var(--muted);letter-spacing:0}.tip .t3{font-size:11px;color:var(--muted);margin-top:2px}
.live{position:absolute;left:50%;bottom:2%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;white-space:nowrap;padding:8px 14px;border-radius:99px;background:var(--glass2);border:1px solid var(--glass-line2);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-size:13px;color:var(--ink2)}
.live i{width:7px;height:7px;border-radius:50%;background:var(--green);box-shadow:0 0 0 3px #25d36630;animation:blink 1.6s infinite}@keyframes blink{50%{opacity:.35}}
.live b{font:500 13px "Geist Mono",monospace;color:var(--ink);font-variant-numeric:tabular-nums}.live em{font-style:normal;color:var(--faint);font-size:11px}
section{padding-top:120px}#features{padding-top:32px}
h2{font-weight:600;font-size:clamp(34px,4.2vw,52px);line-height:1.05;letter-spacing:-.04em;text-align:center;margin:0 0 14px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{text-align:center;color:var(--ink2);max-width:540px;margin:0 auto 44px;font-size:16px}
.setup{max-width:540px}.setup .label{font-size:12px;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0 0 12px}
.opens{display:flex;flex-wrap:wrap;gap:8px}
.opens .btn{height:44px;padding:0 14px;font-size:14px;border-radius:12px;gap:8px}
.opens .btn.light svg{color:var(--solid-ink)}
.prompt{display:flex;align-items:center;gap:12px;margin:14px 0 0;text-align:left;padding:12px 12px 12px 16px;border:1px solid var(--line2);border-radius:12px;background:var(--prompt-bg)}
.prompt code{flex:1;min-width:0;font-size:13px;line-height:1.5;color:var(--ink2);white-space:normal;overflow-wrap:anywhere}
.prompt button{flex:none;border:1px solid var(--line2);background:var(--prompt-btn);border-radius:8px;padding:5px 12px;font-size:13px;font-weight:500;color:var(--ink2)}.prompt button:hover{color:var(--ink);border-color:var(--line3)}
.alt{margin-top:12px;font-size:13px;color:var(--muted)}.alt a{color:var(--ink2);text-decoration:underline;text-decoration-color:var(--ul);text-underline-offset:3px}.alt a:hover{color:var(--ink)}
.copied{color:var(--green2)!important;border-color:#25d36666!important}
/* bento */
.bento{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:22rem;gap:16px}
.card{position:relative;overflow:hidden;border-radius:18px;background:var(--card-bg);border:1px solid var(--line2);box-shadow:var(--card-inset);display:flex;flex-direction:column;justify-content:flex-end;transition:border-color .25s}
.card:hover{border-color:var(--card-hover)}
.c1,.c4,.c5,.c6,.c7{grid-column:span 1}.c2,.c3{grid-column:span 2}
.vis{position:absolute;inset:0 0 120px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent);transition:transform .35s ease}
.card:hover .vis{transform:scale(1.03)}
.txt{position:relative;z-index:1;padding:22px 24px;transform:translateY(34px);transition:transform .3s ease}
.card:hover .txt{transform:none}
.ic svg{width:28px;height:28px;color:var(--ic);margin-bottom:10px;transition:transform .3s;transform-origin:left}.card:hover .ic svg{transform:scale(.8)}
.txt h3{margin:0 0 4px;font-size:18px;font-weight:600;letter-spacing:-.02em}.txt p{margin:0;color:var(--ink2);font-size:14px;max-width:440px}.c2 .txt p,.c3 .txt p{max-width:560px}
.more{display:inline-flex;gap:6px;margin-top:10px;font-size:13px;font-weight:500;color:var(--green2);opacity:0;transition:opacity .3s}.card:hover .more{opacity:1}.more span{transition:transform .2s}.more:hover span{transform:translateX(3px)}
.marquee{position:absolute;top:22px;left:0;right:0;overflow:hidden}
.track{display:flex;gap:12px;width:max-content;animation:mq 30s linear infinite}.card:hover .track{animation-play-state:paused}@keyframes mq{to{transform:translateX(-50%)}}
.marquee figure{margin:0;width:170px;padding:12px;border-radius:12px;border:1px solid var(--tint-line);background:var(--tint);transform:rotate(-2deg);transition:transform .2s,border-color .2s}.marquee figure:nth-child(even){transform:rotate(2deg) translateY(10px)}
.marquee figure:hover{border-color:#25d36666}
.marquee figcaption{display:flex;justify-content:space-between;gap:6px;font-size:11px;margin-bottom:6px}.marquee b{font:500 11px "Geist Mono",monospace;overflow:hidden;text-overflow:ellipsis}.marquee i{font-style:normal;font-size:9px;color:var(--muted)}
.marquee p{margin:0;font-size:12px;color:var(--ink2);line-height:1.45}
.feed{position:absolute;top:18px;left:50%;transform:translateX(-50%);width:min(460px,88%);display:flex;flex-direction:column;gap:10px}
.ev{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:14px;background:var(--tint);border:1px solid var(--tint-line);animation:evin 12s infinite;opacity:0}
.ev b{display:block;font:500 12.5px "Geist Mono",monospace}.ev small{display:block;color:var(--muted);font-size:12px}.ev em{margin-left:auto;font-style:normal;font-size:11px;color:var(--faint)}
.dotc{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;font-size:10px;flex:none}
${[0, 1, 2, 3, 4, 5].map((i) => `.ev:nth-child(${i + 1}){animation-delay:${i * 1.6}s}`).join("")}
@keyframes evin{0%{opacity:0;transform:translateY(-14px) scale(.96)}6%,60%{opacity:1;transform:none}75%,100%{opacity:0;transform:translateY(6px)}}
.beams{position:absolute;inset:14px 24px 0}.beams .lines{position:absolute;inset:0;width:100%;height:190px}
.ln{fill:none;stroke:var(--beam-ln);stroke-width:1.5}.pulse{fill:none;stroke:var(--green);stroke-width:2;stroke-dasharray:24 400;stroke-dashoffset:24;animation:beam 3s linear infinite;filter:drop-shadow(0 0 4px #25d366)}
@keyframes beam{to{stroke-dashoffset:-400}}
.apps{position:absolute;left:0;top:0;height:190px;display:flex;flex-direction:column;justify-content:space-around;width:22.5%}
.apps span,.hub,.phone{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:var(--node-bg);border:1px solid var(--node-line);box-shadow:var(--node-shadow)}
.apps span{margin-left:auto}.apps svg{width:20px;height:20px}
.hub{position:absolute;left:50%;top:95px;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:20px;background:var(--hub-bg);box-shadow:0 0 40px -6px #25d36655}.hub .mark{width:40px;height:40px}
.phone{position:absolute;left:77.5%;top:95px;transform:translate(-50%,-50%)}.phone svg{width:20px;height:20px;color:var(--green2)}
.coex{position:absolute;inset:26px 22px auto;display:flex;flex-direction:column;gap:10px}
.coex .row{display:flex;align-items:center;gap:10px;padding:12px;border-radius:12px;background:var(--tint);border:1px solid var(--tint-line);font-size:13px}
.coex .row span svg{width:18px;height:18px;color:var(--green2);display:block}.coex b{font-weight:500;flex:1}
.sw{width:34px;height:20px;border-radius:99px;background:var(--sw-off);position:relative}.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .3s}
.sw.on{background:var(--green)}.sw.on::after{left:16px}
.coex small{color:var(--muted);font-size:12px;text-align:center}
.gauge{position:absolute;inset:22px 22px auto;text-align:center}.gauge svg{width:170px;display:block;margin:0 auto}
.g0{fill:none;stroke:var(--g0);stroke-width:9;stroke-linecap:round}.g1{fill:none;stroke:var(--green);stroke-width:9;stroke-linecap:round;stroke-dasharray:157;stroke-dashoffset:157;transition:stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)}
.in .g1{stroke-dashoffset:26}
.gv{margin-top:-34px}.gv b{display:block;font-size:20px;font-weight:600}.gv small{color:var(--muted);font-size:12px}
.chips{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:12px}.chips span{font-size:11px;padding:4px 9px;border-radius:99px;border:1px solid var(--chip-line);color:var(--green2);background:var(--chip-bg)}
.upt{position:absolute;inset:26px 24px auto}
.uhead{display:flex;align-items:center;gap:8px;font-size:13px}.uhead b{font-weight:500}
.sdot{width:8px;height:8px;border-radius:50%;background:var(--faint)}.sdot.ok{background:var(--green);box-shadow:0 0 0 3px #25d36630}.sdot.minor{background:#f5a524}.sdot.major{background:#ef4444}
.ubars{display:flex;gap:3px;height:44px;margin:16px 0 8px}.ubars i{flex:1;border-radius:3px;background:var(--g0);transition:background .4s}
.ubars i.ok{background:var(--green)}.ubars i.minor{background:#f5a524}.ubars i.major{background:#ef4444}.ubars i.maintenance{background:#60a5fa}
.ufoot{display:flex;justify-content:space-between;font-size:11px;color:var(--muted)}.ufoot span:nth-child(2){color:var(--ink2);font-weight:500}
.term{position:absolute;top:24px;left:24px;right:24px;border:1px solid var(--term-line);border-radius:12px;background:#050505;overflow:hidden;color-scheme:dark}
.term .bar{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid #ffffff0d}.term .bar i{width:9px;height:9px;border-radius:50%;background:#2a2a2a}
.term pre{margin:0;padding:14px 16px;font-size:12.5px;line-height:1.8;color:#cfcfcf}.term .p{color:#25d366}.term .ok{color:#7ef0a8}
/* pricing */
.plans{display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:880px;margin:0 auto}
.plan{border:1px solid var(--line2);border-radius:20px;padding:32px;background:var(--plan-bg);display:flex;flex-direction:column}
.plan.hl{border-color:var(--plan-hl-line);background:radial-gradient(120% 60% at 50% 0%,var(--plan-glow),transparent 60%),var(--plan-bg)}
.plan h3{margin:0;font-size:14px;font-weight:500;color:var(--ink2)}
.plan .price{font-weight:600;font-size:44px;letter-spacing:-.04em;margin:12px 0 6px}
.plan > p{color:var(--ink2);margin:0 0 22px;font-size:14px}
.plan ul{list-style:none;padding:0;margin:0 0 28px;display:grid;gap:10px;font-size:14px;color:var(--ink2);flex:1}
.plan li{display:flex;gap:10px}.plan li::before{content:"";flex:none;width:16px;height:16px;margin-top:3px;border-radius:50%;background:var(--check) center/16px no-repeat}
.fine{text-align:center;color:var(--muted);font-size:13px;margin-top:18px}
.faq{max-width:760px;margin:40px auto 0;border-top:1px solid var(--line)}
.faq details{border-bottom:1px solid var(--line)}
.faq summary{list-style:none;cursor:pointer;padding:22px 40px 22px 0;font-size:16px;font-weight:500;position:relative}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"";position:absolute;right:6px;top:50%;width:10px;height:10px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:translateY(-70%) rotate(45deg);transition:transform .2s}
.faq details[open] summary::after{transform:translateY(-30%) rotate(-135deg)}
.faq summary:hover{color:var(--solid-hover)}.faq details p{margin:-6px 0 22px;color:var(--ink2);font-size:15px;line-height:1.7;max-width:680px}
.faq a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--ul-green);text-underline-offset:3px}
@media (max-width:960px){.hero{grid-template-columns:1fr;min-height:0;padding-top:56px}.viz{max-width:560px;margin:0 auto}.bento{grid-template-columns:1fr 1fr;grid-auto-flow:dense}.c2,.c3,.c7{grid-column:span 2}}
@media (max-width:680px){.bento{grid-template-columns:1fr;grid-auto-rows:auto}.card{min-height:22rem}.c3{min-height:26rem}.card{grid-column:span 1!important}.plans{grid-template-columns:1fr}.opens .btn{flex:1 1 auto;justify-content:center}.txt{transform:none}.more{opacity:1}}
@media (max-width:420px){h1{font-size:clamp(28px,9.4vw,40px)}.hero>div{min-width:0}}
@media (prefers-reduced-motion:reduce){.track,.ev,.pulse{animation:none!important}.ev{opacity:1}}
</style></head><body>
${nav()}
<main class="wrap">
<div class="hero" id="start">
<div>
<h1><span style="white-space:nowrap">WhatsApp Cloud API</span><br>for developers</h1>
<p class="lede">All the tools for your agent to run WhatsApp Business APIs. <b>Fully free to use</b> (you pay Meta directly, with no markup).</p>
<div class="setup">
<div class="label">Set up in one prompt</div>
<div class="opens">${open.map(([n, l, href], i) => `<a class="btn${i ? "" : " light"}" href="${href}" target="_blank" rel="noopener">${l}Open in ${n}</a>`).join("")}</div>
<div class="prompt"><code>${esc(prompt)}</code><button type="button" id="copyprompt">Copy</button></div>
<p class="alt">Using Claude Code, Codex or Cursor? Copy the prompt and paste it there.</p>
</div>
</div>
<div class="viz"><canvas id="globe" aria-label="Globe of WhatsApp messages by country. Hover a country to see its volume."></canvas><div class="tip" id="tip" hidden></div>
<div class="live"><i></i><b id="tot">25,000</b> messages / sec <em>· hover a country · illustrative</em></div></div>
</div>


<section id="features">
<h2>Built for agents</h2>
<p class="sub">Your agent signs up, connects a number and runs it. You see everything it does in the console.</p>
${bento(cfg)}
</section>

<section id="pricing">
<h2>Free to use</h2>
<p class="sub">waba.cloud costs nothing. You pay Meta directly, per message.</p>
<div class="plans">
<div class="plan hl"><h3>Free</h3><div class="price">$0</div><p>Everything waba.cloud does, for anyone.</p>
<ul><li>Every feature and API</li><li>Cloud API and Coexistence numbers</li><li>Signed webhooks with retries</li><li>Community support on GitHub</li></ul>
<a class="btn light lg" href="/#start">Get started</a></div>
<div class="plan"><h3>Enterprise</h3><div class="price">Custom</div><p>For companies with security, compliance and support requirements.</p>
<ul><li>Uptime and support SLAs</li><li>SOC 2 and ISO 27001 reports</li><li>Custom security questionnaires</li><li>Dedicated WhatsApp support group</li></ul>
<a class="btn lg" href="${SALES}">Contact sales</a></div>
</div>
<p class="fine">Prefer to run it yourself? It's open source under the AGPL-3.0.</p>
</section>

<section id="faq">
<h2>Questions</h2>
<div class="faq">${FAQ.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
</section>
</main>
${footer()}
<script>
${NAV_JS}
const PROMPT=${json(prompt)};
document.getElementById('copyprompt').onclick=async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText(PROMPT);b.textContent='Copied';b.classList.add('copied')}catch{b.textContent='Select and copy'}setTimeout(()=>{b.textContent='Copy';b.classList.remove('copied')},1500)};
fetch('/status.json').then(r=>r.json()).then(d=>{const o=d.components[0],days=o.days.slice(-30),bars=document.querySelectorAll('#ubars i');
 days.forEach((x,i)=>{const b=bars[i];if(!b)return;if(x.level!=='none')b.className=x.level;b.title=x.date+(x.uptime==null?': no data':': '+(x.uptime*100).toFixed(2)+'% uptime')});
 const st=d.state==='operational'?'ok':d.state==='down'?'major':d.state==='unknown'?'':'minor';document.getElementById('usd').className='sdot '+st;document.getElementById('ust').textContent=d.headline;
 const up=days.filter(x=>x.uptime!=null);if(up.length){const c=up.reduce((a,x)=>a+x.checks,0),u=up.reduce((a,x)=>a+x.uptime*x.checks,0)/c;document.getElementById('upct').textContent=(u*100).toFixed(2)+'% uptime'}}).catch(()=>{document.getElementById('ust').textContent='See live status'});
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.4});document.querySelectorAll('.c5').forEach(el=>io.observe(el));
const TRAFFIC=${json(TRAFFIC)};
${GLOBE_JS}
</script></body></html>`;
}

function docPage(title: string, md: string, mdPath: string) {
  return `<!doctype html><html lang="en"><head>${headCommon(title)}
<link rel="alternate" type="text/markdown" href="${mdPath}">
<style>${BASE_CSS}
article{max-width:700px;margin:0 auto;padding:80px 0 0}
article h1{font-weight:600;font-size:48px;letter-spacing:-.045em;line-height:1.05;margin:0 0 14px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
article h1+p{color:var(--ink2);font-size:15px;margin-bottom:40px;padding-bottom:28px;border-bottom:1px solid var(--line)}
article h2{font-size:20px;letter-spacing:-.02em;font-weight:600;margin:44px 0 12px;scroll-margin-top:84px}
article p,article li{color:var(--ink2);margin:0 0 12px;line-height:1.7}article ul,article ol{padding-left:20px}article li::marker{color:var(--green)}
article strong{color:var(--ink);font-weight:500}
article a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--ul-green);text-underline-offset:3px}
article code{font-size:.86em;background:var(--bg2);border:1px solid var(--line2);border-radius:6px;padding:1px 6px;color:var(--ink);word-break:break-word}
article pre{background:var(--bg1);border:1px solid var(--line2);border-radius:12px;padding:16px;overflow-x:auto}
article blockquote{margin:0 0 16px;padding:12px 16px;border-left:3px solid var(--green);background:var(--bg1);border-radius:0 10px 10px 0;color:var(--ink2);line-height:1.6}
.tablewrap{overflow-x:auto;margin:0 0 16px}article table{border-collapse:collapse;font-size:14px;width:100%}article th,article td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--line2);color:var(--ink2)}article th{color:var(--ink);font-weight:500}
.mdlink{display:inline-flex;margin-bottom:28px;font-size:13px;color:var(--muted)}.mdlink:hover{color:var(--ink)}
</style></head><body>
${nav()}
<main class="wrap"><article><a class="mdlink" href="${mdPath}">View as Markdown →</a>${renderMarkdown(md).replace(/<h2>([^<]+)<\/h2>/g, (_m, t: string) => `<h2 id="${t.toLowerCase().replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}">${t}</h2>`)}</article></main>
${footer()}
<script>${NAV_JS}</script>
</body></html>`;
}

type SideLink = { href: string; label: string; sub?: { href: string; label: string }[] };
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function docsSidebar(tools: Map<string, ToolDef<any>>): SideLink[] {
  const names = [...tools.keys()];
  return [
    { href: "/docs", label: "Overview" },
    { href: "/setup", label: "Set up with your AI" },
    { href: "/cookbook", label: "Cookbooks" },
    {
      href: "/docs/api",
      label: "API reference",
      sub: [
        { href: "/docs/api#authentication", label: "Authentication" },
        { href: "/docs/api#requests-and-responses", label: "Requests and responses" },
        { href: "/docs/api#receiving-events", label: "Receiving events" },
        ...GROUPS.filter(([, re]) => names.some((n) => re.test(n))).map(([g]) => ({ href: `/docs/api#${slug(g)}`, label: g })),
      ],
    },
    { href: "/status", label: "Status" },
  ];
}

/** Docs layout: sidebar on the left, the article on the right. */
function docsPage(title: string, md: string, mdPath: string, path: string, side: SideLink[]) {
  const link = (l: { href: string; label: string }, cls = "") => `<a class="${cls}${l.href === path ? " on" : ""}" href="${l.href}">${esc(l.label)}</a>`;
  return `<!doctype html><html lang="en"><head>${headCommon(title)}
<link rel="alternate" type="text/markdown" href="${mdPath}">
<style>${BASE_CSS}
.docs{display:grid;grid-template-columns:220px minmax(0,1fr);gap:56px;padding-top:48px}
.side{position:sticky;top:88px;align-self:start;max-height:calc(100vh - 110px);overflow:auto;font-size:14px;padding-bottom:24px}
.side a{display:block;padding:5px 10px;border-radius:8px;color:var(--ink2)}.side a:hover{color:var(--ink);background:var(--bg1)}.side a.on{color:var(--ink);background:var(--bg2);font-weight:500}
.side .sub{margin:2px 0 6px 10px;padding-left:8px;border-left:1px solid var(--line)}.side .sub a{font-size:13px;padding:4px 8px;color:var(--muted)}.side .sub a:hover{color:var(--ink)}
article{min-width:0;max-width:780px}
article h1{font-weight:600;font-size:44px;letter-spacing:-.045em;line-height:1.05;margin:0 0 14px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
article h1+p{color:var(--ink2);font-size:16px;margin-bottom:36px;padding-bottom:28px;border-bottom:1px solid var(--line)}
article h2{font-size:24px;letter-spacing:-.025em;font-weight:600;margin:56px 0 14px;scroll-margin-top:84px}
article h3{font:600 17px/1.3 "Geist Mono",monospace;letter-spacing:-.01em;margin:40px 0 10px;padding-top:28px;border-top:1px solid var(--line);scroll-margin-top:84px}
article p,article li{color:var(--ink2);margin:0 0 12px;line-height:1.7}article ul,article ol{padding-left:20px}article li::marker{color:var(--green)}
article strong{color:var(--ink);font-weight:500}
article a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--ul-green);text-underline-offset:3px}
article code{font-size:.86em;background:var(--bg2);border:1px solid var(--line2);border-radius:6px;padding:1px 6px;color:var(--ink);word-break:break-word}
article .code{position:relative;margin:0 0 16px}article pre{margin:0;background:var(--bg1);border:1px solid var(--line2);border-radius:12px;padding:14px 16px;overflow-x:auto;font-size:13px;line-height:1.6}
article .code .copy{position:absolute;top:8px;right:8px;border:1px solid var(--line2);background:var(--bg);border-radius:6px;font-size:12px;padding:2px 8px;color:var(--muted);opacity:0;transition:opacity .2s}article .code:hover .copy{opacity:1}
article blockquote{margin:0 0 16px;padding:12px 16px;border-left:3px solid var(--green);background:var(--bg1);border-radius:0 10px 10px 0;color:var(--ink2);line-height:1.6}
.tablewrap{overflow-x:auto;margin:0 0 16px}article table{border-collapse:collapse;font-size:14px;width:100%}article th,article td{text-align:left;vertical-align:top;padding:8px 12px;border-bottom:1px solid var(--line2);color:var(--ink2)}article th{color:var(--ink);font-weight:500}
article td:first-child{white-space:nowrap}
.mdlink{display:inline-flex;margin-bottom:24px;font-size:13px;color:var(--muted)}.mdlink:hover{color:var(--ink)}
@media (max-width:900px){.docs{grid-template-columns:1fr;gap:0}.side{display:none}}
</style></head><body>
${nav()}
<main class="wrap"><div class="docs"><aside class="side">${side.map((l) => `${link(l)}${l.sub ? `<div class="sub">${l.sub.map((x) => link(x)).join("")}</div>` : ""}`).join("")}</aside>
<article><a class="mdlink" href="${mdPath}">View as Markdown →</a>${renderMarkdown(md)}</article></div></main>
${footer()}
<script>${NAV_JS}
document.querySelectorAll('.code .copy').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.previousElementSibling.textContent);b.textContent='Copied'}catch{b.textContent='Select and copy'}setTimeout(()=>b.textContent='[copy]',1500)});</script>
</body></html>`;
}

const GLOBE_GZ = gzipSync(GLOBE_DATA);

function wantsMarkdown(req: Request) {
  if (req.query.format === "md") return true;
  return req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html" && !!req.get("accept");
}

export function mountSite(app: Express, cfg: Config, tools: Map<string, ToolDef<any>>) {
  const side = docsSidebar(tools);
  const apiMd = apiReferenceMarkdown(tools, new URL(cfg.PUBLIC_URL).origin, mcpUrl(cfg));
  const docs = new Set(["/docs", "/docs/api", "/setup", "/cookbook", ...COOKBOOKS.map((c) => `/cookbook/${c.name}`)]);
  const pages: Record<string, { title: string; md: () => string }> = {
    "/docs": { title: "Docs · waba.cloud", md: () => docsMarkdown(cfg) },
    "/docs/api": { title: "API reference · waba.cloud", md: () => apiMd },
    "/": { title: "waba.cloud", md: () => homeMarkdown(cfg) },
    "/privacy": { title: "Privacy · waba.cloud", md: privacyMarkdown },
    "/terms": { title: "Terms · waba.cloud", md: termsMarkdown },
    "/setup": { title: "Setup guide · waba.cloud", md: () => setupMarkdown(cfg) },
    "/cookbook": { title: "Cookbooks · waba.cloud", md: () => cookbookIndexMarkdown((p) => siteUrl(cfg, p)) },
    ...Object.fromEntries(COOKBOOKS.map((c) => [`/cookbook/${c.name}`, { title: `${c.title} · waba.cloud`, md: () => c.body }])),
  };
  const sendMd = (res: Response, md: string) => {
    res.type("text/markdown; charset=utf-8").set("cache-control", "public, max-age=300").send(md);
  };
  for (const [path, p] of Object.entries(pages)) {
    const mdPath = path === "/" ? "/index.md" : `${path}.md`;
    app.get(path, (req, res) => {
      res.vary("Accept");
      if (wantsMarkdown(req)) return sendMd(res, p.md());
      res.set("link", `<${mdPath}>; rel="alternate"; type="text/markdown"`).set("cache-control", "public, max-age=300");
      res.type("html").send(path === "/" ? homePage(cfg) : docs.has(path) ? docsPage(p.title, p.md(), mdPath, path, side) : docPage(p.title, p.md(), mdPath));
    });
    app.get(mdPath, (_req, res) => sendMd(res, p.md()));
  }
  app.get("/llms.txt", (_req, res) => sendMd(res, homeMarkdown(cfg)));
  app.get("/globe.json", (req, res) => {
    res.type("application/json").set("cache-control", "public, max-age=86400").vary("Accept-Encoding");
    if (req.acceptsEncodings("gzip")) return res.set("content-encoding", "gzip").send(GLOBE_GZ);
    res.send(GLOBE_DATA);
  });
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });
}
