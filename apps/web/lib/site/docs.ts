/**
 * The docs site (/docs, /setup, /cookbook, /docs/api): a left sidebar, the page, and "On this page" on the
 * right, after OpenAI's developer docs. Content comes from the API server (markdown, plus /docs/reference.json
 * for the sidebar, the cookbook index and the API pages), so agents and people read the same text.
 */
import { esc, headCommon } from "./theme";
import { BASE_CSS, NAV_JS, footer, nav, renderMarkdown } from "./site";

export type Param = { name: string; type: string; required: boolean; description: string };
export type Tool = {
  name: string;
  title: string;
  description: string;
  path: string;
  scope: string | null;
  read_only: boolean;
  destructive: boolean;
  idempotent: boolean;
  params: Param[];
  example: string;
};
export type Group = { name: string; slug: string; tools: Tool[] };
export type Reference = {
  groups: Group[];
  events: { type: string; when: string }[];
  cookbooks: { name: string; title: string; label: string; topic: string; summary: string }[];
};

const anchor = (s: string) => s.toLowerCase().replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const ICON = {
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`,
  md: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
};

/** Code blocks get a header with a label and a copy button. */
function codeBlocks(html: string) {
  return html.replace(/<div class="code"><pre>([\s\S]*?)<\/pre><button class="copy" type="button">\[copy\]<\/button><\/div>/g, (_m, code: string) => {
    const label = /^curl /.test(code) ? "cURL" : /^(Authorization|[A-Z][\w-]+:)/.test(code) ? "Header" : "Example";
    return codeCard(label, code, true);
  });
}

function codeCard(label: string, code: string, escaped = false) {
  return `<div class="code"><div class="ch"><span>${esc(label)}</span><button class="copy" type="button" aria-label="Copy">${ICON.copy}<span>Copy</span></button></div><pre>${escaped ? code : esc(code)}</pre></div>`;
}

/** Splits "# Title\n\nLead paragraph\n\n…" into its parts, so the title and lead sit in the page header. */
function splitMd(md: string) {
  const m = /^# (.+)\n+((?:(?!#|```|- |\d+\. |\||> ).+\n?)+)?/.exec(md.trimStart());
  if (!m) return { title: "Docs", lead: "", rest: md };
  return { title: m[1]!, lead: (m[2] ?? "").trim().replace(/\n/g, " "), rest: md.trimStart().slice(m[0].length) };
}

/** Inline markdown only (one paragraph), without the <p>. */
const inlineMd = (s: string) => renderMarkdown(s).replace(/^<p>|<\/p>$/g, "");

type Page = {
  title: string;
  /** Path of this page, for the active sidebar link. */
  path: string;
  /** The markdown version of this page, for "Copy page" and "Markdown". */
  mdPath: string;
  crumbs: string[];
  heading: string;
  lead?: string;
  body: string;
  /** Right-hand "On this page" links. */
  toc: { id: string; label: string; code?: boolean }[];
  /** Wider content column (API pages with code beside the text). */
  wide?: boolean;
  script?: string;
};

function sidebar(ref: Reference, path: string) {
  const a = (href: string, label: string, cls = "") => `<a class="${cls}${href === path ? " on" : ""}" href="${href}">${label}</a>`;
  const group = (title: string, links: string) => `<div class="sg"><p>${title}</p>${links}</div>`;
  return [
    group("Get started", a("/docs", "Overview") + a("/setup", "Set up with your AI")),
    group("Cookbook", a("/cookbook", "All cookbooks") + ref.cookbooks.map((c) => a(`/cookbook/${c.name}`, esc(c.label))).join("")),
    group(
      "API reference",
      a("/docs/api", "Introduction") +
        ref.groups
          .map((g) => {
            const href = `/docs/api/${g.slug}`;
            const open = path === href;
            return a(href, esc(g.name)) + (open ? `<div class="sub">${g.tools.map((t) => `<a href="#${anchor(t.name)}">${esc(t.name)}</a>`).join("")}</div>` : "");
          })
          .join(""),
    ),
    group("More", a("/status", "Status") + a("/llms.txt", "llms.txt") + `<a href="https://github.com/periskope-org/waba" rel="noopener" target="_blank">GitHub</a>`),
  ].join("");
}

