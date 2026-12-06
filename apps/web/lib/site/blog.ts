/**
 * /blog, /blog/<slug> and /changelog, in the public site's design (lib/site): the same nav, footer, tokens and
 * prose styles as the other site pages. Content comes from the API server (lib/site/content.ts).
 */
import { esc, headCommon, SERIF } from "./theme";
import { ARTICLE_CSS, BASE_CSS, footer, nav, NAV_JS, renderMarkdown } from "./site";
import type { ChangelogEntry, ChangeType, Post } from "./content";

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const month = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const time = (d: string, label = day(d)) => `<time datetime="${esc(d)}">${esc(label)}</time>`;

const TYPE_LABEL: Record<ChangeType, string> = { added: "Added", changed: "Changed", fixed: "Fixed", deprecated: "Deprecated" };

const CSS = `${BASE_CSS}
${ARTICLE_CSS}
.col{max-width:760px;margin:0 auto;padding:80px 0 0}
.ph{padding-bottom:28px;margin-bottom:8px;border-bottom:1px solid var(--line)}
.ph h1,.post h1{font-family:Newsreader,Georgia,serif;font-weight:400;letter-spacing:-.025em;line-height:1.08;margin:0 0 14px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.ph h1{font-size:clamp(40px,6vw,56px)}
.lede{color:var(--ink2);font-size:17px;line-height:1.6;margin:0;max-width:600px}
.alts{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:18px;font-size:13px;color:var(--muted)}.alts a{display:inline-flex;align-items:center;gap:6px}.alts a:hover{color:var(--ink)}.alts svg{width:14px;height:14px}
.posts{list-style:none;margin:0;padding:0}
.posts li{border-bottom:1px solid var(--line)}
.posts a{display:grid;grid-template-columns:160px minmax(0,1fr);gap:8px 24px;padding:28px 0}
.posts time{font-size:13px;color:var(--muted);padding-top:5px;font-variant-numeric:tabular-nums}
.posts h2{margin:0 0 8px;font-size:22px;font-weight:600;letter-spacing:-.02em;line-height:1.3;color:var(--ink);transition:color .15s}
.posts p{margin:0;color:var(--ink2);font-size:15px;line-height:1.6}
.posts .go{display:inline-flex;gap:6px;margin-top:12px;font-size:13px;font-weight:500;color:var(--green-ink)}.posts .go span{transition:transform .15s}
.posts a:hover h2{color:var(--solid-hover)}.posts a:hover .go span{transform:translateX(3px)}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chips span{font-size:12px;padding:2px 9px;border-radius:99px;border:1px solid var(--line2);color:var(--muted)}
.empty{color:var(--muted);padding:40px 0}
.post{max-width:700px;margin:0 auto;padding:64px 0 0}
.back{display:inline-flex;gap:6px;font-size:13px;color:var(--muted);margin-bottom:36px}.back:hover{color:var(--ink)}
.post h1{font-size:clamp(36px,5.4vw,52px)}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;font-size:14px;color:var(--muted);margin:0 0 28px}
.post .lede{padding-bottom:32px;margin-bottom:36px;border-bottom:1px solid var(--line)}
.post .body h2{font-size:22px;letter-spacing:-.02em;font-weight:600;margin:44px 0 12px;color:var(--ink);scroll-margin-top:84px}
.post .body h3{font-size:17px;letter-spacing:-.01em;font-weight:600;margin:32px 0 10px;color:var(--ink);scroll-margin-top:84px}
.post .body p,.post .body li{font-size:16px}
.post .lede{max-width:none}
.back,.alts a,.posts a{text-decoration:none!important}
.code{position:relative;margin:0 0 16px}.code pre{margin:0;padding-right:72px;font-size:13px;line-height:1.6}
.code .copy{position:absolute;top:9px;right:9px;height:26px;padding:0 10px;border-radius:7px;border:1px solid var(--line2);background:var(--bg);color:var(--muted);font-size:12px}
.code .copy:hover{color:var(--ink);border-color:var(--line3)}.code .copy.done{color:var(--green-ink)}
.endnote{margin-top:48px;padding-top:24px;border-top:1px solid var(--line)}
.month{padding-top:40px}
.month>h2{font-size:13px;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0 0 8px}
.entry{display:grid;grid-template-columns:120px minmax(0,1fr);gap:8px 24px;padding:28px 0;border-bottom:1px solid var(--line);scroll-margin-top:72px}
.entry:last-child{border-bottom:0}
.entry .when{font-size:13px;color:var(--muted);padding-top:3px;font-variant-numeric:tabular-nums}
.entry h3{margin:10px 0 10px;font-size:19px;font-weight:600;letter-spacing:-.02em;line-height:1.35}
.entry h3 a{color:var(--ink);text-decoration:none}.entry h3 a:hover{text-decoration:underline;text-decoration-color:var(--ul);text-underline-offset:4px}
.eb h2,.eb h3{font-size:16px;font-weight:600;margin:20px 0 8px}.eb>:last-child{margin-bottom:0}
.entry p,.entry li{font-size:15px}
.type{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:6px;font-size:12px;font-weight:500;border:1px solid var(--line2);background:var(--bg1);color:var(--ink2)}
.type.added{background:var(--green-bg);border-color:transparent;color:var(--green-ink)}
.type.deprecated{background:var(--warn-bg);border-color:transparent;color:var(--warn)}
.refs{margin-top:14px;font-size:13.5px;color:var(--muted);line-height:1.9}
.refs b{font-weight:500;color:var(--ink2);margin-right:4px}
.refs a{color:var(--ink2);text-decoration:none}.refs a:hover{color:var(--ink)}
.refs code{font-size:12px}
@media (max-width:640px){.col{padding-top:48px}.post{padding-top:40px}.posts a{grid-template-columns:1fr;gap:6px}.posts time{padding:0}.entry{grid-template-columns:1fr;gap:0}.entry .when{padding:0}.lede{font-size:16px}.post .body p,.post .body li{font-size:15.5px}}`;

