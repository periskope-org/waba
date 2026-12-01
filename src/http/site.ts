/**
 * waba.cloud: the whole website. One markdown source per page, served as markdown to agents
 * (Accept: text/markdown, /index.md, /llms.txt) and as a plain dot-matrix HTML page to people.
 * The page has no role beyond getting an agent connected; any richer UI is the agent's to generate.
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { mcpUrl } from "../config.js";

const REPO = "https://github.com/periskope-org/waba";

export function homeMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `# waba.cloud

WhatsApp Business for AI agents. Free and open source.

There is no dashboard. Connect your agent and it does the rest: sign up, connect a number (a new one, or keep using your WhatsApp Business app), create templates, send messages and receive webhooks.

MCP server: \`${mcp}\`

## Connect

### Claude

claude.ai, Claude Desktop and Cowork. One setup covers all three.

1. Open [Customize → Connectors](https://claude.ai/customize/connectors), choose **+ Add**, then **Add custom connector**.
2. Name it \`waba\`, paste \`${mcp}\` and keep the recommended sign-in options.
3. Sign in with your email when asked, then turn it on in a chat under **+ → Connectors**.

On Team and Enterprise, an owner adds it once under [Organization settings → Connectors](https://claude.ai/admin-settings/connectors).

### Claude Code

\`\`\`
claude mcp add --transport http waba ${mcp}
claude mcp login waba
\`\`\`

Or install the plugin, which adds skills too:

\`\`\`
/plugin install waba --marketplace periskope-org/waba
\`\`\`

### ChatGPT

ChatGPT Business, Enterprise and Edu, on the web.

1. Open [Plugins](https://chatgpt.com/plugins), choose **+**, then **Add custom MCP server**.
2. Name it \`waba\`, paste \`${mcp}\` and choose OAuth.
3. Choose **Create as a plugin** and sign in with your email. Type **@waba** in a chat to use it.

### Codex

\`\`\`
codex mcp add waba --url ${mcp}
codex mcp login waba
\`\`\`

### Grok

1. Open [Connectors](https://grok.com/connectors), choose **New Connector**, then **Custom**.
2. Paste \`${mcp}\` and sign in with your email.

On the xAI API, pass an API key from this service (see **Any agent** below):

\`\`\`
{"type": "mcp", "server_label": "waba", "server_url": "${mcp}", "authorization": "Bearer wk_live_..."}
\`\`\`

### Any agent

No browser? Sign up over MCP at \`${signup}\` with the tools \`account_signup\` and \`account_verify\`. You get an API key; send it as \`Authorization: Bearer wk_live_...\` to \`${mcp}\`.

## For agents

Copy this into your agent:

\`\`\`
Use the waba.cloud MCP server at ${mcp} to run WhatsApp Business for me.
If you can't open a browser for sign-in, sign up at ${signup}
(account_signup, then account_verify with the code I read from my email) and use the API key.
Then call account_get and follow its "next" field. To connect a number, call onboarding_start
and give me the link; I will log into Facebook myself.
\`\`\`

## What it does

- Connect numbers through Meta's Embedded Signup: Cloud API, or Coexistence with the WhatsApp Business app.
- Numbers: status, quality, messaging limits, business profile.
- Templates: checked against Meta's common rejection reasons, then submitted and tracked.
- Messages: text, templates, media, interactive. Meta's rules are enforced so a number doesn't get banned.
- Webhooks: every event stored, signed and delivered to your endpoints, with retries and replay.

Customers own their WhatsApp accounts and pay Meta directly. This service is free.

## Open source

Code, self-hosting and the plugin: [${REPO.replace("https://", "")}](${REPO}). Apache-2.0.

## Contact

[support@waba.cloud](mailto:support@waba.cloud) · [Privacy](/privacy) · [Terms](/terms)

Run by Periskope. WhatsApp and Meta are trademarks of Meta Platforms, Inc. waba.cloud is not affiliated with Meta.
`;
}

export function privacyMarkdown() {
  return `# Privacy

Last updated 1 December 2026.

waba.cloud is run by Periskope. This page says what we collect when you or your AI agent use the service, and what we do with it.

## What we collect

- **Account:** your email address and company name.
- **WhatsApp Business:** the access token Meta issues when you connect a number, your WhatsApp Business Account and phone number details, and templates.
- **Messages:** messages you send and receive through the service, their delivery status, and contacts' WhatsApp IDs, profile names and opt-in or opt-out records.
- **Events and webhooks:** the events Meta sends us, and the payloads and results of deliveries to your webhook endpoints.
- **Operational data:** IP addresses for rate limiting, and an audit log of actions on your account.

## How we use it

Only to run the service: to sign you in, connect your numbers, send and receive your messages, deliver your webhooks, enforce limits that keep numbers in good standing with Meta, and help when you contact support. We don't sell data, use it for advertising, or train AI models on it.

## Where it goes

- **Meta** receives what WhatsApp needs to deliver your messages.
- **Google Cloud** hosts the service and its database in India (asia-south1). **Google Workspace** sends our emails.
- **Your webhook endpoints** receive your events.

Access tokens, PINs and webhook secrets are encrypted at rest.

## Keeping and deleting

We keep data while your account is active. To delete your account and its data, email [support@waba.cloud](mailto:support@waba.cloud). Messages already delivered stay on recipients' phones and with Meta under Meta's own terms.

## Contact

[support@waba.cloud](mailto:support@waba.cloud)
`;
}

export function termsMarkdown() {
  return `# Terms

Last updated 1 December 2026.

These terms cover the hosted service at waba.cloud, run by Periskope. The code is open source under Apache-2.0; these terms apply to our hosted service, not to copies you run yourself.

## Using the service

- You're responsible for what you and your AI agent do through your account.
- You must follow WhatsApp's [Business Messaging Policy](https://business.whatsapp.com/policy) and [Commerce Policy](https://business.whatsapp.com/policy#commerce-policy), and the laws that apply to you.
- Only message people who agreed to hear from you. No spam, bought lists or misleading content.
- You own your WhatsApp Business accounts and pay Meta for messages directly.

## Limits and suspension

The service has sending limits, and restricts accounts automatically when recipients block, fail or opt out at high rates. We may restrict or suspend any account that puts recipients, other customers or the service at risk.

## No warranty

The service is free and provided as is, without warranties. We aren't liable for indirect losses, lost messages or Meta's decisions about your accounts, to the extent the law allows.

## Changes

We may change these terms or the service. We'll update the date above, and email you about significant changes.

## Contact

[support@waba.cloud](mailto:support@waba.cloud)
`;
}

// ───────────────────────────── Rendering ─────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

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
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,3} |```|\d+\. |- )/.test(lines[i]!)) para.push(lines[i++]!);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  closeList();
  return out.join("\n");
}

function page(cfg: Config, title: string, md: string, mdPath: string, home: boolean) {
  const mcp = mcpUrl(cfg);
  const buttons = home
    ? `<nav class="connect" aria-label="Connect">
<a class="btn" href="#claude">[ Claude ]</a><a class="btn" href="#chatgpt">[ ChatGPT ]</a><a class="btn" href="#grok">[ Grok ]</a><a class="btn" href="#claude-code">[ Claude Code ]</a><a class="btn" href="#codex">[ Codex ]</a>
<button class="btn primary" type="button" data-copy="agent">[ copy instructions for your agent ]</button>
<button class="btn" type="button" data-copy="url">[ copy MCP URL ]</button>
</nav><p class="status" role="status" aria-live="polite"></p>`
    : `<p><a href="/">← waba.cloud</a></p>`;
  const agentText = /```\n(Use the waba\.cloud[\s\S]*?)```/.exec(md)?.[1]?.trim() ?? mcp;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="WhatsApp Business for AI agents. Free and open source. Connect Claude, ChatGPT, Grok or any MCP agent.">
<link rel="alternate" type="text/markdown" href="${mdPath}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Doto:wght@700;900&family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#f4f3ee;--ink:#151515;--muted:#5c5c55;--line:#c9c7bd;--accent:#0a7d45;--code:#e9e7df}
@media (prefers-color-scheme:dark){:root{--bg:#0d0e0c;--ink:#e6e6df;--muted:#9a9a90;--line:#33352f;--accent:#3ddc84;--code:#171915}}
*{box-sizing:border-box}html{background:var(--bg)}
body{margin:0 auto;max-width:760px;padding:40px 16px 80px;background:var(--bg);color:var(--ink);font:15px/1.65 "IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
h1{font-family:Doto,"IBM Plex Mono",monospace;font-weight:900;font-size:clamp(40px,11vw,72px);line-height:1;letter-spacing:.02em;margin:0 0 20px}
h2{font-family:Doto,"IBM Plex Mono",monospace;font-weight:900;font-size:26px;margin:44px 0 8px;padding-top:12px;border-top:1px dashed var(--line)}
h2::before{content:"## ";color:var(--muted)}h3{font-size:15px;margin:26px 0 4px}h3::before{content:"### ";color:var(--muted)}
p,li{margin:0 0 10px}ul,ol{padding-left:22px}a{color:var(--ink);text-decoration-color:var(--accent);text-underline-offset:3px}a:hover{color:var(--accent)}
code{background:var(--code);padding:1px 5px;border-radius:3px;word-break:break-all}
.code{position:relative;margin:10px 0 16px}.code pre{background:var(--code);border:1px solid var(--line);padding:14px 16px;margin:0;overflow-x:auto;white-space:pre-wrap;word-break:break-word;font:inherit;font-size:13.5px}
.copy{position:absolute;top:6px;right:6px;background:var(--bg);color:var(--muted);border:1px solid var(--line);font:inherit;font-size:12px;padding:2px 6px;cursor:pointer}.copy:hover{color:var(--accent)}
.connect{display:flex;flex-wrap:wrap;gap:8px 14px;margin:24px 0 6px}
.btn{font:inherit;font-weight:600;background:none;border:0;padding:4px 0;color:var(--ink);cursor:pointer;text-decoration:none}.btn:hover{color:var(--accent)}
.btn.primary{color:var(--accent)}.status{min-height:1.6em;color:var(--accent);font-size:13px}
strong{font-weight:600}
</style></head><body>
<main>${home ? renderMarkdown(md).replace("</h1>", `</h1>\n${buttons}`) : buttons + renderMarkdown(md)}</main>
<script>
const st=document.querySelector('.status');
const say=(t)=>{if(st){st.textContent=t;setTimeout(()=>{st.textContent=''},2500)}};
async function copy(t,b){try{await navigator.clipboard.writeText(t);if(b){const o=b.textContent;b.textContent='[copied]';setTimeout(()=>{b.textContent=o},1500)}say('copied');}catch{say('copy failed: select and copy manually')}}
const texts={agent:${JSON.stringify(agentText)},url:${JSON.stringify(mcp)}};
document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',()=>copy(texts[b.dataset.copy],b)));
document.querySelectorAll('.code .copy').forEach(b=>b.addEventListener('click',()=>copy(b.previousElementSibling.textContent,b)));
</script></body></html>`;
}

function wantsMarkdown(req: Request) {
  if (req.query.format === "md") return true;
  return req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html" && !!req.get("accept");
}

export function mountSite(app: Express, cfg: Config) {
  const pages: Record<string, { title: string; md: () => string }> = {
    "/": { title: "waba.cloud: WhatsApp Business for AI agents", md: () => homeMarkdown(cfg) },
    "/privacy": { title: "Privacy · waba.cloud", md: privacyMarkdown },
    "/terms": { title: "Terms · waba.cloud", md: termsMarkdown },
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
      res.type("html").send(page(cfg, p.title, p.md(), mdPath, path === "/"));
    });
    app.get(mdPath, (_req, res) => sendMd(res, p.md()));
  }
  app.get("/llms.txt", (_req, res) => sendMd(res, homeMarkdown(cfg)));
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });
}