function shell(ref: Reference, p: Page) {
  const side = sidebar(ref, p.path);
  const toc = p.toc.length
    ? `<aside class="dtoc"><p>On this page</p>${p.toc.map((t) => `<a href="#${t.id}" data-id="${t.id}"${t.code ? ' class="mono"' : ""}>${esc(t.label)}</a>`).join("")}</aside>`
    : `<aside class="dtoc"></aside>`;
  return `<!doctype html><html lang="en"><head>${headCommon(p.title)}
<link rel="alternate" type="text/markdown" href="${p.mdPath}">
<style>${BASE_CSS}
${DOCS_CSS}</style></head><body><div class="docs-body">
${nav()}
<div class="dx${p.wide ? " wide" : ""}">
<aside class="dside" id="dside">${side}</aside>
<main class="dmain">
<details class="dmenu"><summary>${ICON.menu}<span>${esc(p.crumbs.at(-1) ?? "Docs")}</span></summary><div>${side}</div></details>
<div class="crumbs">${p.crumbs.map(esc).join(`<span>/</span>`)}</div>
<header class="dhead"><h1>${esc(p.heading)}</h1><div class="dact"><button class="pill" type="button" id="copypage" data-md="${p.mdPath}">${ICON.copy}<span>Copy page</span></button><a class="pill" href="${p.mdPath}">${ICON.md}<span>Markdown</span></a></div></header>
${p.lead ? `<p class="lead">${inlineMd(p.lead)}</p>` : ""}
<div class="prose">${p.body}</div>
</main>
${toc}
</div>
${footer()}
</div>
<script>${NAV_JS}
${DOCS_JS}
${p.script ?? ""}</script>
</body></html>`;
}

/** A markdown page (overview, setup guide, a cookbook) in the docs layout. */
export function markdownPage(ref: Reference, o: { md: string; path: string; mdPath: string; crumbs: string[]; title?: string }) {
  const { title, lead, rest } = splitMd(o.md);
  const body = codeBlocks(renderMarkdown(rest));
  const toc = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1]!, label: m[2]!.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'") }));
  return shell(ref, { title: o.title ?? `${title} · waba.cloud`, path: o.path, mdPath: o.mdPath, crumbs: o.crumbs, heading: title, lead, body, toc });
}

