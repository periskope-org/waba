import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeCtx } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import { toolCatalog } from "../src/mcp/server.js";
import { loadContent, ContentError, CONTENT_DIR } from "../src/site/content.js";
import { blogFeed, blogIndexMarkdown, changelogMarkdown } from "../src/site/render.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
beforeAll(async () => {
  t = await makeCtx();
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

/** A content folder with the given files ({"blog/2026-01-01-x.md": "..."}). */
function fixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "waba-content-"));
  mkdirSync(join(dir, "blog"));
  mkdirSync(join(dir, "changelog"));
  for (const [p, body] of Object.entries(files)) writeFileSync(join(dir, p), body);
  return dir;
}
const post = (title: string, date: string, extra = "") => `---\ntitle: ${title}\ndate: ${date}\nsummary: About ${title}.\nauthor: The waba.cloud team\n${extra}---\n\nBody of ${title}.\n`;
const entry = (title: string, date: string, extra = "type: added\n") => `---\ntitle: ${title}\ndate: ${date}\n${extra}---\n\nWhat changed in ${title}.\n`;
const site = (p: string) => `https://waba.example${p}`;

describe("blog and changelog content", () => {
  it("lists posts and entries newest first, and groups the changelog by month", () => {
    const dir = fixture({
      "blog/2026-11-02-older.md": post("Older", "2026-11-02"),
      "blog/2026-12-06-newest.md": post("Newest", "2026-12-06", "tags: [launch, mcp]\n"),
      "blog/2026-12-01-middle.md": post("Middle", "2026-12-01"),
      "changelog/2026-11-30-november.md": entry("November", "2026-11-30", "type: fixed\n"),
      "changelog/2026-12-05-b-second.md": entry("B second", "2026-12-05"),
      "changelog/2026-12-05-a-first.md": entry("A first", "2026-12-05", "type: changed\ntools: [message_send]\nlinks:\n  - title: Docs\n    url: /docs\n"),
    });
    try {
      const c = loadContent(dir);
      expect(c.posts.map((p) => p.slug)).toEqual(["newest", "middle", "older"]);
      expect(c.posts[0]).toMatchObject({ title: "Newest", date: "2026-12-06", tags: ["launch", "mcp"], body: "Body of Newest." });
      expect(c.changelog.map((e) => e.slug)).toEqual(["a-first", "b-second", "november"]);
      expect(c.changelog[0]).toMatchObject({ type: "changed", tools: ["message_send"], links: [{ title: "Docs", url: "/docs" }] });

      const index = blogIndexMarkdown(c.posts, site);
      expect(index.indexOf("Newest")).toBeLessThan(index.indexOf("Middle"));
      expect(index.indexOf("Middle")).toBeLessThan(index.indexOf("Older"));
      expect(index).toContain("[Newest](https://waba.example/blog/newest.md)");

      const log = changelogMarkdown(c.changelog, site);
      expect(log.indexOf("## December 2026")).toBeLessThan(log.indexOf("## November 2026"));
      expect(log.match(/^## /gm)).toHaveLength(2);
      expect(log).toContain("### Changed: A first");
      expect(log).toContain("[`message_send`](https://waba.example/docs/api/messages-and-media#message-send)");
      expect(log).toContain("[Docs](https://waba.example/docs)");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("rejects malformed files, naming the file and the problem", () => {
    const cases: [string, string, RegExp][] = [
      ["blog/2026-12-06-x.md", "title: No frontmatter\n\nBody", /frontmatter block/],
      ["blog/2026-12-06-x.md", "---\ntitle: X\ndate: 2026-12-06\nauthor: A\n---\n\nBody", /missing required field `summary`/],
      ["blog/2026-12-06-x.md", post("X", "2026-12-07"), /doesn't match the file name's date/],
      ["blog/2026-12-06-x.md", post("X", "2026-13-01").replace("2026-13-01", "2026-12-40"), /real YYYY-MM-DD/],
      ["blog/2026-12-06-x.md", post("X", "2026-12-06", "summry: typo\n"), /unknown frontmatter field `summry`/],
      ["blog/2026-12-06-x.md", post("X", "2026-12-06", "tags: [Launch]\n"), /tag "Launch"/],
      ["blog/2026-12-06-x.md", "---\ntitle: X\ndate: 2026-12-06\nsummary: S\nauthor: A\n---\n\n", /no body/],
      ["blog/2026-12-06-x.md", "---\ntitle: X\ndate: 2026-12-06\nsummary: S\nauthor: A\n---\n\n# X\n\nBody", /must not have a `# ` heading/],
      ["blog/2026-12-06-x.md", "---\ntitle: \"X\ndate: 2026-12-06\nsummary: S\nauthor: A\n---\n\nBody", /unclosed quote/],
      ["blog/Dec-6-x.md", post("X", "2026-12-06"), /YYYY-MM-DD-slug\.md/],
      ["changelog/2026-12-06-x.md", entry("X", "2026-12-06", "type: improved\n"), /type must be one of added, changed, fixed, deprecated/],
      ["changelog/2026-12-06-x.md", entry("X", "2026-12-06", ""), /missing required field `type`/],
      ["changelog/2026-12-06-x.md", entry("X", "2026-12-06", "type: added\nlinks:\n  - title: Docs\n    url: http://insecure.example\n"), /must be a site path/],
      ["changelog/2026-12-06-x.md", entry("X", "2026-12-06", "type: added\ntools: [Message Send]\n"), /isn't a tool name/],
    ];
    for (const [path, body, problem] of cases) {
      const dir = fixture({ [path]: body });
      try {
        expect(() => loadContent(dir), `${path}: ${body}`).toThrow(problem);
        expect(() => loadContent(dir)).toThrow(ContentError);
      } finally {
        rmSync(dir, { recursive: true });
      }
    }
    // Two files with the same slug.
    const dir = fixture({ "blog/2026-12-01-same.md": post("A", "2026-12-01"), "blog/2026-12-02-same.md": post("B", "2026-12-02") });
    expect(() => loadContent(dir)).toThrow(/slug `same` is already used/);
    rmSync(dir, { recursive: true });
  });

  it("fails the build's content check on bad frontmatter", () => {
    const server = fileURLToPath(new URL("..", import.meta.url));
    const run = (dir: string) => spawnSync(process.execPath, ["--import", "tsx", "src/site/check-content.ts", dir], { cwd: server, encoding: "utf8" });
    const bad = fixture({ "changelog/2026-12-06-x.md": entry("X", "2026-12-06", "type: nope\n") });
    try {
      const r = run(bad);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("changelog/2026-12-06-x.md: type must be one of");
    } finally {
      rmSync(bad, { recursive: true });
    }
    const ok = run(CONTENT_DIR);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toMatch(/content ok: \d+ blog post/);
  });

  it("the published content is valid and names only real tools", () => {
    const c = loadContent();
    expect(c.posts.length).toBeGreaterThan(0);
    expect(c.changelog.length).toBeGreaterThan(0);
    const tools = toolCatalog(t.ctx);
    for (const e of c.changelog) for (const name of e.tools) expect(tools.has(name), `${e.slug}: ${name}`).toBe(true);
  });

  it("serves the blog list, a post and the changelog as markdown, newest first", async () => {
    const c = loadContent();
    const r = await fetch(base + "/blog.md");
    expect(r.headers.get("content-type")).toMatch(/text\/markdown/);
    const index = await r.text();
    expect(index.startsWith("# Blog")).toBe(true);
    const order = c.posts.map((p) => index.indexOf(`/blog/${p.slug}.md`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(await (await fetch(base + "/blog", { headers: { accept: "text/markdown" } })).text()).toBe(index);

    const launch = await fetch(base + "/blog/introducing-waba-cloud.md");
    expect(launch.status).toBe(200);
    expect(launch.headers.get("content-type")).toMatch(/text\/markdown/);
    const md = await launch.text();
    expect(md.startsWith("# Introducing waba.cloud\n")).toBe(true);
    expect(md).toContain("AGPL-3.0");
    expect(md).toContain("](http://localhost:8080/setup)"); // site links made absolute
    expect((await fetch(base + "/blog/nope.md")).status).toBe(404);

    const log = await fetch(base + "/changelog.md");
    expect(log.headers.get("content-type")).toMatch(/text\/markdown/);
    const text = await log.text();
    expect(text.startsWith("# Changelog")).toBe(true);
    const at = c.changelog.map((e) => text.indexOf(`/changelog#${e.slug}\n`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain("## December 2026");
    expect(text).toContain("[`phone_register`](http://localhost:8080/docs/api/whatsapp-accounts-and-numbers#phone-register)");
  });

  it("sends people to the website's pages", async () => {
    for (const p of ["/blog", "/blog/introducing-waba-cloud", "/changelog"]) {
      const r = await fetch(base + p, { headers: { accept: "text/html" }, redirect: "manual" });
      expect(r.status, p).toBe(302);
      expect(r.headers.get("location"), p).toBe(`http://localhost:8080${p}`);
    }
  });

  it("publishes Atom feeds", async () => {
    for (const [p, title] of [["/blog/feed.xml", "waba.cloud blog"], ["/changelog/feed.xml", "waba.cloud changelog"]] as const) {
      const r = await fetch(base + p);
      expect(r.status, p).toBe(200);
      expect(r.headers.get("content-type"), p).toMatch(/application\/atom\+xml/);
      const xml = await r.text();
      expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">')).toBe(true);
      expect(xml).toContain(`<title>${title}</title>`);
      expect(xml).toContain(`<link rel="self" type="application/atom+xml" href="http://localhost:8080${p}"/>`);
      expect(xml.match(/<entry>/g)?.length).toBe(xml.match(/<\/entry>/g)?.length);
    }
    const blog = await (await fetch(base + "/blog/feed.xml")).text();
    expect(blog).toContain("<id>http://localhost:8080/blog/introducing-waba-cloud</id>");
    expect(blog).toContain('type="text/markdown" href="http://localhost:8080/blog/introducing-waba-cloud.md"');
    const log = await (await fetch(base + "/changelog/feed.xml")).text();
    expect(log).toMatch(/<title>(Added|Changed|Fixed|Deprecated): /);
    expect(log).toContain('<category term="fixed"/>');

    // Escaping: a title with markup stays text.
    const feed = blogFeed([{ slug: "x", title: "A <b> & \"quote\"", date: "2026-12-06", summary: "S", author: "A", tags: [], body: "B" }], site);
    expect(feed).toContain("<title>A &lt;b&gt; &amp; &quot;quote&quot;</title>");
  });

  it("lists the changelog and blog in llms.txt, and serves them as data for the website", async () => {
    const llms = await (await fetch(base + "/llms.txt")).text();
    expect(llms).toContain("## Changelog");
    expect(llms).toContain("http://localhost:8080/changelog.md");
    expect(llms).toContain("http://localhost:8080/changelog/feed.xml");
    expect(llms).toContain("## Blog");
    expect(llms).toContain("[Introducing waba.cloud](http://localhost:8080/blog/introducing-waba-cloud.md)");

    const posts = (await (await fetch(base + "/blog.json")).json()) as { posts: { slug: string; date: string; body: string }[] };
    expect(posts.posts.map((p) => p.slug)).toContain("introducing-waba-cloud");
    const postDates = posts.posts.map((p) => p.date);
    expect([...postDates].sort().reverse()).toEqual(postDates);
    const log = (await (await fetch(base + "/changelog.json")).json()) as { entries: { date: string }[] };
    const dates = log.entries.map((e) => e.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
});
