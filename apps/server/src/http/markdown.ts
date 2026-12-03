/**
 * The agent-readable site: the same content the website (apps/web) and docs (apps/docs) show people,
 * as markdown (Accept: text/markdown, /index.md, /llms.txt, /setup.md, /cookbook/<name>.md, ...).
 * People who open one of these paths in a browser are redirected to the website or the docs.
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { COOKBOOKS, cookbookIndexMarkdown } from "../mcp/cookbooks.js";
import { mcpUrl, siteOrigin, docsOrigin } from "../config.js";
import { REPO } from "./theme.js";
import type { ToolDef } from "../mcp/kit.js";
import { apiReferenceMarkdown } from "../mcp/catalog.js";

type Client = {
  id: string;
  name: string;
  /** One line for the markdown version. */
  line: string;
  /** Steps; tags are stripped for markdown. */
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
    line: "Customize → Connectors → Add custom connector, then paste:",
    steps: ["In Claude, open <strong>Customize → Connectors</strong>.", "Click <strong>Add custom connector</strong> and paste the URL below.", "Click <strong>Connect</strong> and sign in with your email."],
    copy: (u) => u,
    open: { href: "https://claude.ai/customize/connectors", label: "Open Claude" },
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    line: "Plugins → + → Add custom MCP server, then paste:",
    steps: ["In ChatGPT, open <strong>Plugins</strong> and click <strong>+</strong>.", "Choose <strong>Add custom MCP server</strong> and paste the URL below.", "Sign in with your email when asked."],
    copy: (u) => u,
    open: { href: "https://chatgpt.com/plugins", label: "Open ChatGPT" },
    note: "Available on Business, Enterprise and Edu plans.",
  },
  {
    id: "grok",
    name: "Grok",
    line: "Connectors → New Connector → Custom, then paste:",
    steps: ["In Grok, open <strong>Connectors</strong>.", "Click <strong>New Connector → Custom</strong> and paste the URL below.", "Sign in with your email when asked."],
    copy: (u) => u,
    open: { href: "https://grok.com/connectors", label: "Open Grok" },
  },
  {
    id: "claude-code",
    name: "Claude Code",
    line: "Run in your terminal:",
    steps: ["Run this in your terminal.", "Then run <strong>/mcp</strong> in Claude Code and sign in."],
    copy: (u) => `claude mcp add --transport http waba ${u}`,
  },
  {
    id: "codex",
    name: "Codex",
    line: "Run in your terminal:",
    steps: ["Run this in your terminal. It adds the server and opens the sign-in."],
    copy: (u) => `codex mcp add waba --url ${u} && codex mcp login waba`,
  },
];

/** A page on the website (waba.cloud). */
const siteUrl = (cfg: Config, path: string) => `${siteOrigin(cfg)}${path}`;
/** A page on the docs site (docs.waba.cloud). */
const docsUrl = (cfg: Config, path: string) => `${docsOrigin(cfg)}${path}`;

/** The one-prompt setup: people paste this into their AI, which reads /setup.md and walks them through. */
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
- Privacy: ${siteUrl(cfg, "/privacy")} · Terms: ${siteUrl(cfg, "/terms")}
`;
}

export function homeMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `# waba.cloud

WhatsApp Cloud API for developers and their AI agents, over MCP or HTTP. Free to use, open source. You pay Meta directly, per message. Your agent does the work; you see everything in the console at ${siteUrl(cfg, "/login")}. Your agent signs up, connects a number (new, or keep the WhatsApp Business app), manages templates, sends messages and receives webhooks.

MCP server: \`${mcp}\`
HTTP API: \`POST ${new URL(cfg.PUBLIC_URL).origin}/v1/<tool>\` with an API key. Reference: ${docsUrl(cfg, "/api")}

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

- API reference: ${docsUrl(cfg, "/api")}
- Status: ${siteUrl(cfg, "/status")}
- Code: ${REPO} (AGPL-3.0)
- Support: support@waba.cloud
- Privacy: ${siteUrl(cfg, "/privacy")}
- Terms: ${siteUrl(cfg, "/terms")}

Run by Hashlabs Holdings Inc. WhatsApp and Meta are trademarks of Meta Platforms, Inc. Not affiliated with Meta.
`;
}

