/**
 * waba.cloud: the whole website. The page for people is deliberately bare: a wordmark, the connect
 * buttons and one "copy instructions" button. Details appear only when asked for. Agents get the
 * full markdown (Accept: text/markdown, /index.md, /llms.txt).
 */
import type { Express, Request, Response } from "express";
import type { Config } from "../config.js";
import { mcpUrl } from "../config.js";

const REPO = "https://github.com/periskope-org/waba";

type Client = { id: string; name: string; line: string; copy: (mcp: string) => string; open?: { href: string; label: string }; note?: string };

/** One line per client. Checked against each client's docs (Dec 2026). */
const CLIENTS: Client[] = [
  {
    id: "claude",
    name: "Claude",
    line: "Customize → Connectors → Add custom connector, then paste:",
    copy: (u) => u,
    open: { href: "https://claude.ai/customize/connectors", label: "Open Claude" },
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    line: "Plugins → + → Add custom MCP server, then paste:",
    copy: (u) => u,
    open: { href: "https://chatgpt.com/plugins", label: "Open ChatGPT" },
    note: "Business, Enterprise and Edu plans.",
  },
  {
    id: "grok",
    name: "Grok",
    line: "Connectors → New Connector → Custom, then paste:",
    copy: (u) => u,
    open: { href: "https://grok.com/connectors", label: "Open Grok" },
  },
  { id: "claude-code", name: "Claude Code", line: "Run in your terminal:", copy: (u) => `claude mcp add --transport http waba ${u}` },
  { id: "codex", name: "Codex", line: "Run in your terminal:", copy: (u) => `codex mcp add waba --url ${u} && codex mcp login waba` },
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

/** 5x7 dot-matrix glyphs for the wordmark. */
const GLYPHS: Record<string, string[]> = {
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  a: [".....", ".....", ".###.", "....#", ".####", "#...#", ".####"],
  b: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."],
  c: [".....", ".....", ".###.", "#....", "#....", "#...#", ".###."],
  l: [".##..", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  o: [".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  u: [".....", ".....", "#...#", "#...#", "#...#", "#..##", ".##.#"],
  d: ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"],
  ".": [".", ".", ".", ".", ".", ".", "#"],
};

function dotMatrix(text: string) {
  const pitch = 10;
  const r = 3.4;
  const dots: string[] = [];
  let col = 0;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (!g) continue;
    const w = g[0]!.length;
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < w; x++) {
        const on = g[y]![x] === "#";
        const cx = (col + x) * pitch + pitch / 2;
        const cy = y * pitch + pitch / 2;
        dots.push(on ? `<circle class="on" style="--d:${(col + x) * 18}ms" cx="${cx}" cy="${cy}" r="${r}"/>` : `<circle cx="${cx}" cy="${cy}" r="${r}"/>`);
      }
    }
    col += w + 1;
  }
  const width = (col - 1) * pitch;
  return `<svg viewBox="0 0 ${width} ${7 * pitch}" role="img" aria-label="waba.cloud">${dots.join("")}</svg>`;
}

const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">`;

const BASE_CSS = `
:root{--bg:#fafaf8;--ink:#141414;--muted:#8b8b86;--line:#e7e6e1;--off:rgba(20,20,20,.07);--ok:#0a8a4a}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0b;--ink:#ececea;--muted:#7d7d78;--line:#232322;--off:rgba(236,236,234,.07);--ok:#3ddc84}}
*{box-sizing:border-box}html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 "Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
button{font:inherit;color:inherit;cursor:pointer}
:focus-visible{outline:1.5px solid var(--ink);outline-offset:3px;border-radius:6px}
footer{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 18px;padding:24px 16px 32px;font-size:12px;color:var(--muted)}
footer a{color:var(--muted)}`;

