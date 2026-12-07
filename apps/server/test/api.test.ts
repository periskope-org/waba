import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import { z } from "zod";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import { buildApp } from "../src/http/app.js";
import * as access from "../src/core/access.js";
import { toolCatalog } from "../src/mcp/server.js";
import { exampleBody, apiReferenceMarkdown, anchor } from "../src/mcp/catalog.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
let key: string;
let readOnlyKey: string;
beforeAll(async () => {
  t = await makeCtx();
  const actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId);
  key = (await access.createApiKey(t.ctx, actor.workspaceId, "test")).apiKey;
  readOnlyKey = (await access.createApiKey(t.ctx, actor.workspaceId, "read", ["whatsapp.read"])).apiKey;
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

const call = (tool: string, body: unknown, k: string | null = key) =>
  fetch(`${base}/v1/${tool}`, { method: "POST", headers: { "content-type": "application/json", ...(k ? { authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify(body) });

describe("HTTP API", () => {
  it("runs a tool with an API key and returns its result", async () => {
    const r = await call("workspace_get", {});
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.workspace).toBeTruthy();
  });

  it("returns errors in one shape", async () => {
    const none = await call("workspace_get", {}, null);
    expect(none.status).toBe(401);
    expect((await none.json()).error.code).toBe("unauthenticated");

    const bad = await call("workspace_get", {}, "wk_live_nope");
    expect(bad.status).toBe(401);
    expect((await bad.json()).error.code).toBe("unauthenticated");

    const unknown = await call("no_such_tool", {});
    expect(unknown.status).toBe(404);
    const u = (await unknown.json()).error;
    expect(u.code).toBe("unknown_tool");
    expect(u.hint).toContain("http://localhost:8080/docs/api");

    const invalid = await call("message_send", { to: 5, surprise: true });
    expect(invalid.status).toBe(400);
    const e = (await invalid.json()).error;
    expect(e.code).toBe("invalid_request");
    expect(e.details.issues.length).toBeGreaterThan(0);
    expect(e.hint).toBe("See http://localhost:8080/docs/api#message-send.");

    const scoped = await call("webhook_list", {}, readOnlyKey);
    expect(scoped.status).toBe(403);
  });

  it("lists every tool with its JSON Schema", async () => {
    const j = await (await fetch(`${base}/v1/tools`)).json();
    const tools = toolCatalog(t.ctx);
    expect(j.tools.map((x: { name: string }) => x.name)).toEqual([...tools.keys()]);
    const send = j.tools.find((x: { name: string }) => x.name === "message_send");
    expect(send.http).toEqual({ method: "POST", path: "/v1/message_send" });
    expect(send.input_schema.required).toContain("to");
  });
});

describe("API reference", () => {
  const tools = toolCatalog({} as never);

  it("has a valid example request for every tool", () => {
    for (const [name, def] of tools) {
      const r = z.object(def.input).strict().safeParse(exampleBody(name, def));
      expect(r.success, `${name}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
    }
  });

  it("documents every tool on the page, with an anchor", async () => {
    const md = apiReferenceMarkdown(tools, "https://waba.cloud", "https://waba.cloud/mcp", ["https://mcp.waba.cloud"]);
    for (const name of tools.keys()) {
      expect(md).toContain(`### ${name}\n`);
      expect(md).toContain(`(#${anchor(name)})`);
    }
    // Team tools have their own section, right after the workspace tools.
    expect(md).toContain("- **Team:** [team_list](#team-list), [team_invite](#team-invite), [team_resend_invite](#team-resend-invite), [team_set_role](#team-set-role), [team_remove](#team-remove)");
    expect(md.indexOf("## Team\n")).toBeGreaterThan(md.indexOf("## Workspace, console and API keys\n"));
    expect(md).toContain("### workspace_rename\n");
    const served = await fetch(`${base}/docs/api.md`);
    expect(served.headers.get("content-type")).toMatch(/markdown/);
    const body = await served.text();
    expect(body).toContain("### message_send\n");
    expect(body).toContain("curl http://localhost:8080/v1/message_send");
    const page = await fetch(`${base}/docs/api`, { headers: { accept: "text/html" }, redirect: "manual" });
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe("http://localhost:8080/docs/api");
  });

  it("serves the reference as data for the docs site: every tool once, with parameters and an example", async () => {
    const r = (await (await fetch(`${base}/docs/reference.json`)).json()) as {
      groups: { name: string; slug: string; tools: { name: string; params: { name: string; type: string; required: boolean }[]; example: string }[] }[];
      events: { type: string }[];
      cookbooks: { name: string; label: string; topic: string }[];
    };
    const names = r.groups.flatMap((g) => g.tools.map((t) => t.name));
    expect(names.sort()).toEqual([...tools.keys()].sort());
    expect(r.groups[0]!.slug).toBe("workspace-console-and-api-keys");
    const send = r.groups.flatMap((g) => g.tools).find((t) => t.name === "message_send")!;
    expect(send.params.find((p) => p.name === "to")).toMatchObject({ required: true });
    expect(send.example).toContain("curl http://localhost:8080/v1/message_send");
    expect(r.groups.flatMap((g) => g.tools).every((t) => t.params.every((p) => !p.type.includes("\\")))).toBe(true);
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.cookbooks.map((c) => c.name)).toContain("campaigns");
    expect(r.cookbooks.every((c) => c.label && c.topic)).toBe(true);
  });
});