/** The cookbook index: one row per cookbook, filterable by topic. */
export function cookbookIndex(ref: Reference, md: string) {
  const { lead } = splitMd(md);
  const topics = [...new Set(ref.cookbooks.map((c) => c.topic))];
  const body = `<div class="chips" role="group" aria-label="Filter by topic"><button class="chip on" type="button" data-t="">All</button>${topics.map((t) => `<button class="chip" type="button" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div>
<ul class="cblist">${ref.cookbooks
    .map(
      (c) => `<li data-t="${esc(c.topic)}"><a href="/cookbook/${c.name}"><span class="cbt">${esc(c.title)}</span><span class="cbs">${esc(c.summary)}</span><span class="cbm"><span class="tag">${esc(c.topic)}</span><code>waba://cookbook/${c.name}</code></span><span class="go">${ICON.arrow}</span></a></li>`,
    )
    .join("")}</ul>
<p class="note">Each cookbook is also an MCP resource (<code>waba://cookbook/&lt;name&gt;</code>) and a prompt your AI can run, so it can follow the same steps.</p>`;
  return shell(ref, {
    title: "Cookbook · waba.cloud",
    path: "/cookbook",
    mdPath: "/cookbook.md",
    crumbs: ["Docs", "Cookbook"],
    heading: "Cookbook",
    lead,
    body,
    toc: [],
    script: `document.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{document.querySelectorAll('.chip').forEach(x=>x.classList.toggle('on',x===b));document.querySelectorAll('.cblist li').forEach(li=>li.hidden=!!b.dataset.t&&li.dataset.t!==b.dataset.t)});`,
  });
}

/** API reference introduction: authentication, requests, events (the reference markdown up to its tool list), then the groups. */
export function apiIntro(ref: Reference, md: string) {
  const intro = md.split(/^## Tools$/m)[0]!;
  const { lead, rest } = splitMd(intro);
  const cards = `<h2 id="endpoints">Endpoints</h2><p>Every tool is <code>POST /v1/&lt;tool&gt;</code>. They're grouped by what they work on.</p><div class="cards">${ref.groups
    .map(
      (g) => `<a class="card" href="/docs/api/${g.slug}"><span class="ct">${esc(g.name)}</span><span class="cn">${g.tools.length} ${g.tools.length === 1 ? "tool" : "tools"}</span><span class="cx">${g.tools
        .slice(0, 4)
        .map((t) => `<code>${esc(t.name)}</code>`)
        .join("")}${g.tools.length > 4 ? `<span>+${g.tools.length - 4}</span>` : ""}</span></a>`,
    )
    .join("")}</div>`;
  const body = codeBlocks(renderMarkdown(rest)) + cards;
  const toc = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1]!, label: m[2]!.replace(/<[^>]+>/g, "") }));
  // Old links point at /docs/api#<tool>; send them to the tool's group page.
  const where = Object.fromEntries(ref.groups.flatMap((g) => g.tools.map((t) => [anchor(t.name), g.slug])));
  return shell(ref, {
    title: "API reference · waba.cloud",
    path: "/docs/api",
    mdPath: "/docs/api.md",
    crumbs: ["Docs", "API reference"],
    heading: "API reference",
    lead,
    body,
    toc,
    script: `(()=>{const w=${JSON.stringify(where)};const h=location.hash.slice(1);if(w[h])location.replace('/docs/api/'+w[h]+'#'+h)})();`,
  });
}

function traits(t: Tool) {
  const out = [t.read_only ? "Read-only" : t.destructive ? "Can't be undone" : "Writes"];
  if (t.idempotent) out.push("Safe to retry");
  return out;
}

/** One group of tools: each tool as text and parameters on the left, its request on the right. */
export function apiGroup(ref: Reference, g: Group) {
  const body = g.tools
    .map((t) => {
      const id = anchor(t.name);
      const params = t.params.length
        ? `<h4>Parameters</h4><ul class="params">${t.params
            .map(
              (p) =>
                `<li><div class="pn"><code>${esc(p.name)}</code><span class="ty">${esc(p.type)}</span>${p.required ? `<span class="rq">Required</span>` : ""}</div>${p.description ? `<div class="pd">${inlineMd(p.description)}</div>` : ""}</li>`,
            )
            .join("")}</ul>`
        : `<h4>Parameters</h4><p class="none">No parameters.</p>`;
      return `<section class="ep" id="${id}">
<div class="epl"><h2><a href="#${id}">${esc(t.title)}</a></h2>
<div class="meta"><span class="verb">POST</span><code>${esc(t.path)}</code>${t.scope ? `<span class="tag">scope ${esc(t.scope)}</span>` : ""}${traits(t)
        .map((x) => `<span class="tag${x === "Can't be undone" ? " bad" : ""}">${x}</span>`)
        .join("")}</div>
<div class="desc">${renderMarkdown(t.description)}</div>${params}</div>
<div class="epr">${codeCard("Request", t.example)}</div>
</section>`;
    })
    .join("");
  return shell(ref, {
    title: `${g.name} · API reference · waba.cloud`,
    path: `/docs/api/${g.slug}`,
    mdPath: "/docs/api.md",
    crumbs: ["Docs", "API reference", g.name],
    heading: g.name,
    lead: `${g.tools.length} ${g.tools.length === 1 ? "tool" : "tools"}. Call each with \`POST /v1/<tool>\` and an API key, or from your AI agent over MCP. See the [introduction](/docs/api) for authentication and errors.`,
    body: `<div class="eps">${body}</div>`,
    toc: g.tools.map((t) => ({ id: anchor(t.name), label: t.name, code: true })),
    wide: true,
  });
}

