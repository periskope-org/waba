import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generateApiDocs, mdxText, OUT_DIR } from "../scripts/gen-api-docs.js";
import { toolCatalog } from "../src/mcp/server.js";
import { apiDocsPath } from "../src/mcp/catalog.js";

describe("waba.cloud/docs API reference", () => {
  const files = generateApiDocs();

  it("is up to date (run `yarn workspace server gen:docs`)", () => {
    expect(readdirSync(OUT_DIR).sort()).toEqual([...files.keys()].sort());
    for (const [name, body] of files) expect(readFileSync(join(OUT_DIR, name), "utf8"), `${name} is stale`).toBe(body);
  });

  it("documents every tool", () => {
    const all = [...files.values()].join("\n");
    for (const name of toolCatalog({} as never).keys()) expect(all).toContain(`## ${name}\n`);
  });

  it("links each tool to the page that documents it", () => {
    for (const name of toolCatalog({} as never).keys()) {
      const [page, anchor] = apiDocsPath(name).replace(/^\/api\//, "").split("#");
      expect(files.get(`${page}.mdx`), name).toContain(`## ${anchor}\n`);
    }
  });

  it("escapes MDX outside code spans", () => {
    expect(mdxText("Hi {{1}} <b> `{{2}} <i>`")).toBe("Hi \\{\\{1\\}\\} &lt;b&gt; `{{2}} <i>`");
  });
});
