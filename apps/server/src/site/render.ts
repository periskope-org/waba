/**
 * The blog and changelog as agents read them: Markdown pages and Atom feeds. `url(path)` makes a website URL.
 */
import { groupOf } from "../mcp/catalog.js";
import type { ChangelogEntry, ChangeType, Post } from "./content.js";

type Url = (path: string) => string;

export const TYPE_LABEL: Record<ChangeType, string> = { added: "Added", changed: "Changed", fixed: "Fixed", deprecated: "Deprecated" };

/** Where a tool is documented: its group page in the API reference (message_send → /docs/api/messages-and-media#message-send). */
export const toolDocPath = (tool: string) =>
  `/docs/api/${groupOf(tool).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}#${tool.replace(/_/g, "-")}`;

/** Site-relative links become absolute, so the Markdown works outside the site. */
const absolute = (url: Url, href: string) => (href.startsWith("/") ? url(href) : href);
const absolutize = (url: Url, md: string) => md.replace(/\]\((\/[^)\s]*)\)/g, (_m, p: string) => `](${url(p)})`);

const monthOf = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function blogIndexMarkdown(posts: Post[], url: Url) {
  return `# Blog

News and guides from waba.cloud, newest first. Each post is also Markdown: add \`.md\` to its URL. Atom feed: ${url("/blog/feed.xml")}

${posts.map((p) => `- [${p.title}](${url(`/blog/${p.slug}.md`)}) (${p.date}): ${p.summary}`).join("\n")}
`;
}

export function postMarkdown(p: Post, url: Url) {
  return `# ${p.title}

${p.date} · ${p.author}${p.tags.length ? ` · ${p.tags.join(", ")}` : ""}

${p.summary}

${absolutize(url, p.body)}
`;
}

/** The "Tools:" and "Docs:" line under a changelog entry, or "". */
export function entryRefs(e: ChangelogEntry, url: Url) {
  const parts: string[] = [];
  if (e.tools.length) parts.push(`Tools: ${e.tools.map((t) => `[\`${t}\`](${url(toolDocPath(t))})`).join(", ")}`);
  if (e.links.length) parts.push(`Docs: ${e.links.map((l) => `[${l.title}](${absolute(url, l.url)})`).join(", ")}`);
  return parts.join(". ");
}

export function changelogMarkdown(entries: ChangelogEntry[], url: Url) {
  const out = [
    `# Changelog

What changed in waba.cloud (the MCP server, the HTTP API, the console and the website), newest first. Each entry says what changed and how to use it. Atom feed: ${url("/changelog/feed.xml")}`,
  ];
  let month = "";
  for (const e of entries) {
    const m = monthOf(e.date);
    if (m !== month) out.push(`## ${(month = m)}`);
    const refs = entryRefs(e, url);
    out.push(`### ${TYPE_LABEL[e.type]}: ${e.title}\n\n${e.date} · ${url(`/changelog#${e.slug}`)}\n\n${absolutize(url, e.body)}${refs ? `\n\n${refs}.` : ""}`);
  }
  return out.join("\n\n") + "\n";
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
const stamp = (date: string) => `${date}T00:00:00Z`;

function atom(o: { title: string; subtitle: string; self: string; home: string; updated: string; entries: string[] }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(o.title)}</title>
  <subtitle>${xml(o.subtitle)}</subtitle>
  <id>${xml(o.home)}</id>
  <link rel="self" type="application/atom+xml" href="${xml(o.self)}"/>
  <link rel="alternate" type="text/html" href="${xml(o.home)}"/>
  <updated>${o.updated}</updated>
  <author><name>waba.cloud</name></author>
${o.entries.join("\n")}
</feed>
`;
}

export function blogFeed(posts: Post[], url: Url) {
  return atom({
    title: "waba.cloud blog",
    subtitle: "News and guides from waba.cloud.",
    self: url("/blog/feed.xml"),
    home: url("/blog"),
    updated: stamp(posts[0]?.date ?? "2026-12-01"),
    entries: posts.map(
      (p) => `  <entry>
    <title>${xml(p.title)}</title>
    <id>${xml(url(`/blog/${p.slug}`))}</id>
    <link rel="alternate" type="text/html" href="${xml(url(`/blog/${p.slug}`))}"/>
    <link rel="alternate" type="text/markdown" href="${xml(url(`/blog/${p.slug}.md`))}"/>
    <published>${stamp(p.date)}</published>
    <updated>${stamp(p.date)}</updated>
    <author><name>${xml(p.author)}</name></author>
${p.tags.map((t) => `    <category term="${xml(t)}"/>`).join("\n")}${p.tags.length ? "\n" : ""}    <summary>${xml(p.summary)}</summary>
    <content type="text">${xml(absolutize(url, p.body))}</content>
  </entry>`,
    ),
  });
}

export function changelogFeed(entries: ChangelogEntry[], url: Url) {
  return atom({
    title: "waba.cloud changelog",
    subtitle: "What changed in waba.cloud, and how to use it.",
    self: url("/changelog/feed.xml"),
    home: url("/changelog"),
    updated: stamp(entries[0]?.date ?? "2026-12-01"),
    entries: entries.map((e) => {
      const refs = entryRefs(e, url);
      return `  <entry>
    <title>${xml(`${TYPE_LABEL[e.type]}: ${e.title}`)}</title>
    <id>${xml(url(`/changelog#${e.slug}`))}</id>
    <link rel="alternate" type="text/html" href="${xml(url(`/changelog#${e.slug}`))}"/>
    <published>${stamp(e.date)}</published>
    <updated>${stamp(e.date)}</updated>
    <category term="${e.type}"/>
    <content type="text">${xml(absolutize(url, e.body) + (refs ? `\n\n${refs}.` : ""))}</content>
  </entry>`;
    }),
  });
}
