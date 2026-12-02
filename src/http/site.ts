/**
 * waba.cloud: the whole website. People get a simple landing page (connect buttons with each app's
 * logo, a short feature list) plus Privacy and Terms. Agents get the same content as markdown
 * (Accept: text/markdown, /index.md, /llms.txt).
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { mcpUrl } from "../config.js";
import { LOGOS } from "./logos.js";
import { GLOBE_DATA } from "./globe-data.js";
import { gzipSync } from "node:zlib";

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

/** The one-prompt setup: people paste SETUP_PROMPT into their AI, which reads /setup.md and walks them through. */
/** The website origin: PUBLIC_URL without a leading "mcp." (both hosts serve the same app). */
const siteUrl = (cfg: Config, path: string) => { const u = new URL(path, cfg.PUBLIC_URL); u.hostname = u.hostname.replace(/^mcp\./, ""); return u.href; };
export const setupPrompt = (cfg: Config) => `Read ${siteUrl(cfg, "/setup.md")} and help me set up WhatsApp with waba.cloud.`;

export function loginMarkdown(cfg: Config) {
  return `# Log in

waba.cloud has no dashboard. You log in from your AI app with a code sent to your email.

## Already set up

1. Open the AI app where you added waba.cloud (Claude, ChatGPT, Grok, Claude Code, Codex or Cursor).
2. Ask: **"Show my waba.cloud account."**
3. If it asks you to sign in, enter your email, then the 6-digit code we send you.

That's it. From there, ask for anything: send a message, create a template, check what was delivered.

## New to waba.cloud

Follow the [setup guide](${siteUrl(cfg, "/setup")}), or paste this into ChatGPT, Claude or Grok:

> ${setupPrompt(cfg)}

## Trouble logging in

Email support@waba.cloud from the address on your account.
`;
}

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
- **No way to add an MCP server:** use the signup server at \`${signup}\` (call \`account_signup\`, then \`account_verify\` with the code from the person's email). It returns an API key; send it as \`Authorization: Bearer wk_live_...\` to \`${mcp}\`.

In a chat app (Claude, ChatGPT, Grok) you cannot add the connector yourself: give the person the exact clicks above and the URL, and wait until they say it's connected. A terminal agent can run the command, then the person may need to restart or reload it.

Sign-in is by email code. There is no password and no dashboard.

## 2. Check the account

Call \`account_get\`. It returns the account, its limits and a \`next\` field. Always follow \`next\`.

## 3. Connect a WhatsApp number

Ask the person which they want:

- **cloud_api:** a number that is not on WhatsApp today, used only through the API.
- **coexistence:** keep using the WhatsApp Business app on their phone and add the API on the same number. Chats stay in the app.

Call \`onboarding_start\` with that mode and give the person the link it returns. They log in to Facebook and pick or create a WhatsApp Business Account there. Never ask for their Facebook password. Then poll \`onboarding_status\` until it is complete.

## 4. Send a first message

- Inside 24 hours of the customer's last message you can send free-form messages: \`message_send\` with \`{"type":"text","text":"..."}\`.
- Otherwise send an approved template. Use \`template_list\`, or create one with \`template_validate\` then \`template_create\`, and wait for \`template.status_updated\` to say APPROVED.
- Marketing templates need a recorded opt-in: \`contact_record_opt_in\`.
- Always pass \`idempotency_key\` so a retry never sends twice.

## 5. Receive replies

Either poll \`events_poll\` with its cursor, or register an HTTPS endpoint with \`webhook_create\`. Webhooks are signed with Standard Webhooks (\`webhook-id\`, \`webhook-timestamp\`, \`webhook-signature\`), retried with backoff, and can be replayed. \`webhook_event_types\` lists every event.

## Rules that keep numbers healthy

- New accounts have daily limits; \`account_get\` shows them and current usage.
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

WhatsApp Cloud API for developers and their AI agents. Free to use, open source, no dashboard. Your agent signs up, connects a number (new, or keep the WhatsApp Business app), manages templates, sends messages and receives webhooks.

MCP server: \`${mcp}\`

## Connect

${CLIENTS.map((c) => `- **${c.name}:** ${c.line} \`${c.copy(mcp)}\`${c.note ? ` (${c.note})` : ""}`).join("\n")}
- **Plugin with skills (Claude Code):** \`/plugin install waba --marketplace periskope-org/waba\`
- **xAI API:** \`{"type":"mcp","server_label":"waba","server_url":"${mcp}","authorization":"Bearer wk_live_..."}\`
- **No browser:** sign up over MCP at \`${signup}\` (\`account_signup\`, then \`account_verify\`), then send the API key as \`Authorization: Bearer wk_live_...\`.

## Full setup guide

Step-by-step instructions for an AI assistant: ${siteUrl(cfg, "/setup.md")}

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
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">`;

const SALES = "mailto:support@waba.cloud?subject=waba.cloud%20Enterprise";

