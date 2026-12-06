/**
 * The blog and changelog: Markdown files with frontmatter in apps/web/content (format: apps/web/content/README.md).
 * Read once at startup. Anything malformed throws a ContentError naming the file, so `yarn build` (which runs
 * check-content) and server startup both fail instead of publishing a broken post.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** apps/web/content, from src/site or dist/site. */
export const CONTENT_DIR = fileURLToPath(new URL("../../../web/content", import.meta.url));

export const CHANGE_TYPES = ["added", "changed", "fixed", "deprecated"] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export interface Post {
  slug: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  summary: string;
  author: string;
  tags: string[];
  body: string;
}

export interface ChangelogEntry {
  slug: string;
  title: string;
  date: string;
  type: ChangeType;
  /** MCP tool names this change touches; linked to the API reference. */
  tools: string[];
  links: { title: string; url: string }[];
  body: string;
}

export interface Content {
  posts: Post[];
  changelog: ChangelogEntry[];
}

export class ContentError extends Error {
  constructor(
    readonly file: string,
    problem: string,
  ) {
    super(`${file}: ${problem}`);
    this.name = "ContentError";
  }
}

type Value = string | string[] | Record<string, string>[];

/**
 * The YAML subset the README describes: `key: value` (optionally quoted), inline lists `[a, b]`, and block
 * lists of strings (`- a`) or of small maps (`- title: …` with `url: …` on the next, indented line).
 */