const DOCS_CSS = `
.docs-body nav .wrap{max-width:none;padding:0 24px}
.docs-body footer{margin-top:96px}
.dx{display:grid;grid-template-columns:260px minmax(0,1fr) 220px}
.dx.wide{grid-template-columns:260px minmax(0,1fr) 200px}
.dside{position:sticky;top:64px;align-self:start;height:calc(100vh - 64px);overflow:auto;padding:28px 16px 40px 24px;border-right:1px solid var(--line);font-size:14px}
.sg{margin-bottom:22px}.sg p{margin:0 0 6px;padding:0 10px;font-size:12px;font-weight:500;color:var(--muted)}
.dside a,.dmenu a{display:block;padding:5px 10px;border-radius:8px;color:var(--ink2);line-height:1.4}
.dside a:hover,.dmenu a:hover{color:var(--ink);background:var(--bg1)}
.dside a.on,.dmenu a.on{color:var(--ink);background:var(--bg2);font-weight:500}
.dside .sub,.dmenu .sub{margin:2px 0 6px 14px;padding-left:6px;border-left:1px solid var(--line)}
.dside .sub a,.dmenu .sub a{font:12.5px/1.4 "Geist Mono",monospace;padding:3px 8px;color:var(--muted)}
.dmain{min-width:0;padding:36px 56px 0;max-width:820px;width:100%;justify-self:center}
.dx.wide .dmain{max-width:1100px}
.crumbs{display:flex;gap:8px;font-size:13px;color:var(--muted);margin-bottom:10px}.crumbs span{color:var(--line3)}
.dhead{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dhead h1{margin:0;font-size:32px;line-height:1.2;font-weight:600;letter-spacing:-.025em}
.dact{display:flex;gap:6px;flex:none;padding-top:4px}
.pill{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-radius:8px;border:1px solid var(--line2);background:var(--bg);color:var(--ink2);font-size:13px}
.pill:hover{color:var(--ink);border-color:var(--line3)}.pill svg{width:14px;height:14px}
.lead{margin:12px 0 0;font-size:16px;line-height:1.6;color:var(--ink2);max-width:680px}.lead a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line3);text-underline-offset:3px}.lead code{font-size:.86em;background:var(--bg2);border-radius:5px;padding:1.5px 5px;color:var(--ink)}
.prose{margin-top:32px;padding-top:4px}
.prose h2{font-size:22px;line-height:1.3;letter-spacing:-.02em;font-weight:600;margin:48px 0 12px;scroll-margin-top:88px}
.prose>h2:first-child{margin-top:8px}
.prose h3{font-size:17px;font-weight:600;letter-spacing:-.01em;margin:32px 0 8px;scroll-margin-top:88px}
.prose p,.prose li{color:var(--ink2);line-height:1.7;margin:0 0 14px}
.prose ul,.prose ol{padding-left:22px;margin:0 0 16px}.prose li{margin-bottom:6px}.prose li::marker{color:var(--muted)}
.prose strong{color:var(--ink);font-weight:600}
.prose a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line3);text-underline-offset:3px}.prose a:hover{text-decoration-color:var(--ink)}
.prose code,.params code,.meta code{font-size:.86em;background:var(--bg2);border-radius:5px;padding:1.5px 5px;color:var(--ink);word-break:break-word}
.prose blockquote{margin:0 0 18px;padding:12px 16px;border:1px solid var(--line2);background:var(--bg1);border-radius:10px;color:var(--ink2);line-height:1.6}
.prose .tablewrap{overflow-x:auto;margin:0 0 18px;border:1px solid var(--line2);border-radius:10px}
.prose table{border-collapse:collapse;font-size:14px;width:100%}
.prose th,.prose td{text-align:left;vertical-align:top;padding:10px 14px;border-bottom:1px solid var(--line2);color:var(--ink2)}
.prose tr:last-child td{border-bottom:0}.prose th{color:var(--ink);font-weight:500;background:var(--bg1)}
.code{margin:0 0 18px;border:1px solid var(--line2);border-radius:10px;background:var(--bg1);overflow:hidden}
.ch{display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 8px 0 14px;border-bottom:1px solid var(--line2);font-size:12px;color:var(--muted)}
.ch .copy{display:inline-flex;align-items:center;gap:5px;border:0;background:none;color:var(--muted);font-size:12px;padding:4px 6px;border-radius:6px}
.ch .copy:hover{color:var(--ink);background:var(--bg2)}.ch .copy svg{width:13px;height:13px}
.code pre{margin:0;padding:14px 16px;overflow-x:auto;font-size:13px;line-height:1.65;color:var(--ink)}
.dtoc{position:sticky;top:64px;align-self:start;max-height:calc(100vh - 64px);overflow:auto;padding:40px 24px 40px 8px;font-size:13px}
.dtoc p{margin:0 0 8px;font-weight:500;color:var(--ink)}
.dtoc a{display:block;padding:4px 0 4px 12px;border-left:1px solid var(--line);color:var(--muted);line-height:1.4}
.dtoc a:hover{color:var(--ink)}.dtoc a.on{color:var(--ink);border-color:var(--ink)}
.dtoc a.mono{font:12px/1.4 "Geist Mono",monospace}
.dmenu{display:none}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.chip{height:30px;padding:0 12px;border-radius:999px;border:1px solid var(--line2);background:none;color:var(--ink2);font-size:13px}
.chip:hover{color:var(--ink)}.chip.on{background:var(--solid);border-color:var(--solid);color:var(--solid-ink)}
.cblist{list-style:none;margin:0 0 20px;padding:0;border-top:1px solid var(--line)}
.cblist li{border-bottom:1px solid var(--line);margin:0}
.cblist a{display:grid;grid-template-columns:1fr auto;gap:4px 24px;padding:18px 4px;text-decoration:none!important}
.cbt{color:var(--ink);font-weight:500;font-size:15px}.cbs{grid-column:1;color:var(--ink2);font-size:14px;line-height:1.55}
.cbm{grid-column:1;display:flex;gap:10px;align-items:center;margin-top:6px}.cbm code{font-size:12px;background:none;padding:0;color:var(--muted)}
.go{grid-column:2;grid-row:1/4;align-self:center;color:var(--muted);transition:transform .15s,color .15s}.go svg{width:18px;height:18px;display:block}
.cblist a:hover .go{color:var(--ink);transform:translateX(3px)}.cblist a:hover .cbt{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line3)}
.tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;background:var(--bg2);color:var(--ink2);font-size:12px;font-weight:500;white-space:nowrap}
.tag.bad{background:var(--bad-bg);color:var(--bad)}
.note{font-size:13.5px}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
.card{display:flex;flex-direction:column;gap:6px;padding:16px;border:1px solid var(--line2);border-radius:12px;text-decoration:none!important;transition:border-color .15s,background .15s}
.card:hover{border-color:var(--line3);background:var(--bg1)}
.ct{color:var(--ink);font-weight:500}.cn{color:var(--muted);font-size:13px}
.cx{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;font-size:12px;color:var(--muted);align-items:center}.cx code{font-size:11.5px!important}
.eps{margin-top:-8px}
.ep{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px;padding:40px 0;border-top:1px solid var(--line);scroll-margin-top:64px}
.ep:first-child{border-top:0;padding-top:16px}
.ep h2{margin:0 0 10px;font-size:20px}.ep h2 a{text-decoration:none;color:var(--ink)}.ep h2 a:hover{text-decoration:underline}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:16px}
.verb{display:inline-flex;align-items:center;height:22px;padding:0 7px;border-radius:6px;background:var(--green-bg);color:var(--green-ink);font:600 11px "Geist Mono",monospace;letter-spacing:.02em}
.meta code{font-size:13px}
.desc p{margin:0 0 12px}
.ep h4{margin:24px 0 0;font-size:13px;font-weight:500;color:var(--ink);padding-bottom:8px;border-bottom:1px solid var(--line)}
.params{list-style:none;margin:0!important;padding:0!important}
.params li{padding:12px 0;border-bottom:1px solid var(--line);margin:0!important}
.pn{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.pn code{font-weight:500;font-size:13px}
.ty{font:12px "Geist Mono",monospace;color:var(--muted);word-break:break-word}
.rq{font-size:11.5px;font-weight:500;color:var(--warn)}
.pd{margin-top:4px;font-size:14px;line-height:1.6;color:var(--ink2)}
.none{font-size:14px;margin-top:12px!important}
.epr{position:relative}.epr .code{position:sticky;top:84px;margin:0}
.epr pre{max-height:520px}
@media (max-width:1280px){.dx,.dx.wide{grid-template-columns:240px minmax(0,1fr)}.dtoc{display:none}.dmain{padding:32px 40px 0}}
@media (max-width:1100px){.ep{grid-template-columns:minmax(0,1fr);gap:16px}.epr .code{position:static}}
@media (max-width:860px){.dx,.dx.wide{grid-template-columns:minmax(0,1fr)}.dside{display:none}.dmain{padding:20px 16px 0}
.dmenu{display:block;margin:0 0 20px;border:1px solid var(--line2);border-radius:10px;font-size:14px}
.dmenu summary{display:flex;align-items:center;gap:10px;height:42px;padding:0 12px;cursor:pointer;list-style:none;color:var(--ink)}.dmenu summary::-webkit-details-marker{display:none}.dmenu summary svg{width:16px;height:16px;color:var(--muted)}
.dmenu>div{padding:8px 8px 4px;border-top:1px solid var(--line2);max-height:60vh;overflow:auto}
.dhead{flex-direction:column}.dhead h1{font-size:28px}.cards{grid-template-columns:minmax(0,1fr)}}`;