const FAQ: [string, string][] = [
  ["Is waba.cloud really free?", "Yes. waba.cloud doesn't charge for anything. Meta bills WhatsApp's own conversation fees, such as marketing and utility template messages, directly to your WhatsApp Business Account. Replies within 24 hours of a customer message are free from Meta too."],
  ["Do I need a Meta developer account?", "No. Your AI opens a Meta sign-up link for you. You log in with Facebook, pick or create a business and verify your number. waba.cloud handles the app, tokens and webhooks."],
  ["Can I keep using the WhatsApp Business app on my number?", "Yes. With Coexistence, your existing WhatsApp Business app number also works through the API. Chats stay on your phone and the API sees new messages too. Or use a fresh number on the Cloud API alone."],
  ["Which AI apps work with it?", "Any app that supports MCP connectors: Claude, ChatGPT, Grok, Claude Code, Codex, Cursor and VS Code. Without MCP, your code can call the same API over HTTP and receive signed webhooks."],
  ["How do I log in? Where is the dashboard?", "There isn't one. You log in from your AI app with a code sent to your email, then ask it what you need: send a message, create a template, check delivery. <a href=\"/login\">How to log in</a>."],
  ["Will my number get banned?", "Built-in guardrails help prevent it: opt-in records, template checks before you submit, rate limits and quality monitoring that slows sending when your number's quality drops. You still need to follow WhatsApp's Business Messaging Policy."],
  ["Can I host it myself?", `Yes. waba.cloud is open source under Apache-2.0. The <a href="${REPO}">GitHub repo</a> has everything you need to run it on your own infrastructure.`],
  ["What does Enterprise include?", `Uptime and support SLAs, our SOC 2 and ISO 27001 reports, help with your security questionnaires and a dedicated WhatsApp group with our team. <a href="${SALES}">Contact sales</a>.`],
];