const FEED_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6" cy="18" r="1.2" fill="currentColor"/></svg>`;
const MD_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 15V9l2.5 3L12 9v6M16 9v6m-2-2 2 2 2-2"/></svg>`;
const alts = (md: string, feed: string) => `<div class="alts"><a href="${feed}">${FEED_ICON}Atom feed</a><a href="${md}">${MD_ICON}Markdown for agents</a></div>`;

/** The copy button renderMarkdown puts on code blocks. */
const COPY_JS = `document.querySelectorAll('.code .copy').forEach(b=>{b.textContent='Copy';b.onclick=async()=>{try{await navigator.clipboard.writeText(b.previousElementSibling.textContent);b.textContent='Copied';b.classList.add('done')}catch{b.textContent='Select and copy'}setTimeout(()=>{b.textContent='Copy';b.classList.remove('done')},1500)}});`;

function page(o: { title: string; description: string; md: string; feed: string; body: string }) {
  return `<!doctype html><html lang="en"><head>${headCommon(o.title, o.description)}${SERIF}
<link rel="alternate" type="text/markdown" href="${o.md}">
<link rel="alternate" type="application/atom+xml" href="${o.feed}">
<style>${CSS}</style></head><body>
${nav()}
<main class="wrap">${o.body}</main>
${footer()}
<script>${NAV_JS}
${COPY_JS}</script>
</body></html>`;
}

export function blogIndexPage(posts: Post[]) {
  const list = posts.length
    ? `<ol class="posts">${posts
        .map(
          (p) => `<li><a href="/blog/${esc(p.slug)}">${time(p.date)}<div><h2>${esc(p.title)}</h2><p>${esc(p.summary)}</p><span class="go">Read <span>→</span></span></div></a></li>`,
        )
        .join("")}</ol>`
    : `<p class="empty">No posts yet.</p>`;
  return page({
    title: "Blog · waba.cloud",
    description: "News and guides from waba.cloud, the open-source WhatsApp Cloud API for developers and their AI agents.",
    md: "/blog.md",
    feed: "/blog/feed.xml",
    body: `<div class="col"><header class="ph"><h1>Blog</h1><p class="lede">News and guides from waba.cloud, the open-source WhatsApp Cloud API for developers and their AI agents.</p>${alts("/blog.md", "/blog/feed.xml")}</header>${list}</div>`,
  });
}

export function blogPostPage(p: Post) {
  const md = `/blog/${p.slug}.md`;
  return page({
    title: `${p.title} · waba.cloud`,
    description: p.summary,
    md,
    feed: "/blog/feed.xml",
    body: `<article class="post"><a class="back" href="/blog">← Blog</a>
<h1>${esc(p.title)}</h1>
<div class="meta">${time(p.date)}<span aria-hidden="true">·</span><span>${esc(p.author)}</span>${p.tags.length ? `<span class="chips">${p.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</span>` : ""}</div>
<p class="lede">${esc(p.summary)}</p>
<div class="body">${renderMarkdown(p.body)}</div>
<div class="endnote">${alts(md, "/blog/feed.xml")}</div></article>`,
  });
}

function entryHtml(e: ChangelogEntry) {
  const refs = [
    e.tool_links.length ? `<div><b>Tools</b> ${e.tool_links.map((t) => `<a href="${esc(t.href)}"><code>${esc(t.name)}</code></a>`).join(" ")}</div>` : "",
    e.links.length ? `<div><b>Docs</b> ${e.links.map((l) => `<a href="${esc(l.url)}"${/^https?:/.test(l.url) ? ' rel="noopener" target="_blank"' : ""}>${esc(l.title)} →</a>`).join(" · ")}</div>` : "",
  ].join("");
  return `<article class="entry" id="${esc(e.slug)}"><div class="when">${time(e.date, shortDay(e.date))}</div><div>
<span class="type ${e.type}">${TYPE_LABEL[e.type]}</span>
<h3><a href="#${esc(e.slug)}">${esc(e.title)}</a></h3>
<div class="eb">${renderMarkdown(e.body)}</div>${refs ? `<div class="refs">${refs}</div>` : ""}</div></article>`;
}

export function changelogPage(entries: ChangelogEntry[]) {
  const months: { name: string; items: ChangelogEntry[] }[] = [];
  for (const e of entries) {
    const name = month(e.date);
    if (months.at(-1)?.name !== name) months.push({ name, items: [] });
    months.at(-1)!.items.push(e);
  }
  return page({
    title: "Changelog · waba.cloud",
    description: "What changed in waba.cloud: the MCP server, the HTTP API, the console and the website.",
    md: "/changelog.md",
    feed: "/changelog/feed.xml",
    body: `<div class="col"><header class="ph"><h1>Changelog</h1><p class="lede">What changed in waba.cloud (the MCP server, the HTTP API, the console and the website) and how to use it. Newest first.</p>${alts("/changelog.md", "/changelog/feed.xml")}</header>
${months.length ? months.map((m) => `<section class="month" aria-label="${esc(m.name)}"><h2>${esc(m.name)}</h2>${m.items.map(entryHtml).join("")}</section>`).join("") : `<p class="empty">Nothing yet.</p>`}</div>`,
  });
}