export function docsMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const api = new URL(cfg.PUBLIC_URL).origin;
  return `# Docs

waba.cloud is the WhatsApp Cloud API as a set of tools. Your AI agent uses them over MCP; your code calls the same tools over HTTP. Same arguments, same results, same limits.

## Start here

- **[Docs](${docsUrl(cfg, "/")})**: guides and the full reference at docs.waba.cloud.
- **[Set up with your AI](${docsUrl(cfg, "/setup-with-your-ai")})**: paste one prompt into Claude, ChatGPT or Grok and it walks you through connecting a number.
- **[API reference](${docsUrl(cfg, "/api")})**: every tool with its parameters, required scope and an example request.
- **[Cookbooks](${siteUrl(cfg, "/cookbook.md")})**: step-by-step playbooks for support inboxes, order updates, broadcasts and more.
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

/** Docs page (on docs.waba.cloud) that replaces each cookbook. */
const COOKBOOK_GUIDES: Record<string, string> = {
  campaigns: "/guides/broadcasts",
  templates: "/guides/templates",
  formatting: "/guides/send-messages",
  "number-health": "/guides/quality-and-limits",
  replies: "/guides/handle-replies",
  "re-engagement": "/guides/broadcasts",
};

export function wantsMarkdown(req: Request) {
  if (req.query.format === "md") return true;
  return req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html" && !!req.get("accept");
}

/** The query string of a request, with its "?" (or ""). */
export const queryOf = (req: Request) => {
  const i = req.originalUrl.indexOf("?");
  return i < 0 ? "" : req.originalUrl.slice(i);
};

export function mountMarkdown(app: Express, cfg: Config, tools: Map<string, ToolDef<any>>) {
  const apiMd = apiReferenceMarkdown(tools, new URL(cfg.PUBLIC_URL).origin, mcpUrl(cfg));
  const site = (path: string) => () => siteUrl(cfg, path);
  const docs = (path: string) => () => docsUrl(cfg, path);
  /** Path → its markdown, and where a browser goes instead. */
  const pages: Record<string, { md: () => string; html: () => string }> = {
    "/": { md: () => homeMarkdown(cfg), html: site("/") },
    "/privacy": { md: privacyMarkdown, html: site("/privacy") },
    "/terms": { md: termsMarkdown, html: site("/terms") },
    "/docs": { md: () => docsMarkdown(cfg), html: docs("/") },
    "/docs/api": { md: () => apiMd, html: docs("/api") },
    "/setup": { md: () => setupMarkdown(cfg), html: docs("/setup-with-your-ai") },
    "/cookbook": { md: () => cookbookIndexMarkdown((p) => siteUrl(cfg, `${p}.md`)), html: docs("/") },
    ...Object.fromEntries(COOKBOOKS.map((c) => [`/cookbook/${c.name}`, { md: () => c.body, html: docs(COOKBOOK_GUIDES[c.name] ?? "/") }])),
  };
  const sendMd = (res: Response, md: string) => {
    res.type("text/markdown; charset=utf-8").set("cache-control", "public, max-age=300").send(md);
  };
  for (const [path, p] of Object.entries(pages)) {
    const mdPath = path === "/" ? "/index.md" : `${path}.md`;
    app.get(path, (req, res) => {
      res.vary("Accept");
      if (wantsMarkdown(req)) return sendMd(res, p.md());
      res.set("link", `<${mdPath}>; rel="alternate"; type="text/markdown"`).redirect(302, p.html() + queryOf(req));
    });
    app.get(mdPath, (_req, res) => sendMd(res, p.md()));
  }
  app.get("/llms.txt", (_req, res) => sendMd(res, homeMarkdown(cfg)));
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });
}