const DOCS_JS = `
document.querySelectorAll('.code .copy').forEach(b=>b.onclick=async()=>{const t=b.querySelector('span');try{await navigator.clipboard.writeText(b.closest('.code').querySelector('pre').textContent);t.textContent='Copied'}catch{t.textContent='Select and copy'}setTimeout(()=>t.textContent='Copy',1500)});
(()=>{const b=document.getElementById('copypage');if(!b)return;b.onclick=async()=>{const t=b.querySelector('span');try{const r=await fetch(b.dataset.md);await navigator.clipboard.writeText(await r.text());t.textContent='Copied'}catch{t.textContent='Open Markdown'}setTimeout(()=>t.textContent='Copy page',1500)}})();
(()=>{const s=document.getElementById('dside'),sa=s&&s.querySelector('a.on');if(sa)s.scrollTop=sa.offsetTop-s.clientHeight/3})();
(()=>{const links=[...document.querySelectorAll('.dtoc a[data-id]')];if(!links.length)return;const els=links.map(a=>document.getElementById(a.dataset.id)).filter(Boolean);
const set=id=>links.forEach(a=>a.classList.toggle('on',a.dataset.id===id));
const on=()=>{let cur=els[0];for(const e of els){if(e.getBoundingClientRect().top<120)cur=e}if(cur)set(cur.id)};addEventListener('scroll',on,{passive:true});on();
})();`;