function homePage(cfg: Config) {
  const mcp = mcpUrl(cfg);
  const data = CLIENTS.map((c) => ({ id: c.id, name: c.name, line: c.line, copy: c.copy(mcp), open: c.open ?? null, note: c.note ?? null }));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>waba.cloud</title>
<meta name="description" content="WhatsApp Business for your AI agent. Free and open source.">
<link rel="alternate" type="text/markdown" href="/index.md">
${FONTS}
<style>${BASE_CSS}
body{min-height:100vh;display:flex;flex-direction:column}
main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px 16px;text-align:center}
.mark{margin:0;width:min(440px,88vw)}.mark svg{display:block;width:100%;height:auto}
.mark circle{fill:var(--off)}.mark circle.on{fill:var(--ink)}
@media (prefers-reduced-motion:no-preference){.mark circle.on{animation:lit .5s ease-out both;animation-delay:var(--d)}@keyframes lit{from{fill:var(--off)}}}
.tag{margin:28px 0 36px;color:var(--muted)}
.clients{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
.clients button{background:none;border:1px solid var(--line);border-radius:8px;padding:7px 14px;transition:border-color .15s,background .15s,color .15s}
.clients button:hover{border-color:var(--ink)}
.clients button[aria-expanded=true]{background:var(--ink);border-color:var(--ink);color:var(--bg)}
.panel{width:min(560px,100%);margin-top:16px;text-align:left}
.panel p{margin:0 0 8px;color:var(--muted);font-size:13px}
.row{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:8px;padding:8px 8px 8px 12px}
.row code{flex:1;font:inherit;font-size:13px;overflow-x:auto;white-space:nowrap;scrollbar-width:none}
.row button,.agent{background:none;border:0;padding:4px 8px;color:var(--muted);font-size:12px}.row button:hover{color:var(--ink)}
.panel .more{display:flex;justify-content:space-between;gap:12px;margin-top:8px;font-size:12px;color:var(--muted)}
.agent{margin-top:28px;font-size:13px;color:var(--ink);border-bottom:1px solid var(--line);border-radius:0;padding:2px 0}
.agent:hover{border-color:var(--ink)}
.copied{color:var(--ok)!important}
</style></head><body>
<main>
<h1 class="mark">${dotMatrix("waba.cloud")}</h1>
<p class="tag">WhatsApp Business for your AI agent.</p>
<div class="clients">${data.map((c) => `<button type="button" data-id="${c.id}" aria-expanded="false" aria-controls="panel">${esc(c.name)}</button>`).join("")}</div>
<div class="panel" id="panel" hidden></div>
<button class="agent" type="button" id="agent">Copy instructions for your agent</button>
</main>
<footer><a href="${REPO}">GitHub</a><a href="mailto:support@waba.cloud">support@waba.cloud</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/llms.txt">llms.txt</a></footer>
<script>
const C=${JSON.stringify(data).replace(/</g, "\\u003c")};
const AGENT=${JSON.stringify(agentInstructions(cfg)).replace(/</g, "\\u003c")};
const panel=document.getElementById('panel');
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function copy(text,btn,label){try{await navigator.clipboard.writeText(text);btn.textContent='copied';btn.classList.add('copied')}catch{btn.textContent='select and copy'}setTimeout(()=>{btn.textContent=label;btn.classList.remove('copied')},1600)}
function show(id){
  const open=document.querySelector('.clients [aria-expanded=true]');
  document.querySelectorAll('.clients button').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.id===id&&open?.dataset.id!==id)));
  if(!id||open?.dataset.id===id){panel.hidden=true;return}
  const c=C.find(x=>x.id===id);
  panel.innerHTML='<p>'+esc(c.line)+'</p><div class="row"><code>'+esc(c.copy)+'</code><button type="button" id="cp">copy</button></div>'
    +((c.open||c.note)?'<div class="more"><span>'+(c.note?esc(c.note):'')+'</span>'+(c.open?'<a href="'+c.open.href+'" target="_blank" rel="noopener">'+esc(c.open.label)+' ↗</a>':'')+'</div>':'');
  panel.hidden=false;
  document.getElementById('cp').onclick=e=>copy(c.copy,e.currentTarget,'copy');
}
document.querySelectorAll('.clients button').forEach(b=>b.onclick=()=>show(b.dataset.id));
document.addEventListener('keydown',e=>{if(e.key==='Escape')show(null)});
const a=document.getElementById('agent');a.onclick=()=>copy(AGENT,a,'Copy instructions for your agent');
</script></body></html>`;
}

function docPage(title: string, md: string, mdPath: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="alternate" type="text/markdown" href="${mdPath}">
${FONTS}
<style>${BASE_CSS}
main{max-width:620px;margin:0 auto;padding:56px 16px 24px}
.back{font-size:12px;color:var(--muted)}
h1{font-size:20px;font-weight:500;margin:28px 0 4px}h2{font-size:14px;font-weight:500;margin:32px 0 8px}
p,li{color:var(--ink);margin:0 0 10px}p:first-of-type{color:var(--muted)}ul{padding-left:18px}
main a{text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}
strong{font-weight:500}code{font:inherit}
</style></head><body>
<main><a class="back" href="/">← waba.cloud</a>${renderMarkdown(md)}</main>
<footer><a href="${REPO}">GitHub</a><a href="mailto:support@waba.cloud">support@waba.cloud</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>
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