/** The mark: WhatsApp's speech-bubble ring with the handset swapped for a cloud, the way WhatsApp Business swaps it for a "B". */
const MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5BF08F"/><stop offset="1" stop-color="#14A048"/></linearGradient></defs>
<rect width="32" height="32" rx="9" fill="url(#wg)"/>
<path d="M9.9 22.78A9.5 9.5 0 1 1 13.54 24.68L7.3 26.5Z" fill="none" stroke="#fff" stroke-width="2.3" stroke-linejoin="round"/>
<path d="M12.1 19.1h7.9a2.55 2.55 0 0 0 .25-5.09 3.45 3.45 0 0 0-6.55-.95 2.75 2.75 0 0 0-1.6 6.04z" fill="#fff"/></svg>`;

const BASE_CSS = `
:root{color-scheme:dark;--bg:#000;--bg1:#0a0a0a;--bg2:#111;--ink:#ededed;--ink2:#a1a1a1;--muted:#707070;--line:#1a1a1a;--line2:#262626;--green:#25d366;--green2:#7ef0a8}
*{box-sizing:border-box}html{background:var(--bg);scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}button{font:inherit;color:inherit;cursor:pointer}
code,pre{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:8px}
.wrap{max-width:1160px;margin:0 auto;padding:0 28px}
nav{position:sticky;top:0;z-index:20;background:rgba(0,0,0,.65);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid transparent;transition:border-color .2s}
nav.scrolled{border-color:var(--line)}
nav .wrap{display:flex;align-items:center;height:64px;gap:28px}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:16px;letter-spacing:-.02em}
.brand .mark{width:28px;height:28px;filter:drop-shadow(0 0 14px #25d36640)}
nav .mid{display:flex;gap:26px;font-size:14px;color:var(--ink2);margin:0 auto}nav .mid a:hover{color:var(--ink)}
nav .right{display:flex;gap:8px;align-items:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;height:38px;padding:0 16px;border-radius:10px;font-weight:500;font-size:14px;white-space:nowrap;border:1px solid var(--line2);background:linear-gradient(#ffffff0d,#ffffff05);transition:border-color .15s,background .15s,transform .15s}
.btn:hover{border-color:#3d3d3d;background:#ffffff12}
.btn.light{background:var(--ink);color:#000;border-color:var(--ink)}.btn.light:hover{background:#fff}
.btn.ghost{border-color:transparent;background:none;color:var(--ink2)}.btn.ghost:hover{color:var(--ink)}
.btn.lg{height:46px;padding:0 22px;font-size:15px;border-radius:12px}
.btn svg{width:18px;height:18px;flex:none}
footer{border-top:1px solid var(--line);margin-top:140px}
footer .wrap{display:grid;grid-template-columns:1.6fr repeat(3,1fr);gap:32px;padding-top:48px;padding-bottom:48px;font-size:14px}
footer h4{margin:0 0 14px;font-size:13px;font-weight:500;color:var(--ink)}footer .col a{display:block;color:var(--muted);margin:0 0 10px}footer .col a:hover{color:var(--ink)}
footer p{color:var(--muted);margin:14px 0 0;font-size:13px;max-width:280px}
footer .legal{grid-column:1/-1;border-top:1px solid var(--line);padding-top:24px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
@media (max-width:860px){nav .mid{display:none}nav .right{margin-left:auto}footer .wrap{grid-template-columns:1fr 1fr}}
@media (max-width:560px){.wrap{padding:0 16px}nav .right{gap:0}}`;

const nav = () => `<nav id="nav"><div class="wrap">
<a class="brand" href="/">${MARK}waba.cloud</a>
<div class="mid"><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/#faq">FAQ</a><a href="/setup">Docs</a></div>
<div class="right"><a class="btn" href="/login">Log in</a></div>
</div></nav>`;

const footer = () => `<footer><div class="wrap">
<div><a class="brand" href="/">${MARK}waba.cloud</a><p>The open-source WhatsApp Cloud API for developers and their AI agents.</p></div>
<div class="col"><h4>Product</h4><a href="/#start">Get started</a><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/#faq">FAQ</a></div>
<div class="col"><h4>Developers</h4><a href="/setup">Setup guide</a><a href="${REPO}">GitHub</a><a href="/llms.txt">llms.txt</a><a href="${REPO}/blob/main/SECURITY.md">Security</a></div>
<div class="col"><h4>Company</h4><a href="mailto:support@waba.cloud">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
<div class="legal"><span>© 2026 Periskope. Apache-2.0.</span><span>WhatsApp and Meta are trademarks of Meta Platforms, Inc. waba.cloud is not affiliated with Meta.</span></div>
</div></footer>`;

const NAV_JS = `const n=document.getElementById('nav');const onS=()=>n.classList.toggle('scrolled',scrollY>8);addEventListener('scroll',onS,{passive:true});onS();`;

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
 const halo=ctx.createRadialGradient(cx,cy,S*.92,cx,cy,S*1.08);halo.addColorStop(0,'rgba(37,211,102,.14)');halo.addColorStop(.5,'rgba(37,211,102,.04)');halo.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=halo;ctx.fillRect(0,0,W,H);
 const body=ctx.createRadialGradient(cx-S*.4,cy-S*.45,S*.05,cx,cy,S);body.addColorStop(0,'#16201b');body.addColorStop(.7,'#070b09');body.addColorStop(1,'#030504');ctx.fillStyle=body;ctx.beginPath();ctx.arc(cx,cy,S,0,7);ctx.fill();
 const rim=ctx.createRadialGradient(cx,cy,S*.82,cx,cy,S);rim.addColorStop(0,'rgba(126,240,168,0)');rim.addColorStop(1,'rgba(126,240,168,.18)');ctx.fillStyle=rim;ctx.beginPath();ctx.arc(cx,cy,S,0,7);ctx.fill();
 // dots
 const ds=Math.max(1.3,S/165);let best=-1,bd=144;
 for(let i=0;i<N;i++){const q=proj([P[3*i],P[3*i+1],P[3*i+2]]);scr[3*i]=q[0];scr[3*i+1]=q[1];scr[3*i+2]=q[2];if(q[2]<=0)continue;
  if(mouse&&!drag){const dx=q[0]-mouse[0],dy=q[1]-mouse[1],dd=dx*dx+dy*dy;if(dd<bd){bd=dd;best=i}}
  const c=CI[i];const hot=c===hover;const heat=Math.min(1,Math.log10(rate[c]+1)/3.7);
  ctx.fillStyle=hot?'rgba(126,240,168,'+(.55+.45*q[2]).toFixed(3)+')':'rgba('+Math.round(190-60*heat)+','+Math.round(205+35*heat)+','+Math.round(200-40*heat)+','+((.14+.5*q[2])*(.55+.45*heat)).toFixed(3)+')';
  const s=hot?ds*1.25:ds;ctx.fillRect(q[0]-s/2,q[1]-s/2,s,s)}
 hover=best>=0?CI[best]:-1;
 // arcs
 if(!reduce&&Math.random()<dt*.014&&arcs.length<24){let a=pick(),b=pick(),k=0;while(b===a&&k++<5)b=pick();arcs.push({a:a.p,b:b.p,to:b,t:0,sp:.004+Math.random()*.004,h:.1+Math.random()*.14})}
 for(const a of arcs){a.t+=a.sp*dt*.06;const head=Math.min(a.t,1),tail=Math.max(0,a.t-.3);ctx.beginPath();let on=false,vis=0;
  for(let s=0;s<=24;s++){const t=tail+(head-tail)*s/24,q=proj(slerp(a.a,a.b,t),1+a.h*Math.sin(Math.PI*t));if(q[2]<-.08){on=false;continue}vis++;on?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);on=true}
  if(vis){const hp=proj(slerp(a.a,a.b,head),1+a.h*Math.sin(Math.PI*head)),tp=proj(slerp(a.a,a.b,tail),1+a.h*Math.sin(Math.PI*tail)),lg=ctx.createLinearGradient(tp[0],tp[1],hp[0],hp[1]);lg.addColorStop(0,'rgba(37,211,102,0)');lg.addColorStop(1,'rgba(126,240,168,.9)');ctx.strokeStyle=lg;ctx.lineWidth=1.4;ctx.stroke();
   if(a.t<1&&hp[2]>0){ctx.fillStyle='#e6fff0';ctx.beginPath();ctx.arc(hp[0],hp[1],1.7,0,7);ctx.fill()}}
  if(a.t>=1&&!a.hit){a.hit=1;a.to.pulse=0}}
 arcs=arcs.filter(a=>a.t<1.3);
 // hubs
 for(const h of hubs){const q=proj(h.p);if(q[2]<=0)continue;h.pulse=Math.min(1,h.pulse+dt*.0008);const r=1.6+Math.sqrt(rate[h.c])/20;
  if(h.pulse<1){ctx.strokeStyle='rgba(37,211,102,'+(.6*(1-h.pulse)).toFixed(3)+')';ctx.lineWidth=1;ctx.beginPath();ctx.arc(q[0],q[1],r+h.pulse*14,0,7);ctx.stroke()}
  ctx.fillStyle='rgba(37,211,102,'+(.3+.7*q[2]).toFixed(3)+')';ctx.beginPath();ctx.arc(q[0],q[1],r,0,7);ctx.fill();ctx.fillStyle='rgba(235,255,242,'+(.4+.6*q[2]).toFixed(3)+')';ctx.beginPath();ctx.arc(q[0],q[1],r*.4,0,7);ctx.fill()}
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
  const card = (cls: string, visual: string, icon: string, title: string, text: string, href: string) => `<div class="card ${cls}"><div class="vis">${visual}</div><div class="txt"><div class="ic">${ICON(icon)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p><a class="more" href="${href}">Learn more <span>→</span></a></div></div>`;
  return `<div class="bento">
${card("c1", `<div class="marquee"><div class="track">${[...templates, ...templates].map(([n, c, b]) => `<figure><figcaption><b>${n}</b><i>${c}</i></figcaption><p>${esc(b!)}</p></figure>`).join("")}</div></div>`, `<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5"/>`, "Templates", "Draft, validate and submit templates. Meta's review comes back as an event.", "/setup#4-send-a-first-message")}
${card("c2", `<div class="feed">${events.map(([t, w, m, col]) => `<div class="ev"><span class="dotc" style="background:${col}22;color:${col}">●</span><div><b>${t}</b><small>${esc(w!)} · ${esc(m!)}</small></div><em>now</em></div>`).join("")}</div>`, `<path d="M5 12h4l2-5 3 10 2-5h3"/>`, "Every event, delivered", "Messages, receipts and template updates are stored, signed and pushed to your webhook, with retries and replay.", "/setup#5-receive-replies")}
${card("c3", `<div class="beams"><svg class="lines" viewBox="0 0 400 190" preserveAspectRatio="none">${[24, 71, 118, 165].map((y, i) => `<path d="M90 ${y} C 170 ${y}, 170 95, 200 95" class="ln"/><path d="M90 ${y} C 170 ${y}, 170 95, 200 95" class="pulse" style="animation-delay:${i * 0.6}s"/>`).join("")}<path d="M200 95 C 250 95, 260 95, 310 95" class="ln"/><path d="M200 95 C 250 95, 260 95, 310 95" class="pulse" style="animation-delay:.3s"/></svg>
<div class="apps">${apps.map(([n, l]) => `<span title="${n}">${l}</span>`).join("")}</div><div class="hub">${MARK}</div><div class="phone">${ICON(`<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>`)}</div></div>`, `<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>`, "Made for agents", "One remote MCP server with OAuth. Claude, ChatGPT, Grok, Claude Code and Codex connect in a step.", "/setup#1-connect-the-mcp-server")}
${card("c4", `<div class="coex"><div class="row"><span>${ICON(`<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>`)}</span><b>WhatsApp Business app</b><i class="sw on"></i></div><div class="row"><span>${ICON(`<path d="M8 6 3 12l5 6M16 6l5 6-5 6"/>`)}</span><b>API via waba.cloud</b><i class="sw on"></i></div><small>Same number · chats stay on your phone</small></div>`, `<path d="M4 7h16M4 12h10M4 17h7"/>`, "Keep your number", "Coexistence adds the API to the number you already use in the WhatsApp Business app.", "/setup#3-connect-a-whatsapp-number")}
${card("c5", `<div class="gauge"><svg viewBox="0 0 120 70"><path d="M10 62a50 50 0 0 1 100 0" class="g0"/><path d="M10 62a50 50 0 0 1 100 0" class="g1"/></svg><div class="gv"><b>High</b><small>quality rating</small></div><div class="chips"><span>✓ opt-in</span><span>✓ 24h window</span><span>✓ spam signals</span></div></div>`, `<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z"/>`, "Guardrails built in", "Opt-ins, the 24-hour window and spam signals are checked before anything sends.", "/setup#rules-that-keep-numbers-healthy")}
${card("c6", `<div class="term"><div class="bar"><i></i><i></i><i></i></div><pre><span class="p">$</span> git clone github.com/periskope-org/waba
<span class="p">$</span> docker compose up
<span class="ok">✓</span> waba ready on :8080
<span class="ok">✓</span> Apache-2.0 · no lock-in</pre></div>`, `<path d="M9 18c-4 1-4-2-6-2m12 4v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>`, "Open source", "Use the hosted service for free, or run the same code on your own cloud.", REPO)}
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
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>waba.cloud · WhatsApp Cloud API for developers</title>
<meta name="description" content="Send and receive WhatsApp messages from your code or your AI agent. Free to use.">
<meta name="theme-color" content="#000">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK.replace('class="mark" ', 'xmlns="http://www.w3.org/2000/svg" '))}">
<link rel="alternate" type="text/markdown" href="/index.md">
<link rel="preload" href="/globe.json" as="fetch" crossorigin>
${FONTS}
<style>${BASE_CSS}
.hero{position:relative;display:grid;grid-template-columns:1.1fr 1fr;align-items:center;gap:16px;min-height:min(760px,calc(100vh - 64px));padding:20px 0 40px}
.hero::before{content:"";position:absolute;inset:-64px -50vw 0;background:radial-gradient(50% 55% at 76% 48%,#25d36612,transparent 70%);pointer-events:none;z-index:-1}
h1{font-weight:600;font-size:clamp(40px,4.8vw,66px);line-height:1.02;letter-spacing:-.045em;margin:0 0 22px;background:linear-gradient(180deg,#fff 40%,#8a8a8a);-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:18px;color:var(--ink2);max-width:430px;margin:0 0 34px;line-height:1.55}.lede b{color:var(--ink);font-weight:500}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.viz{position:relative;aspect-ratio:1/1;max-height:640px;width:100%}
#globe{position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:pan-y}
.tip{position:absolute;left:0;top:0;z-index:3;pointer-events:none;min-width:170px;padding:12px 14px;border-radius:12px;background:rgba(12,14,13,.85);border:1px solid #ffffff1a;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 16px 40px -12px #000;transition:transform .08s linear}
.tip .t1{font-size:13px;font-weight:500}.tip .t2{font:500 22px/1.2 "Geist Mono",monospace;letter-spacing:-.03em;margin-top:4px;color:var(--green2)}.tip .t2 span{font:12px Geist,sans-serif;color:var(--muted);letter-spacing:0}.tip .t3{font-size:11px;color:var(--muted);margin-top:2px}
.live{position:absolute;left:50%;bottom:2%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;white-space:nowrap;padding:8px 14px;border-radius:99px;background:rgba(12,14,13,.7);border:1px solid #ffffff14;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-size:13px;color:var(--ink2)}
.live i{width:7px;height:7px;border-radius:50%;background:var(--green);box-shadow:0 0 0 3px #25d36630;animation:blink 1.6s infinite}@keyframes blink{50%{opacity:.35}}
.live b{font:500 13px "Geist Mono",monospace;color:var(--ink);font-variant-numeric:tabular-nums}.live em{font-style:normal;color:#555;font-size:11px}
section{padding-top:140px}
h2{font-weight:600;font-size:clamp(34px,4.2vw,52px);line-height:1.05;letter-spacing:-.04em;text-align:center;margin:0 0 14px;background:linear-gradient(180deg,#fff 40%,#8f8f8f);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{text-align:center;color:var(--ink2);max-width:540px;margin:0 auto 44px;font-size:16px}
.start{max-width:760px;margin:0 auto;padding:40px;border:1px solid var(--line2);border-radius:22px;background:radial-gradient(90% 80% at 50% 0%,#25d3660f,transparent 70%),linear-gradient(#0b0b0b,#060606);text-align:center}
.opens{display:flex;flex-wrap:wrap;justify-content:center;gap:12px}
.opens .btn{height:52px;padding:0 22px;font-size:15px;border-radius:14px}
.prompt{display:flex;align-items:center;gap:12px;margin:26px auto 0;max-width:600px;text-align:left;padding:12px 12px 12px 16px;border:1px solid var(--line2);border-radius:12px;background:#050505}
.prompt code{flex:1;font-size:13px;color:var(--ink2);overflow-x:auto;white-space:nowrap;scrollbar-width:none}
.prompt button{flex:none;border:1px solid var(--line2);background:#111;border-radius:8px;padding:5px 12px;font-size:13px;font-weight:500;color:var(--ink2)}.prompt button:hover{color:var(--ink);border-color:#3d3d3d}
.alt{margin-top:18px;font-size:13px;color:var(--muted)}.alt a{color:var(--ink2);text-decoration:underline;text-decoration-color:#444;text-underline-offset:3px}.alt a:hover{color:var(--ink)}
.copied{color:var(--green2)!important;border-color:#25d36666!important}
/* bento */
.bento{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:22rem;gap:16px}
.card{position:relative;overflow:hidden;border-radius:18px;background:linear-gradient(#0c0c0c,#070707);border:1px solid var(--line2);box-shadow:inset 0 1px 0 #ffffff0a;display:flex;flex-direction:column;justify-content:flex-end;transition:border-color .25s}
.card:hover{border-color:#333}
.c1,.c4{grid-column:span 1}.c2,.c3{grid-column:span 2}.c5{grid-column:span 1}.c6{grid-column:span 2}
.vis{position:absolute;inset:0 0 120px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent);transition:transform .35s ease}
.card:hover .vis{transform:scale(1.03)}
.txt{position:relative;z-index:1;padding:22px 24px;transform:translateY(34px);transition:transform .3s ease}
.card:hover .txt{transform:none}
.ic svg{width:28px;height:28px;color:#cfcfcf;margin-bottom:10px;transition:transform .3s;transform-origin:left}.card:hover .ic svg{transform:scale(.8)}
.txt h3{margin:0 0 4px;font-size:18px;font-weight:600;letter-spacing:-.02em}.txt p{margin:0;color:var(--ink2);font-size:14px;max-width:440px}
.more{display:inline-flex;gap:6px;margin-top:10px;font-size:13px;font-weight:500;color:var(--green2);opacity:0;transition:opacity .3s}.card:hover .more{opacity:1}.more span{transition:transform .2s}.more:hover span{transform:translateX(3px)}
.marquee{position:absolute;top:22px;left:0;right:0;overflow:hidden}
.track{display:flex;gap:12px;width:max-content;animation:mq 30s linear infinite}.card:hover .track{animation-play-state:paused}@keyframes mq{to{transform:translateX(-50%)}}
.marquee figure{margin:0;width:170px;padding:12px;border-radius:12px;border:1px solid #ffffff14;background:#ffffff06;transform:rotate(-2deg);transition:transform .2s,border-color .2s}.marquee figure:nth-child(even){transform:rotate(2deg) translateY(10px)}
.marquee figure:hover{border-color:#25d36666}
.marquee figcaption{display:flex;justify-content:space-between;gap:6px;font-size:11px;margin-bottom:6px}.marquee b{font:500 11px "Geist Mono",monospace;overflow:hidden;text-overflow:ellipsis}.marquee i{font-style:normal;font-size:9px;color:var(--muted)}
.marquee p{margin:0;font-size:12px;color:var(--ink2);line-height:1.45}
.feed{position:absolute;top:18px;left:50%;transform:translateX(-50%);width:min(460px,88%);display:flex;flex-direction:column;gap:10px}
.ev{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:14px;background:#ffffff07;border:1px solid #ffffff12;animation:evin 12s infinite;opacity:0}
.ev b{display:block;font:500 12.5px "Geist Mono",monospace}.ev small{display:block;color:var(--muted);font-size:12px}.ev em{margin-left:auto;font-style:normal;font-size:11px;color:#555}
.dotc{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;font-size:10px;flex:none}
${[0, 1, 2, 3, 4, 5].map((i) => `.ev:nth-child(${i + 1}){animation-delay:${i * 1.6}s}`).join("")}
@keyframes evin{0%{opacity:0;transform:translateY(-14px) scale(.96)}6%,60%{opacity:1;transform:none}75%,100%{opacity:0;transform:translateY(6px)}}
.beams{position:absolute;inset:14px 24px 0}.beams .lines{position:absolute;inset:0;width:100%;height:190px}
.ln{fill:none;stroke:#ffffff14;stroke-width:1.5}.pulse{fill:none;stroke:url(#none);stroke:var(--green);stroke-width:2;stroke-dasharray:24 400;stroke-dashoffset:24;animation:beam 3s linear infinite;filter:drop-shadow(0 0 4px #25d366)}
@keyframes beam{to{stroke-dashoffset:-400}}
.apps{position:absolute;left:0;top:0;height:190px;display:flex;flex-direction:column;justify-content:space-around;width:22.5%}
.apps span,.hub,.phone{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#0d0d0d;border:1px solid #2a2a2a;box-shadow:0 0 20px -6px #000}
.apps span{margin-left:auto}.apps svg{width:20px;height:20px}
.hub{position:absolute;left:50%;top:95px;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:20px;background:#0a0a0a;box-shadow:0 0 40px -6px #25d36655}.hub .mark{width:40px;height:40px}
.phone{position:absolute;left:77.5%;top:95px;transform:translate(-50%,-50%)}.phone svg{width:20px;height:20px;color:var(--green2)}
.coex{position:absolute;inset:26px 22px auto;display:flex;flex-direction:column;gap:10px}
.coex .row{display:flex;align-items:center;gap:10px;padding:12px;border-radius:12px;background:#ffffff07;border:1px solid #ffffff12;font-size:13px}
.coex .row span svg{width:18px;height:18px;color:var(--green2);display:block}.coex b{font-weight:500;flex:1}
.sw{width:34px;height:20px;border-radius:99px;background:#2a2a2a;position:relative}.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .3s}
.sw.on{background:var(--green)}.sw.on::after{left:16px}
.coex small{color:var(--muted);font-size:12px;text-align:center}
.gauge{position:absolute;inset:22px 22px auto;text-align:center}.gauge svg{width:170px;display:block;margin:0 auto}
.g0{fill:none;stroke:#1f1f1f;stroke-width:9;stroke-linecap:round}.g1{fill:none;stroke:var(--green);stroke-width:9;stroke-linecap:round;stroke-dasharray:157;stroke-dashoffset:157;transition:stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)}
.in .g1{stroke-dashoffset:26}
.gv{margin-top:-34px}.gv b{display:block;font-size:20px;font-weight:600}.gv small{color:var(--muted);font-size:12px}
.chips{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:12px}.chips span{font-size:11px;padding:4px 9px;border-radius:99px;border:1px solid #25d36640;color:var(--green2);background:#25d36610}
.term{position:absolute;top:24px;left:24px;right:24px;border:1px solid #ffffff14;border-radius:12px;background:#050505;overflow:hidden}
.term .bar{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid #ffffff0d}.term .bar i{width:9px;height:9px;border-radius:50%;background:#2a2a2a}
.term pre{margin:0;padding:14px 16px;font-size:12.5px;line-height:1.8;color:#cfcfcf}.term .p{color:var(--green)}.term .ok{color:var(--green2)}
/* pricing */
.plans{display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:880px;margin:0 auto}
.plan{border:1px solid var(--line2);border-radius:20px;padding:32px;background:linear-gradient(#0b0b0b,#050505);display:flex;flex-direction:column}
.plan.hl{border-color:#25d36650;background:radial-gradient(120% 60% at 50% 0%,#25d36612,transparent 60%),linear-gradient(#0b0b0b,#050505)}
.plan h3{margin:0;font-size:14px;font-weight:500;color:var(--ink2)}
.plan .price{font-weight:600;font-size:44px;letter-spacing:-.04em;margin:12px 0 6px}
.plan > p{color:var(--ink2);margin:0 0 22px;font-size:14px}
.plan ul{list-style:none;padding:0;margin:0 0 28px;display:grid;gap:10px;font-size:14px;color:var(--ink2);flex:1}
.plan li{display:flex;gap:10px}.plan li::before{content:"";flex:none;width:16px;height:16px;margin-top:3px;border-radius:50%;background:#25d36622 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2 7 10.5l4.5-5' fill='none' stroke='%237ef0a8' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat}
.fine{text-align:center;color:var(--muted);font-size:13px;margin-top:18px}
.faq{max-width:760px;margin:40px auto 0;border-top:1px solid var(--line)}
.faq details{border-bottom:1px solid var(--line)}
.faq summary{list-style:none;cursor:pointer;padding:22px 40px 22px 0;font-size:16px;font-weight:500;position:relative}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"";position:absolute;right:6px;top:50%;width:10px;height:10px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:translateY(-70%) rotate(45deg);transition:transform .2s}
.faq details[open] summary::after{transform:translateY(-30%) rotate(-135deg)}
.faq summary:hover{color:#fff}.faq details p{margin:-6px 0 22px;color:var(--ink2);font-size:15px;line-height:1.7;max-width:680px}
.faq a{color:var(--ink);text-decoration:underline;text-decoration-color:#25d36688;text-underline-offset:3px}
@media (max-width:960px){.hero{grid-template-columns:1fr;min-height:0;padding-top:56px}.viz{max-width:560px;margin:0 auto}.bento{grid-template-columns:1fr 1fr}.c2,.c3,.c6{grid-column:span 2}}
@media (max-width:680px){.bento{grid-template-columns:1fr}.card{grid-column:span 1!important}.plans{grid-template-columns:1fr}.start{padding:28px 18px}.txt{transform:none}.more{opacity:1}}
@media (prefers-reduced-motion:reduce){.track,.ev,.pulse{animation:none!important}.ev{opacity:1}}
</style></head><body>
${nav()}
<main class="wrap">
<div class="hero">
<div>
<h1><span style="white-space:nowrap">WhatsApp Cloud API</span><br>for developers</h1>
<p class="lede">Send and receive WhatsApp messages from your code or your AI agent. <b>Free to use.</b></p>
<div class="cta"><a class="btn light lg" href="#start">Get started</a><a class="btn ghost lg" href="/setup">Read the docs →</a></div>
</div>
<div class="viz"><canvas id="globe" aria-label="Globe of WhatsApp messages by country. Hover a country to see its volume."></canvas><div class="tip" id="tip" hidden></div>
<div class="live"><i></i><b id="tot">25,000</b> messages / sec <em>· hover a country · illustrative</em></div></div>
</div>

<section id="start">
<h2>Set up in one prompt</h2>
<p class="sub">Open your AI and it reads our setup guide, connects waba.cloud and walks you through the rest.</p>
<div class="start">
<div class="opens">${open.map(([n, l, href]) => `<a class="btn" href="${href}" target="_blank" rel="noopener">${l}Open in ${n}</a>`).join("")}</div>
<div class="prompt"><code>${esc(prompt)}</code><button type="button" id="copyprompt">Copy</button></div>
<p class="alt">Using Claude Code, Codex or Cursor? Paste the prompt there. Or <a href="/setup">read the setup guide</a>.</p>
</div>
</section>

<section id="features">
<h2>Everything WhatsApp. No dashboard.</h2>
<p class="sub">Your agent signs up, connects a number and runs it. You stay in your chat or your editor.</p>
${bento(cfg)}
</section>

<section id="pricing">
<h2>Free to use</h2>
<p class="sub">waba.cloud costs nothing. Meta bills template messages directly to your WhatsApp Business Account.</p>
<div class="plans">
<div class="plan hl"><h3>Free</h3><div class="price">$0</div><p>Everything waba.cloud does, for anyone.</p>
<ul><li>Every feature and API</li><li>Cloud API and Coexistence numbers</li><li>Signed webhooks with retries</li><li>Community support on GitHub</li></ul>
<a class="btn light lg" href="#start">Get started</a></div>
<div class="plan"><h3>Enterprise</h3><div class="price">Custom</div><p>For companies with security, compliance and support requirements.</p>
<ul><li>Uptime and support SLAs</li><li>SOC 2 and ISO 27001 reports</li><li>Custom security questionnaires</li><li>Dedicated WhatsApp support group</li></ul>
<a class="btn lg" href="${SALES}">Contact sales</a></div>
</div>
<p class="fine">Prefer to run it yourself? It's open source under Apache-2.0.</p>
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
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.4});document.querySelectorAll('.c5').forEach(el=>io.observe(el));
const TRAFFIC=${json(TRAFFIC)};
${GLOBE_JS}
</script></body></html>`;
}

function docPage(title: string, md: string, mdPath: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="theme-color" content="#000">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK.replace('class="mark" ', 'xmlns="http://www.w3.org/2000/svg" '))}">
<link rel="alternate" type="text/markdown" href="${mdPath}">
${FONTS}
<style>${BASE_CSS}
article{max-width:700px;margin:0 auto;padding:80px 0 0}
article h1{font-weight:600;font-size:48px;letter-spacing:-.045em;line-height:1.05;margin:0 0 14px;background:linear-gradient(180deg,#fff 40%,#9a9a9a);-webkit-background-clip:text;background-clip:text;color:transparent}
article h1+p{color:var(--ink2);font-size:15px;margin-bottom:40px;padding-bottom:28px;border-bottom:1px solid var(--line)}
article h2{font-size:20px;letter-spacing:-.02em;font-weight:600;margin:44px 0 12px;scroll-margin-top:84px}
article p,article li{color:var(--ink2);margin:0 0 12px;line-height:1.7}article ul,article ol{padding-left:20px}article li::marker{color:var(--green)}
article strong{color:var(--ink);font-weight:500}
article a{color:var(--ink);text-decoration:underline;text-decoration-color:#25d36688;text-underline-offset:3px}
article code{font-size:.86em;background:var(--bg2);border:1px solid var(--line2);border-radius:6px;padding:1px 6px;color:var(--ink);word-break:break-word}
article pre{background:var(--bg1);border:1px solid var(--line2);border-radius:12px;padding:16px;overflow-x:auto}
.mdlink{display:inline-flex;margin-bottom:28px;font-size:13px;color:var(--muted)}.mdlink:hover{color:var(--ink)}
</style></head><body>
${nav()}
<main class="wrap"><article><a class="mdlink" href="${mdPath}">View as Markdown →</a>${renderMarkdown(md).replace(/<h2>([^<]+)<\/h2>/g, (_m, t: string) => `<h2 id="${t.toLowerCase().replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}">${t}</h2>`)}</article></main>
${footer()}
<script>${NAV_JS}</script>
</body></html>`;
}

const GLOBE_GZ = gzipSync(GLOBE_DATA);

function wantsMarkdown(req: Request) {
  if (req.query.format === "md") return true;
  return req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html" && !!req.get("accept");
}

export function mountSite(app: Express, cfg: Config) {
  const pages: Record<string, { title: string; md: () => string }> = {
    "/": { title: "waba.cloud", md: () => homeMarkdown(cfg) },
    "/privacy": { title: "Privacy · waba.cloud", md: privacyMarkdown },
    "/terms": { title: "Terms · waba.cloud", md: termsMarkdown },
    "/setup": { title: "Setup guide · waba.cloud", md: () => setupMarkdown(cfg) },
    "/login": { title: "Log in · waba.cloud", md: () => loginMarkdown(cfg) },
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
  app.get("/globe.json", (req, res) => {
    res.type("application/json").set("cache-control", "public, max-age=86400").vary("Accept-Encoding");
    if (req.acceptsEncodings("gzip")) return res.set("content-encoding", "gzip").send(GLOBE_GZ);
    res.send(GLOBE_DATA);
  });
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });
}
