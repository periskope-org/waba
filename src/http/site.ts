/**
 * waba.cloud: the whole website. People get a simple landing page (connect buttons with each app's
 * logo, a short feature list) plus Privacy and Terms. Agents get the same content as markdown
 * (Accept: text/markdown, /index.md, /llms.txt).
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { mcpUrl } from "../config.js";
import { LOGOS } from "./logos.js";

const REPO = "https://github.com/periskope-org/waba";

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

export function agentInstructions(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `Use the waba.cloud MCP server at ${mcp} to run WhatsApp Business for me.
If you can't open a browser to sign in, sign up at ${signup} (account_signup, then account_verify with the code I read from my email) and use the API key it returns.
Then call account_get and follow its "next" field. To connect a number, call onboarding_start and give me the link; I'll log into Facebook myself.`;
}

export function homeMarkdown(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const signup = new URL("/mcp/signup", cfg.PUBLIC_URL).href;
  return `# waba.cloud

WhatsApp Business for AI agents. Free and open source. No dashboard: your agent signs up, connects a number (new, or keep the WhatsApp Business app), manages templates, sends messages and receives webhooks.

MCP server: \`${mcp}\`

## Connect

${CLIENTS.map((c) => `- **${c.name}:** ${c.line} \`${c.copy(mcp)}\`${c.note ? ` (${c.note})` : ""}`).join("\n")}
- **Plugin with skills (Claude Code):** \`/plugin install waba --marketplace periskope-org/waba\`
- **xAI API:** \`{"type":"mcp","server_label":"waba","server_url":"${mcp}","authorization":"Bearer wk_live_..."}\`
- **No browser:** sign up over MCP at \`${signup}\` (\`account_signup\`, then \`account_verify\`), then send the API key as \`Authorization: Bearer wk_live_...\`.

## Instructions for an agent

\`\`\`
${agentInstructions(cfg)}
\`\`\`

## Links

- Code: ${REPO} (Apache-2.0)
- Support: support@waba.cloud
- Privacy: ${new URL("/privacy", cfg.PUBLIC_URL).href}
- Terms: ${new URL("/terms", cfg.PUBLIC_URL).href}

Run by Periskope. WhatsApp and Meta are trademarks of Meta Platforms, Inc. Not affiliated with Meta.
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

// ───────────────────────────── Pages ─────────────────────────────

const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">`;

const BASE_CSS = `
:root{--bg:#fff;--bg2:#fafafa;--ink:#0a0a0a;--ink2:#525252;--muted:#8a8a8a;--line:#ebebeb;--line2:#d9d9d9;--btn:#0a0a0a;--btn-ink:#fff;--ok:#16a34a;--glow:rgba(0,0,0,.035)}
@media (prefers-color-scheme:dark){:root{--bg:#000;--bg2:#0a0a0a;--ink:#ededed;--ink2:#a1a1a1;--muted:#6b6b6b;--line:#1f1f1f;--line2:#2e2e2e;--btn:#ededed;--btn-ink:#000;--ok:#4ade80;--glow:rgba(255,255,255,.06)}}
*{box-sizing:border-box}html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
button{font:inherit;color:inherit;cursor:pointer}
code,pre{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:8px}
.wrap{max-width:1040px;margin:0 auto;padding:0 24px}
nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 80%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
nav .wrap{display:flex;align-items:center;gap:24px;height:60px}
.brand{font-weight:600;letter-spacing:-.01em;font-size:16px}
nav .links{display:flex;gap:20px;margin-left:auto;font-size:14px;color:var(--ink2)}nav .links a:hover{color:var(--ink)}
footer{border-top:1px solid var(--line);margin-top:96px}
footer .wrap{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;padding-top:32px;padding-bottom:40px;font-size:13px;color:var(--muted)}
footer .links{display:flex;flex-wrap:wrap;gap:8px 20px}footer a:hover{color:var(--ink)}
footer .legal{flex-basis:100%;font-size:12px}
@media (max-width:640px){.wrap{padding:0 16px}nav .links a.hide-sm{display:none}}`;

const nav = () => `<nav><div class="wrap"><a class="brand" href="/">waba.cloud</a><div class="links"><a class="hide-sm" href="/#connect">Connect</a><a class="hide-sm" href="/#features">Features</a><a href="${REPO}">GitHub</a></div></div></nav>`;
const footer = () => `<footer><div class="wrap"><span>waba.cloud · by Periskope</span><div class="links"><a href="${REPO}">GitHub</a><a href="mailto:support@waba.cloud">support@waba.cloud</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/llms.txt">llms.txt</a></div><div class="legal">WhatsApp and Meta are trademarks of Meta Platforms, Inc. waba.cloud is not affiliated with Meta.</div></div></footer>`;

const FEATURES: [string, string][] = [
  ["Sign up from chat", "Your agent creates the account with an email code. No dashboard, no forms."],
  ["Connect a number", "A new number on the Cloud API, or keep using the WhatsApp Business app with Coexistence."],
  ["Templates", "Draft, submit and track approval of message templates."],
  ["Messages", "Send text, media and templates. Opt-ins and the 24-hour window are checked for you."],
  ["Webhooks", "Every event is stored and delivered to your endpoint, signed and retried."],
  ["Open source", "Apache-2.0. Use the hosted service for free, or run it yourself."],
];

function homePage(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const data = CLIENTS.map((c) => ({ id: c.id, copy: c.copy(mcp) }));
  const tab = (c: Client, i: number) =>
    `<button type="button" role="tab" id="t-${c.id}" aria-controls="p-${c.id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}"><span class="logo">${LOGOS[c.logo]}</span>${esc(c.name)}</button>`;
  const panel = (c: Client, i: number) => `<div class="pane" role="tabpanel" id="p-${c.id}" aria-labelledby="t-${c.id}"${i === 0 ? "" : " hidden"}>
<ol>${c.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
<div class="copy"><code>${esc(c.copy(mcp))}</code><button type="button" data-copy="${c.id}">Copy</button></div>
${c.open || c.note ? `<div class="meta">${c.note ? `<span>${esc(c.note)}</span>` : "<span></span>"}${c.open ? `<a href="${c.open.href}" target="_blank" rel="noopener">${esc(c.open.label)} →</a>` : ""}</div>` : ""}
</div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>waba.cloud · WhatsApp Business for AI agents</title>
<meta name="description" content="Connect Claude, ChatGPT or Grok to WhatsApp Business. Free and open source.">
<link rel="alternate" type="text/markdown" href="/index.md">
${FONTS}
<style>${BASE_CSS}
.hero{position:relative;text-align:center;padding:112px 0 72px;overflow:hidden}
.hero::before{content:"";position:absolute;inset:0;background-image:linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);background-size:56px 56px;mask-image:radial-gradient(ellipse 60% 70% at 50% 0%,#000 30%,transparent 75%);-webkit-mask-image:radial-gradient(ellipse 60% 70% at 50% 0%,#000 30%,transparent 75%);opacity:.7;pointer-events:none}
.hero>*{position:relative}
.pill{display:inline-flex;gap:8px;align-items:center;font-size:13px;color:var(--ink2);border:1px solid var(--line2);border-radius:999px;padding:4px 12px;background:var(--bg)}
.pill i{width:6px;height:6px;border-radius:50%;background:var(--ok)}
h1{font-size:clamp(40px,7vw,68px);line-height:1.04;letter-spacing:-.035em;font-weight:600;margin:24px auto 20px;max-width:14ch}
.sub{font-size:18px;color:var(--ink2);max-width:560px;margin:0 auto 36px}
.ctas{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
.btn{display:inline-flex;align-items:center;gap:10px;height:44px;padding:0 18px;border-radius:10px;font-weight:500;font-size:15px;border:1px solid var(--line2);background:var(--bg);transition:background .15s,border-color .15s}
.btn:hover{border-color:var(--ink2)}
.btn.primary{background:var(--btn);color:var(--btn-ink);border-color:var(--btn)}.btn.primary:hover{opacity:.9}
.btn svg,.logo svg{width:18px;height:18px;display:block;flex:none}
.url{display:inline-flex;align-items:center;gap:12px;margin-top:28px;font-size:13px;color:var(--muted)}
.url code{color:var(--ink2)}
.url button{background:none;border:0;color:var(--muted);font-size:13px;padding:0;text-decoration:underline;text-underline-offset:3px}.url button:hover{color:var(--ink)}
section{padding:72px 0 0}
h2{font-size:32px;letter-spacing:-.025em;font-weight:600;margin:0 0 8px}
.lead{color:var(--ink2);margin:0 0 32px}
.card{border:1px solid var(--line);border-radius:16px;background:var(--bg2);overflow:hidden}
[role=tablist]{display:flex;gap:4px;padding:8px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
[role=tab]{display:inline-flex;align-items:center;gap:8px;white-space:nowrap;background:none;border:1px solid transparent;border-radius:8px;padding:8px 14px;color:var(--ink2);font-size:14px;font-weight:500}
[role=tab]:hover{color:var(--ink)}
[role=tab][aria-selected=true]{background:var(--bg);border-color:var(--line2);color:var(--ink)}
.pane{padding:28px}
.pane ol{margin:0 0 20px;padding-left:20px;color:var(--ink2)}.pane li{margin:4px 0}.pane li strong{color:var(--ink);font-weight:500}
.copy{display:flex;align-items:center;gap:12px;border:1px solid var(--line2);border-radius:10px;background:var(--bg);padding:10px 10px 10px 16px}
.copy code{flex:1;font-size:14px;overflow-x:auto;white-space:nowrap;scrollbar-width:none}
.copy button{flex:none;border:1px solid var(--line2);background:var(--bg2);border-radius:7px;padding:5px 12px;font-size:13px;font-weight:500}.copy button:hover{border-color:var(--ink2)}
.meta{display:flex;justify-content:space-between;gap:16px;margin-top:14px;font-size:13px;color:var(--muted)}.meta a{color:var(--ink);font-weight:500}.meta a:hover{text-decoration:underline;text-underline-offset:3px}
.agent{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;margin-top:16px;padding:20px 28px;border:1px solid var(--line);border-radius:16px}
.agent p{margin:0;color:var(--ink2)}.agent strong{color:var(--ink);font-weight:500}
.grid{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--line);border-radius:16px;overflow:hidden}
.grid div{padding:28px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.grid div:nth-child(3n){border-right:0}.grid div:nth-last-child(-n+3){border-bottom:0}
.grid h3{font-size:16px;font-weight:500;margin:0 0 6px}.grid p{margin:0;color:var(--ink2);font-size:14px}
.copied{color:var(--ok)!important}
@media (max-width:820px){.grid{grid-template-columns:1fr}.grid div{border-right:0!important;border-bottom:1px solid var(--line)!important}.grid div:last-child{border-bottom:0!important}}
@media (max-width:640px){.hero{padding:72px 0 48px}.pane{padding:20px}.agent{padding:20px}.url{flex-direction:column;gap:4px}}
</style></head><body>
${nav()}
<main class="wrap">
<div class="hero">
<span class="pill"><i></i>Free and open source</span>
<h1>WhatsApp Business for AI agents</h1>
<p class="sub">Connect Claude, ChatGPT or Grok. Your agent signs up, connects a number, sends messages and receives webhooks.</p>
<div class="ctas">
<a class="btn primary" href="#connect" data-tab="claude">${LOGOS.claude}Add to Claude</a>
<a class="btn" href="#connect" data-tab="chatgpt">${LOGOS.openai}Add to ChatGPT</a>
<a class="btn" href="#connect" data-tab="grok">${LOGOS.grok}Add to Grok</a>
</div>
<div class="url"><span>MCP server <code>${esc(mcp)}</code></span><button type="button" data-copy="url">Copy URL</button></div>
</div>

<section id="connect">
<h2>Connect in a minute</h2>
<p class="lead">Add waba.cloud to your AI app, sign in with your email, and ask it to connect your number.</p>
<div class="card"><div role="tablist" aria-label="AI app">${CLIENTS.map(tab).join("")}</div>${CLIENTS.map(panel).join("")}</div>
<div class="agent"><p><strong>Using another agent?</strong> Give it these instructions and it will set itself up.</p><button class="btn" type="button" data-copy="agent">Copy instructions</button></div>
</section>

<section id="features">
<h2>Everything happens in the chat</h2>
<p class="lead">There is no dashboard. Ask your agent and it does the work.</p>
<div class="grid">${FEATURES.map(([h, p]) => `<div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("")}</div>
</section>
</main>
${footer()}
<script>
const COPY=${JSON.stringify(Object.fromEntries([...data.map((d) => [d.id, d.copy]), ["url", mcp], ["agent", agentInstructions(cfg)]])).replace(/</g, "\\u003c")};
document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',async()=>{const label=b.textContent;try{await navigator.clipboard.writeText(COPY[b.dataset.copy]);b.textContent='Copied';b.classList.add('copied')}catch{b.textContent='Select and copy'}setTimeout(()=>{b.textContent=label;b.classList.remove('copied')},1500)}));
const tabs=[...document.querySelectorAll('[role=tab]')];
function select(id,focus){tabs.forEach(t=>{const on=t.id==='t-'+id;t.setAttribute('aria-selected',on);t.tabIndex=on?0:-1;document.getElementById(t.getAttribute('aria-controls')).hidden=!on;if(on&&focus)t.focus()})}
tabs.forEach((t,i)=>{t.onclick=()=>select(t.id.slice(2));t.onkeydown=e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d)select(tabs[(i+d+tabs.length)%tabs.length].id.slice(2),true)}});
document.querySelectorAll('[data-tab]').forEach(a=>a.addEventListener('click',()=>select(a.dataset.tab)));
</script></body></html>`;
}

function docPage(title: string, md: string, mdPath: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="alternate" type="text/markdown" href="${mdPath}">
${FONTS}
<style>${BASE_CSS}
article{max-width:680px;margin:0 auto;padding:72px 0 0}
article h1{font-size:40px;letter-spacing:-.03em;font-weight:600;margin:0 0 8px}
article h1+p{color:var(--muted);font-size:14px;margin-bottom:32px}
article h2{font-size:20px;letter-spacing:-.01em;font-weight:600;margin:40px 0 12px}
article p,article li{color:var(--ink2);margin:0 0 12px}article ul{padding-left:20px}
article strong{color:var(--ink);font-weight:500}
article a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
article code{font-size:.9em;background:var(--bg2);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
</style></head><body>
${nav()}
<main class="wrap"><article>${renderMarkdown(md)}</article></main>
${footer()}
</body></html>`;
}

function wantsMarkdown(req: Request) {
  if (req.query.format === "md") return true;
  return req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html" && !!req.get("accept");
}

export function mountSite(app: Express, cfg: Config) {
  const pages: Record<string, { title: string; md: () => string }> = {
    "/": { title: "waba.cloud", md: () => homeMarkdown(cfg) },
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
      res.type("html").send(path === "/" ? homePage(cfg) : docPage(p.title, p.md(), mdPath));
    });
    app.get(mdPath, (_req, res) => sendMd(res, p.md()));
  }
  app.get("/llms.txt", (_req, res) => sendMd(res, homeMarkdown(cfg)));
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });
}