export function parseFrontmatter(src: string, file: string): { data: Record<string, Value>; body: string } {
  const text = src.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new ContentError(file, "must start with a frontmatter block between two `---` lines");
  const lines = m[1]!.split("\n");
  const data: Record<string, Value> = {};
  const scalar = (raw: string, line: number) => {
    const v = raw.trim();
    const q = /^(["'])(.*)\1$/.exec(v);
    if (q) return q[2]!;
    if (/^["']/.test(v)) throw new ContentError(file, `frontmatter line ${line}: unclosed quote`);
    return v;
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const n = i + 1;
    i++;
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const kv = /^([a-z_]+):(?:\s+(.*))?$/.exec(line);
    if (!kv) throw new ContentError(file, `frontmatter line ${n} isn't \`key: value\`: ${JSON.stringify(line)}`);
    const key = kv[1]!;
    if (key in data) throw new ContentError(file, `\`${key}\` appears twice in the frontmatter`);
    const rest = (kv[2] ?? "").trim();
    if (rest.startsWith("[")) {
      if (!rest.endsWith("]")) throw new ContentError(file, `frontmatter line ${n}: a list must close with ]`);
      const inner = rest.slice(1, -1).trim();
      data[key] = inner ? inner.split(",").map((s) => scalar(s, n)) : [];
      continue;
    }
    if (rest) {
      data[key] = scalar(rest, n);
      continue;
    }
    // A block list.
    const items: string[] = [];
    const maps: Record<string, string>[] = [];
    while (i < lines.length && /^\s+-\s/.test(lines[i]!)) {
      const item = lines[i]!.replace(/^\s+-\s+/, "");
      const ln = i + 1;
      i++;
      const pair = /^([a-z_]+):\s+(.*)$/.exec(item);
      if (!pair) {
        items.push(scalar(item, ln));
        continue;
      }
      const map: Record<string, string> = { [pair[1]!]: scalar(pair[2]!, ln) };
      while (i < lines.length && /^\s{3,}[a-z_]+:\s/.test(lines[i]!)) {
        const p = /^\s+([a-z_]+):\s+(.*)$/.exec(lines[i]!)!;
        map[p[1]!] = scalar(p[2]!, i + 1);
        i++;
      }
      maps.push(map);
    }
    if (items.length && maps.length) throw new ContentError(file, `\`${key}\` mixes plain items and \`name: value\` items`);
    if (!items.length && !maps.length) throw new ContentError(file, `\`${key}\` has no value`);
    data[key] = maps.length ? maps : items;
  }
  return { data, body: m[2]!.trim() };
}

const FILE_RE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

function realDate(s: string) {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Shared checks: file name, known keys, required strings, the date, and the body. */
function readEntry(dir: string, name: string, kind: string, allowed: Record<string, "string" | "list" | "links">, required: string[]) {
  const file = `${kind}/${name}`;
  const fm = FILE_RE.exec(name);
  if (!fm) throw new ContentError(file, "file name must be YYYY-MM-DD-slug.md (lowercase letters, digits and hyphens)");
  const { data, body } = parseFrontmatter(readFileSync(join(dir, name), "utf8"), file);
  for (const k of Object.keys(data)) if (!(k in allowed)) throw new ContentError(file, `unknown frontmatter field \`${k}\` (allowed: ${Object.keys(allowed).join(", ")})`);
  for (const k of required) if (data[k] === undefined || data[k] === "") throw new ContentError(file, `missing required field \`${k}\``);
  for (const [k, v] of Object.entries(data)) {
    const want = allowed[k]!;
    if (want === "string" && typeof v !== "string") throw new ContentError(file, `\`${k}\` must be a single value`);
    if (want === "list" && !(Array.isArray(v) && v.every((x) => typeof x === "string"))) throw new ContentError(file, `\`${k}\` must be a list like [a, b]`);
    if (want === "links" && !(Array.isArray(v) && v.every((x) => typeof x === "object"))) throw new ContentError(file, `\`${k}\` must be a list of \`- title: …\` / \`url: …\` items`);
  }
  const date = data.date as string;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !realDate(date)) throw new ContentError(file, `date must be a real YYYY-MM-DD date, got ${JSON.stringify(date)}`);
  if (date !== fm[1]) throw new ContentError(file, `date ${date} doesn't match the file name's date ${fm[1]}`);
  if (!body) throw new ContentError(file, "has no body after the frontmatter");
  if (/^# /m.test(body.replace(/```[\s\S]*?```/g, ""))) throw new ContentError(file, "the body must not have a `# ` heading; the title comes from the frontmatter (start sections at `## `)");
  return { slug: fm[2]!, data, body, file };
}

const newestFirst = <T extends { date: string; slug: string }>(a: T, b: T) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1);

const mdFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).sort() : []);

function unique(items: { slug: string; file: string }[]) {
  const seen = new Map<string, string>();
  for (const it of items) {
    const prev = seen.get(it.slug);
    if (prev) throw new ContentError(it.file, `slug \`${it.slug}\` is already used by ${prev}`);
    seen.set(it.slug, it.file);
  }
}

export function loadContent(dir = CONTENT_DIR): Content {
  const blogDir = join(dir, "blog");
  const posts = mdFiles(blogDir).map((name) => {
    const e = readEntry(blogDir, name, "blog", { title: "string", date: "string", summary: "string", author: "string", tags: "list" }, ["title", "date", "summary", "author"]);
    const tags = (e.data.tags as string[] | undefined) ?? [];
    for (const t of tags) if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t)) throw new ContentError(e.file, `tag ${JSON.stringify(t)} must be lowercase letters, digits and hyphens`);
    return { ...e, post: { slug: e.slug, title: e.data.title as string, date: e.data.date as string, summary: e.data.summary as string, author: e.data.author as string, tags, body: e.body } };
  });
  unique(posts);

  const logDir = join(dir, "changelog");
  const entries = mdFiles(logDir).map((name) => {
    const e = readEntry(logDir, name, "changelog", { title: "string", date: "string", type: "string", tools: "list", links: "links" }, ["title", "date", "type"]);
    const type = e.data.type as string;
    if (!(CHANGE_TYPES as readonly string[]).includes(type)) throw new ContentError(e.file, `type must be one of ${CHANGE_TYPES.join(", ")}, got ${JSON.stringify(type)}`);
    const tools = (e.data.tools as string[] | undefined) ?? [];
    for (const t of tools) if (!/^[a-z][a-z0-9_]*$/.test(t)) throw new ContentError(e.file, `tool ${JSON.stringify(t)} isn't a tool name like message_send`);
    const links = ((e.data.links as Record<string, string>[] | undefined) ?? []).map((l) => {
      if (Object.keys(l).sort().join() !== "title,url" || !l.title || !l.url) throw new ContentError(e.file, "each link needs exactly `title` and `url`");
      if (!/^(\/[^\s]*|https:\/\/[^\s]+)$/.test(l.url)) throw new ContentError(e.file, `link url ${JSON.stringify(l.url)} must be a site path (/docs/…) or an https:// URL`);
      return { title: l.title, url: l.url };
    });
    return { ...e, entry: { slug: e.slug, title: e.data.title as string, date: e.data.date as string, type: type as ChangeType, tools, links, body: e.body } };
  });
  unique(entries);

  return { posts: posts.map((p) => p.post).sort(newestFirst), changelog: entries.map((e) => e.entry).sort(newestFirst) };
}
