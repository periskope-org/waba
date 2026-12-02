/**
 * waba.cloud: the whole website. People get a simple landing page (connect buttons with each app's
 * logo, a short feature list) plus Privacy and Terms. Agents get the same content as markdown
 * (Accept: text/markdown, /index.md, /llms.txt).
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { mcpUrl } from "../config.js";
import { LOGOS } from "./logos.js";
import { LAND_DOTS } from "./globe-dots.js";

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
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">`;

const SALES = "mailto:support@waba.cloud?subject=waba.cloud%20Enterprise";

const BASE_CSS = `
:root{color-scheme:dark;--bg:#000;--bg1:#0a0a0a;--bg2:#111;--ink:#f0f0f0;--ink2:#a1a1a1;--muted:#6f6f6f;--line:#1c1c1c;--line2:#2a2a2a;--green:#25d366;--green2:#7ef0a8}
*{box-sizing:border-box}html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}button{font:inherit;color:inherit;cursor:pointer}
code,pre{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:8px}
.wrap{max-width:1180px;margin:0 auto;padding:0 28px}
nav{position:sticky;top:0;z-index:20;background:rgba(0,0,0,.6);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid transparent;transition:border-color .2s}
nav.scrolled{border-color:var(--line)}
nav .wrap{display:flex;align-items:center;height:64px;gap:28px}
.brand{display:inline-flex;align-items:center;gap:9px;font-weight:600;font-size:16px;letter-spacing:-.01em}
.brand i{width:22px;height:22px;border-radius:7px;background:radial-gradient(circle at 30% 30%,#5ff59a,#128c4a);box-shadow:0 0 18px #25d36655;display:grid;place-items:center}
.brand i::after{content:"";width:8px;height:8px;border-radius:50%;background:#000;opacity:.55}
nav .mid{display:flex;gap:26px;font-size:14px;color:var(--ink2);margin:0 auto}nav .mid a:hover{color:var(--ink)}
nav .right{display:flex;gap:10px;align-items:center;font-size:14px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:38px;padding:0 16px;border-radius:10px;font-weight:500;font-size:14px;white-space:nowrap;border:1px solid var(--line2);background:linear-gradient(#ffffff0f,#ffffff05);transition:border-color .15s,background .15s}
.btn:hover{border-color:#444;background:#ffffff14}
.btn.light{background:var(--ink);color:#000;border-color:var(--ink)}.btn.light:hover{background:#fff}
.btn.ghost{border-color:transparent;background:none;color:var(--ink2)}.btn.ghost:hover{color:var(--ink)}
.btn.lg{height:46px;padding:0 22px;font-size:15px;border-radius:12px}
footer{border-top:1px solid var(--line);margin-top:120px}
footer .wrap{display:grid;grid-template-columns:1.6fr repeat(3,1fr);gap:32px;padding-top:48px;padding-bottom:48px;font-size:14px}
footer h4{margin:0 0 14px;font-size:13px;font-weight:500;color:var(--ink)}footer .col a{display:block;color:var(--muted);margin:0 0 10px}footer .col a:hover{color:var(--ink)}
footer p{color:var(--muted);margin:14px 0 0;font-size:13px;max-width:300px}
footer .legal{grid-column:1/-1;border-top:1px solid var(--line);padding-top:24px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
@media (max-width:860px){nav .mid{display:none}nav .right{margin-left:auto}footer .wrap{grid-template-columns:1fr 1fr}}
@media (max-width:560px){.wrap{padding:0 16px}nav .right .ghost{display:none}}`;

const nav = () => `<nav id="nav"><div class="wrap">
<a class="brand" href="/"><i></i>waba.cloud</a>
<div class="mid"><a href="/#features">Features</a><a href="/#integrate">Docs</a><a href="/#pricing">Pricing</a><a href="${REPO}">GitHub</a></div>
<div class="right"><a class="btn ghost" href="${SALES}">Contact sales</a><a class="btn" href="/#integrate">Get started</a></div>
</div></nav>`;

const footer = () => `<footer><div class="wrap">
<div><a class="brand" href="/"><i></i>waba.cloud</a><p>The open-source WhatsApp Cloud API for developers and their AI agents.</p></div>
<div class="col"><h4>Product</h4><a href="/#features">Features</a><a href="/#integrate">Get started</a><a href="/#pricing">Pricing</a><a href="${SALES}">Enterprise</a></div>
<div class="col"><h4>Developers</h4><a href="${REPO}">GitHub</a><a href="${REPO}#readme">Documentation</a><a href="/llms.txt">llms.txt</a><a href="${REPO}/blob/main/SECURITY.md">Security</a></div>
<div class="col"><h4>Company</h4><a href="mailto:support@waba.cloud">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
<div class="legal"><span>© 2026 Periskope. Apache-2.0.</span><span>WhatsApp and Meta are trademarks of Meta Platforms, Inc. waba.cloud is not affiliated with Meta.</span></div>
</div></footer>`;

const NAV_JS = `const n=document.getElementById('nav');const onS=()=>n.classList.toggle('scrolled',scrollY>8);addEventListener('scroll',onS,{passive:true});onS();`;

/** Tiny highlighter for the code card: strings, comments, keywords, prompts. Input is plain text. */
function hl(code: string) {
  return code
    .split("\n")
    .map((line) => {
      const out = esc(line);
      if (/^\s*(\/\/|#)/.test(line)) return `<span class="c">${out}</span>`;
      if (/^\$ /.test(line)) return `<span class="p">$</span> ${out.slice(2)}`;
      if (/^&gt; /.test(out)) return `<span class="p">&gt;</span> <span class="u">${out.slice(5)}</span>`;
      return out
        .replace(/(&#39;[^&]*?&#39;|&quot;[^&]*?&quot;)/g, '<span class="s">$1</span>')
        .replace(/\b(import|from|const|await|async|return|if|new|function|export)\b/g, '<span class="k">$1</span>')
        .replace(/(\/\/ .*)$/, '<span class="c">$1</span>');
    })
    .join("\n");
}

type Snippet = { id: string; label: string; icon: string; file: string; code: string };

function snippets(mcp: string): Snippet[] {
  const app = (c: Client) => [`# ${c.steps.map((s) => s.replace(/<[^>]+>/g, "")).join("\n# ")}`, "", mcp, "", "# Then ask:", "> Connect my WhatsApp number and send Priya the order_shipped template."].join("\n");
  const byId = (id: string) => CLIENTS.find((c) => c.id === id)!;
  return [
    { id: "claude-code", label: "Claude Code", icon: LOGOS.claude, file: "terminal", code: `$ claude mcp add --transport http waba ${mcp}\n\n# In Claude Code, run /mcp and sign in with your email. Then:\n> Connect my WhatsApp number, then send Priya the order_shipped template.` },
    { id: "codex", label: "Codex", icon: LOGOS.codex, file: "terminal", code: `$ codex mcp add waba --url ${mcp}\n$ codex mcp login waba\n\n> Connect my WhatsApp number, then send Priya the order_shipped template.` },
    { id: "claude", label: "Claude", icon: LOGOS.claude, file: "claude.ai", code: app(byId("claude")) },
    { id: "chatgpt", label: "ChatGPT", icon: LOGOS.openai, file: "chatgpt.com", code: app(byId("chatgpt")) },
    { id: "grok", label: "Grok", icon: LOGOS.grok, file: "grok.com", code: app(byId("grok")) },
    {
      id: "tool",
      label: "Tool call",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 6 3 12l5 6M16 6l5 6-5 6"/></svg>`,
      file: "message_send.json",
      code: `{\n  "name": "message_send",\n  "arguments": {\n    "phone_number_id": "1066…",\n    "to": "+919812345678",\n    "message": {\n      "type": "template",\n      "template_name": "order_shipped",\n      "language": "en",\n      "body_params": ["Priya", "#4821"]\n    },\n    "idempotency_key": "order-4821-shipped"\n  }\n}`,
    },
    {
      id: "webhooks",
      label: "Webhooks",
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3v6m0 0a3 3 0 1 0 0 .01M6.5 20a3 3 0 1 1 2.6-4.5L12 9m5.5 11a3 3 0 1 0-2.6-4.5H9"/></svg>`,
      file: "server.ts",
      code: `import express from 'express';\nimport { Webhook } from 'standardwebhooks';\n\nconst wh = new Webhook(process.env.WABA_WEBHOOK_SECRET);\nconst app = express();\n\napp.post('/waba', express.text({ type: '*/*' }), (req, res) => {\n  const event = wh.verify(req.body, req.headers); // throws if forged\n\n  if (event.type === 'message.received') {\n    console.log(event.data.from, event.data.text);\n  }\n  res.sendStatus(200);\n});`,
    },
  ];
}

const FEATURES: { h: string; p: string; i: string }[] = [
  { h: "Cloud API or Coexistence", p: "Put a new number on the Cloud API, or keep using the WhatsApp Business app on the same number.", i: `<path d="M4 7h16M4 12h10M4 17h7"/>` },
  { h: "Templates", p: "Draft, validate and submit templates, then track Meta's review through events.", i: `<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5"/>` },
  { h: "Guardrails built in", p: "Opt-ins, the 24-hour window and spam signals are checked before a message leaves, so numbers stay healthy.", i: `<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z"/>` },
  { h: "Webhooks you can trust", p: "Every event is stored, signed with Standard Webhooks, retried with backoff and replayable.", i: `<path d="M5 12h4l2-5 3 10 2-5h3"/>` },
  { h: "Made for agents", p: "Remote MCP with OAuth. Claude, ChatGPT, Grok, Claude Code and Codex connect in one step.", i: `<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>` },
  { h: "Open source", p: "Apache-2.0. Use the hosted service, or run the same code on your own cloud.", i: `<path d="M9 18c-4 1-4-2-6-2m12 4v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>` },
];

/** Illustrative traffic for the globe (not live data). [name, flag, lon, lat, messages per second] */
const HUBS: [string, string, number, number, number][] = [
  ["India", "🇮🇳", 78.9, 21, 4820], ["Brazil", "🇧🇷", -47.9, -15.8, 3110], ["Indonesia", "🇮🇩", 106.8, -6.2, 2240],
  ["Mexico", "🇲🇽", -99.1, 19.4, 1630], ["Nigeria", "🇳🇬", 3.4, 6.5, 1180], ["Germany", "🇩🇪", 10.4, 51.2, 940],
  ["United Kingdom", "🇬🇧", -0.1, 51.5, 870], ["UAE", "🇦🇪", 55.3, 25.2, 760], ["Spain", "🇪🇸", -3.7, 40.4, 690],
  ["South Africa", "🇿🇦", 28, -26.2, 610], ["United States", "🇺🇸", -95, 38, 580], ["Colombia", "🇨🇴", -74.1, 4.7, 540],
  ["Turkey", "🇹🇷", 29, 41, 520], ["Saudi Arabia", "🇸🇦", 46.7, 24.7, 480], ["Argentina", "🇦🇷", -58.4, -34.6, 450],
  ["Kenya", "🇰🇪", 36.8, -1.3, 300], ["Italy", "🇮🇹", 12.5, 41.9, 410], ["Philippines", "🇵🇭", 121, 14.6, 390], ["Singapore", "🇸🇬", 103.8, 1.35, 240],
];

const GLOBE_JS = `
(()=>{
const cv=document.getElementById('globe'),ctx=cv.getContext('2d');
const raw=LAND.split(',').map(Number),N=raw.length/2,R=Math.PI/180;
const land=new Float32Array(N*3);for(let i=0;i<N;i++){const lo=raw[2*i]/10*R,la=raw[2*i+1]/10*R;land[3*i]=Math.cos(la)*Math.sin(lo);land[3*i+1]=Math.sin(la);land[3*i+2]=Math.cos(la)*Math.cos(lo)}
const v3=(lo,la)=>[Math.cos(la*R)*Math.sin(lo*R),Math.sin(la*R),Math.cos(la*R)*Math.cos(lo*R)];
const hubs=HUBS.map(h=>({name:h[0],flag:h[1],p:v3(h[2],h[3]),rate:h[4],pulse:Math.random()}));
const total=hubs.reduce((s,h)=>s+h.rate,0);
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let W,H,S,cx,cy,dpr,rot=-70,tilt=18,vel=0.045,drag=null,arcs=[],last=performance.now();
function size(){dpr=Math.min(devicePixelRatio||1,2);const r=cv.getBoundingClientRect();W=r.width;H=r.height;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);S=Math.min(W*.47,H*.42);cx=W*.47;cy=H*.44}
new ResizeObserver(size).observe(cv);size();
function proj(p,lift){const a=rot*R,t=tilt*R,ca=Math.cos(a),sa=Math.sin(a);const x=p[0]*ca+p[2]*sa,z0=-p[0]*sa+p[2]*ca;const ct=Math.cos(t),st=Math.sin(t);const y=p[1]*ct-z0*st,z=p[1]*st+z0*ct;const k=S*(lift||1);return [cx+x*k,cy-y*k,z]}
function pick(){let r=Math.random()*total;for(const h of hubs){if((r-=h.rate)<0)return h}return hubs[0]}
function slerp(a,b,t){const d=Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])),w=Math.acos(d);if(w<1e-4)return a;const s=Math.sin(w),k1=Math.sin((1-t)*w)/s,k2=Math.sin(t*w)/s;return [a[0]*k1+b[0]*k2,a[1]*k1+b[1]*k2,a[2]*k1+b[2]*k2]}
function spawn(){let a=pick(),b=pick(),n=0;while(b===a&&n++<5)b=pick();arcs.push({a:a.p,b:b.p,to:b,t:0,sp:.0045+Math.random()*.004,h:.12+Math.random()*.16})}
cv.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,r:rot,t:tilt};cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{if(!drag)return;rot=drag.r+(e.clientX-drag.x)*.35;tilt=Math.max(-40,Math.min(50,drag.t+(e.clientY-drag.y)*.25))});
addEventListener('pointerup',()=>drag=null);
function frame(now){const dt=Math.min(50,now-last);last=now;
 if(!drag&&!reduce)rot+=vel*dt*.6;
 ctx.clearRect(0,0,W,H);
 const g=ctx.createRadialGradient(cx,cy,S*.2,cx,cy,S*1.35);g.addColorStop(0,'rgba(37,211,102,.10)');g.addColorStop(.55,'rgba(37,211,102,.04)');g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 const b=ctx.createRadialGradient(cx-S*.35,cy-S*.4,S*.1,cx,cy,S);b.addColorStop(0,'#0f1512');b.addColorStop(1,'#040605');ctx.fillStyle=b;ctx.beginPath();ctx.arc(cx,cy,S,0,7);ctx.fill();
 ctx.strokeStyle='rgba(126,240,168,.16)';ctx.lineWidth=1;ctx.stroke();
 const ds=Math.max(1.2,S/150);
 for(let i=0;i<N;i++){const q=proj([land[3*i],land[3*i+1],land[3*i+2]]);if(q[2]<=0)continue;ctx.fillStyle='rgba(215,240,225,'+(.18+.72*q[2]).toFixed(3)+')';ctx.fillRect(q[0]-ds/2,q[1]-ds/2,ds,ds)}
 if(!reduce&&Math.random()<dt*.012&&arcs.length<26)spawn();
 for(const a of arcs){a.t+=a.sp*dt*.06*(reduce?0:1);const head=Math.min(a.t,1),tail=Math.max(0,a.t-.35);
  ctx.beginPath();let started=false,vis=0;const steps=28;
  for(let s=0;s<=steps;s++){const t=tail+(head-tail)*s/steps;const p=slerp(a.a,a.b,t);const q=proj(p,1+a.h*Math.sin(Math.PI*t));if(q[2]<-.05){started=false;continue}vis++;started?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);started=true}
  if(vis){const hp=proj(slerp(a.a,a.b,head),1+a.h*Math.sin(Math.PI*head)),tp=proj(slerp(a.a,a.b,tail),1+a.h*Math.sin(Math.PI*tail));const lg=ctx.createLinearGradient(tp[0],tp[1],hp[0],hp[1]);lg.addColorStop(0,'rgba(37,211,102,0)');lg.addColorStop(1,'rgba(126,240,168,.95)');ctx.strokeStyle=lg;ctx.lineWidth=1.6;ctx.stroke();
   if(a.t<1&&hp[2]>0){ctx.fillStyle='#d9ffe6';ctx.beginPath();ctx.arc(hp[0],hp[1],1.9,0,7);ctx.fill()}}
  if(a.t>=1&&!a.hit){a.hit=1;a.to.pulse=0}}
 arcs=arcs.filter(a=>a.t<1.35);
 for(const h of hubs){const q=proj(h.p);if(q[2]<=0)continue;h.pulse=Math.min(1,h.pulse+dt*.0009);const r=2+Math.sqrt(h.rate)/22;
  if(h.pulse<1){ctx.strokeStyle='rgba(37,211,102,'+(.7*(1-h.pulse)).toFixed(3)+')';ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(q[0],q[1],r+h.pulse*16,0,7);ctx.stroke()}
  ctx.fillStyle='rgba(37,211,102,'+(.35+.65*q[2]).toFixed(3)+')';ctx.beginPath();ctx.arc(q[0],q[1],r,0,7);ctx.fill();ctx.fillStyle='#eafff1';ctx.beginPath();ctx.arc(q[0],q[1],r*.38,0,7);ctx.fill()}
 requestAnimationFrame(frame)}
requestAnimationFrame(frame);
// Ticker
const fmt=n=>Math.round(n).toLocaleString('en-US');const tot=document.getElementById('tot'),rows=document.getElementById('rows');
const top=hubs.slice().sort((a,b)=>b.rate-a.rate).slice(0,5);
rows.innerHTML=top.map((h,i)=>'<li><span>'+h.flag+' '+h.name+'</span><b id="r'+i+'"></b><i><em id="w'+i+'"></em></i></li>').join('');
function tick(){let sum=0;hubs.forEach(h=>{h.cur=h.rate*(.92+Math.random()*.16);sum+=h.cur});tot.textContent=fmt(sum);
 top.forEach((h,i)=>{document.getElementById('r'+i).textContent=fmt(h.cur)+'/s';document.getElementById('w'+i).style.width=(h.cur/top[0].rate*100).toFixed(1)+'%'})}
tick();if(!reduce)setInterval(tick,900);
})();`;

function homePage(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const snips = snippets(mcp);
  const copyData = Object.fromEntries([...snips.map((s) => [s.id, s.code.replace(/^\$ /gm, "")]), ["agent", agentInstructions(cfg)]]);
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>waba.cloud · WhatsApp Cloud API for developers</title>
<meta name="description" content="The open-source WhatsApp Cloud API for developers and their AI agents. Free for hobby projects.">
<meta name="theme-color" content="#000">
<link rel="alternate" type="text/markdown" href="/index.md">
${FONTS}
<style>${BASE_CSS}
.hero{position:relative;min-height:calc(100vh - 64px);max-height:860px;display:grid;grid-template-columns:1.12fr 1fr;align-items:center;gap:24px;padding-top:24px;padding-bottom:40px}
.hero::before{content:"";position:absolute;inset:-64px -50vw 0;background:radial-gradient(60% 50% at 75% 40%,#25d36614,transparent 70%),radial-gradient(40% 40% at 10% 20%,#ffffff08,transparent 70%);pointer-events:none;z-index:-1}
h1{font:400 clamp(46px,5.7vw,80px)/1 "Instrument Serif",Georgia,serif;letter-spacing:-.015em;margin:0 0 26px;background:linear-gradient(180deg,#fff 0%,#fff 45%,#8e8e8e 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:17px;color:var(--ink2);max-width:440px;margin:0 0 34px;line-height:1.55}
.cta{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.free{display:flex;align-items:center;gap:10px;margin-top:28px;font-size:13px;color:var(--muted)}.free b{color:var(--ink2);font-weight:500}
.free .dot{width:7px;height:7px;border-radius:50%;background:var(--green);box-shadow:0 0 0 4px #25d36622}
.works{display:flex;align-items:center;gap:14px;margin-top:44px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.works span{display:flex;gap:16px;color:#cfcfcf}.works svg{width:20px;height:20px;opacity:.9}
.viz{position:relative;height:min(640px,78vh);min-height:440px}
#globe{position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:pan-y}#globe:active{cursor:grabbing}
.stats{position:absolute;right:-8px;bottom:0;width:236px;padding:16px 16px 12px;border-radius:16px;background:rgba(10,12,11,.72);border:1px solid #ffffff14;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 20px 60px -20px #000}
.stats small{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.08em}
.stats small i{width:6px;height:6px;border-radius:50%;background:var(--green);animation:blink 1.6s infinite}@keyframes blink{50%{opacity:.25}}
.stats .big{font:500 30px/1.1 "Geist Mono",monospace;letter-spacing:-.03em;margin:6px 0 2px;font-variant-numeric:tabular-nums}
.stats .unit{font-size:12px;color:var(--muted)}
.stats ul{list-style:none;margin:12px 0 0;padding:12px 0 0;border-top:1px solid #ffffff10;display:grid;gap:8px;font-size:12px}
.stats li{display:grid;grid-template-columns:1fr auto;gap:2px 8px;color:var(--ink2)}.stats li b{font:500 12px "Geist Mono",monospace;color:var(--ink);font-variant-numeric:tabular-nums}
.stats li i{grid-column:1/-1;height:2px;background:#ffffff0d;border-radius:2px;overflow:hidden}.stats li em{display:block;height:100%;background:linear-gradient(90deg,#128c4a,var(--green));transition:width .8s ease}
.stats .note{margin-top:10px;font-size:10px;color:#4d4d4d}
section{padding-top:130px}
.eyebrow{display:flex;justify-content:center}.eyebrow span{display:grid;place-items:center;width:64px;height:64px;border-radius:18px;background:linear-gradient(160deg,#1c1c1c,#070707);border:1px solid #2a2a2a;box-shadow:inset 0 1px 0 #ffffff14,0 20px 50px -10px #25d36622}
.eyebrow svg{width:30px;height:30px;color:var(--green2)}
h2{font:400 clamp(40px,5vw,60px)/1.05 "Instrument Serif",Georgia,serif;text-align:center;margin:26px 0 14px;background:linear-gradient(180deg,#fff 30%,#9a9a9a);-webkit-background-clip:text;background-clip:text;color:transparent}
h2 em{font-style:italic;background:linear-gradient(90deg,#7ef0a8,#25d366);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{text-align:center;color:var(--ink2);max-width:560px;margin:0 auto 44px;font-size:16px}
.tiles{display:flex;flex-wrap:wrap;justify-content:center;gap:14px;margin-bottom:28px}
.tile{display:flex;flex-direction:column;align-items:center;gap:9px;background:none;border:0;padding:0;color:var(--muted);font-size:13px}
.tile span{display:grid;place-items:center;width:54px;height:54px;border-radius:15px;border:1px solid var(--line2);background:linear-gradient(#141414,#0b0b0b);transition:border-color .15s,box-shadow .15s}
.tile svg{width:22px;height:22px}
.tile:hover{color:var(--ink)}.tile:hover span{border-color:#3a3a3a}
.tile[aria-selected=true]{color:var(--ink)}.tile[aria-selected=true] span{border-color:#25d36688;box-shadow:0 0 0 4px #25d36614}
.editor{max-width:900px;margin:0 auto;border:1px solid var(--line2);border-radius:18px;background:linear-gradient(#0c0c0c,#060606);overflow:hidden;box-shadow:0 40px 120px -40px #25d36622}
.ed-top{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line)}
.ed-top i{width:11px;height:11px;border-radius:50%;background:#262626}
.ed-top .file{margin-left:8px;font:12px "Geist Mono",monospace;color:var(--muted)}
.ed-top button{margin-left:auto;background:none;border:1px solid var(--line2);border-radius:8px;padding:4px 10px;font-size:12px;color:var(--ink2)}.ed-top button:hover{color:var(--ink);border-color:#444}
.editor pre{margin:0;padding:20px 0;min-height:280px;overflow-x:auto;font-size:13.5px;line-height:1.75;counter-reset:l}
.editor pre code{display:block}
.editor .ln{display:block;padding:0 24px 0 0}.editor .ln::before{counter-increment:l;content:counter(l);display:inline-block;width:52px;padding-right:20px;text-align:right;color:#3a3a3a}
.k{color:#c49cff}.s{color:#9ef0b8}.c{color:#5c5c5c}.p{color:var(--green)}.u{color:#fff}
.ed-foot{display:flex;gap:18px;padding:12px 18px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}.ed-foot a:hover{color:var(--ink)}
.copied{color:var(--green2)!important;border-color:#25d36666!important}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:18px;overflow:hidden}
.grid div{background:var(--bg);padding:32px 30px 34px;transition:background .2s}.grid div:hover{background:#070707}
.grid svg{width:22px;height:22px;color:var(--green2);margin-bottom:18px}
.grid h3{margin:0 0 8px;font-size:16px;font-weight:500}.grid p{margin:0;color:var(--ink2);font-size:14px;line-height:1.6}
.plans{display:grid;grid-template-columns:1fr 1fr;gap:20px;max-width:900px;margin:0 auto}
.plan{position:relative;border:1px solid var(--line2);border-radius:20px;padding:32px;background:linear-gradient(#0b0b0b,#050505);display:flex;flex-direction:column}
.plan.hl{border-color:#25d36655;background:radial-gradient(120% 60% at 50% 0%,#25d36614,transparent 60%),linear-gradient(#0b0b0b,#050505)}
.plan h3{margin:0;font-size:15px;font-weight:500;color:var(--ink2)}
.plan .price{font:400 52px/1 "Instrument Serif",Georgia,serif;margin:14px 0 6px}.plan .price small{font:14px Inter,sans-serif;color:var(--muted);margin-left:6px}
.plan > p{color:var(--ink2);margin:0 0 22px;font-size:14px}
.plan ul{list-style:none;padding:0;margin:0 0 28px;display:grid;gap:10px;font-size:14px;color:var(--ink2);flex:1}
.plan li{display:flex;gap:10px}.plan li::before{content:"";flex:none;width:16px;height:16px;margin-top:3px;border-radius:50%;background:#25d36622 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2 7 10.5l4.5-5' fill='none' stroke='%237ef0a8' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat}
.fine{text-align:center;color:var(--muted);font-size:12px;margin-top:18px}
.final{margin-top:130px;text-align:center;padding:80px 24px;border:1px solid var(--line);border-radius:24px;background:radial-gradient(70% 90% at 50% 100%,#25d3661c,transparent 70%)}
.final h2{margin-top:0}.final .cta{justify-content:center}
@media (max-width:960px){.hero{grid-template-columns:1fr;min-height:0;max-height:none;text-align:left;padding-top:56px}.viz{height:480px}.stats{right:auto;left:0;bottom:0}}
@media (max-width:820px){.grid{grid-template-columns:1fr}.plans{grid-template-columns:1fr}}
@media (max-width:560px){.viz{height:400px;min-height:0}.stats{width:220px}.editor pre{font-size:12px}.editor .ln::before{width:36px;padding-right:12px}.tile span{width:46px;height:46px}}
</style></head><body>
${nav()}
<main class="wrap">
<div class="hero">
<div>
<h1><span style="white-space:nowrap">WhatsApp Cloud API</span><br>for developers</h1>
<p class="lede">The open-source way to reach customers on WhatsApp. Send templates and messages, and get every reply as a webhook, from your code or your AI agent.</p>
<div class="cta"><a class="btn light lg" href="#integrate">Get started</a><button class="btn lg" type="button" data-copy="agent">Copy instructions for your agent</button></div>
<div class="free"><span class="dot"></span><span><b>Free for hobby projects.</b> Enterprise? <a href="${SALES}" style="color:var(--ink);text-decoration:underline;text-underline-offset:3px">Contact us</a></span></div>
<div class="works">Works with <span>${LOGOS.claude}${LOGOS.openai}${LOGOS.grok}${LOGOS.codex}</span></div>
</div>
<div class="viz" aria-label="Globe showing WhatsApp messages moving between countries">
<canvas id="globe"></canvas>
<div class="stats"><small><i></i>Messages per second</small><div class="big" id="tot">0</div><div class="unit">across ${HUBS.length} countries</div><ul id="rows"></ul><div class="note">Illustrative traffic</div></div>
</div>
</div>

<section id="integrate">
<div class="eyebrow"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9l-5 4z"/><path d="M9 10h6"/></svg></span></div>
<h2>Integrate <em>this afternoon</em></h2>
<p class="sub">One MCP server for your agent, signed webhooks for your code. Pick where you build.</p>
<div class="tiles" role="tablist" aria-label="Where you build">${snips.map((s, i) => `<button class="tile" role="tab" type="button" data-snip="${s.id}" aria-selected="${i === 0}"><span>${s.icon}</span>${esc(s.label)}</button>`).join("")}</div>
<div class="editor"><div class="ed-top"><i></i><i></i><i></i><span class="file" id="file">${esc(snips[0]!.file)}</span><button type="button" id="copysnip">Copy</button></div>
<pre><code id="code">${hl(snips[0]!.code).split("\n").map((l) => `<span class="ln">${l || " "}</span>`).join("")}</code></pre>
<div class="ed-foot"><a href="${REPO}">View on GitHub →</a><a href="${REPO}#readme">Read the docs →</a></div></div>
</section>

<section id="features">
<div class="eyebrow"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3 4 14h7l-1 7 9-11h-7z"/></svg></span></div>
<h2>Everything WhatsApp, <em>no dashboard</em></h2>
<p class="sub">Your agent signs up, connects a number and runs it. You stay in your editor or your chat.</p>
<div class="grid">${FEATURES.map((f) => `<div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${f.i}</svg><h3>${esc(f.h)}</h3><p>${esc(f.p)}</p></div>`).join("")}</div>
</section>

<section id="pricing">
<h2>Simple <em>pricing</em></h2>
<p class="sub">waba.cloud is free. Meta bills template messages directly to your WhatsApp Business Account.</p>
<div class="plans">
<div class="plan hl"><h3>Hobby</h3><div class="price">Free</div><p>For side projects, prototypes and small businesses.</p>
<ul><li>All features, every API</li><li>Cloud API and Coexistence numbers</li><li>Signed webhooks with retries</li><li>Community support on GitHub</li></ul>
<a class="btn light lg" href="#integrate">Get started</a></div>
<div class="plan"><h3>Enterprise</h3><div class="price">Custom</div><p>For teams sending at scale with security and compliance needs.</p>
<ul><li>Higher sending limits</li><li>Uptime SLA</li><li>Security reviews and compliance support</li><li>Dedicated support channel</li></ul>
<a class="btn lg" href="${SALES}">Contact us</a></div>
</div>
<p class="fine">Prefer to run it yourself? It's open source under Apache-2.0.</p>
</section>

<div class="final"><h2>WhatsApp, <em>for developers</em></h2><p class="sub">Connect your agent in a minute. Free for hobby projects.</p><div class="cta"><a class="btn light lg" href="#integrate">Get started</a><a class="btn lg" href="${SALES}">Contact sales</a></div></div>
</main>
${footer()}
<script>
${NAV_JS}
const COPY=${json(copyData)};
const SNIPS=${json(Object.fromEntries(snips.map((s) => [s.id, { file: s.file, html: hl(s.code).split("\n").map((l) => `<span class="ln">${l || " "}</span>`).join("") }])))};
let cur=${json(snips[0]!.id)};
async function copy(text,b){const label=b.textContent;try{await navigator.clipboard.writeText(text);b.textContent='Copied';b.classList.add('copied')}catch{b.textContent='Select and copy'}setTimeout(()=>{b.textContent=label;b.classList.remove('copied')},1500)}
document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copy(COPY[b.dataset.copy],b));
document.getElementById('copysnip').onclick=e=>copy(COPY[cur],e.currentTarget);
document.querySelectorAll('[data-snip]').forEach(t=>t.onclick=()=>{cur=t.dataset.snip;document.querySelectorAll('[data-snip]').forEach(x=>x.setAttribute('aria-selected',x===t));document.getElementById('code').innerHTML=SNIPS[cur].html;document.getElementById('file').textContent=SNIPS[cur].file});
const LAND=${json(LAND_DOTS)};const HUBS=${json(HUBS)};
${GLOBE_JS}
</script></body></html>`;
}

function docPage(title: string, md: string, mdPath: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="theme-color" content="#000">
<link rel="alternate" type="text/markdown" href="${mdPath}">
${FONTS}
<style>${BASE_CSS}
article{max-width:700px;margin:0 auto;padding:88px 0 0}
article h1{font:400 64px/1 "Instrument Serif",Georgia,serif;margin:0 0 14px;background:linear-gradient(180deg,#fff 40%,#9a9a9a);-webkit-background-clip:text;background-clip:text;color:transparent}
article h1+p{color:var(--muted);font-size:14px;margin-bottom:40px;padding-bottom:28px;border-bottom:1px solid var(--line)}
article h2{font-size:20px;letter-spacing:-.01em;font-weight:500;margin:44px 0 12px}
article p,article li{color:var(--ink2);margin:0 0 12px;line-height:1.7}article ul{padding-left:20px}article li::marker{color:var(--green)}
article strong{color:var(--ink);font-weight:500}
article a{color:var(--ink);text-decoration:underline;text-decoration-color:#25d36688;text-underline-offset:3px}
article code{font-size:.88em;background:var(--bg2);border:1px solid var(--line2);border-radius:6px;padding:1px 6px;color:var(--ink)}
article pre{background:var(--bg1);border:1px solid var(--line2);border-radius:12px;padding:16px;overflow-x:auto}
</style></head><body>
${nav()}
<main class="wrap"><article>${renderMarkdown(md)}</article></main>
${footer()}
<script>${NAV_JS}</script>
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
