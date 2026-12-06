import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace } from "./helpers.js";
import { scriptedModel, toolResults, type Script } from "./mock-model.js";
import { buildApp } from "../src/http/app.js";
import * as sessions from "../src/core/sessions.js";
import * as team from "../src/core/team.js";
import * as access from "../src/core/access.js";
import { schema } from "../src/db/client.js";
import { runTool } from "../src/mcp/kit.js";
import { toolCatalog } from "../src/mcp/server.js";
import { resolveModel } from "../src/core/agent-models.js";
import { linkFor } from "../src/core/agent.js";
import { changeSummary } from "../src/core/agent-summary.js";
import { loadConfig } from "../src/config.js";
import type { Actor } from "../src/context.js";
import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server | undefined;
let base: string;
let actor: Actor;
let owner: string;
let calls: LanguageModelV4CallOptions[];

const cookieFor = async (email: string, workspaceId: string) => `${sessions.SESSION_COOKIE}=${await sessions.createSession(t.ctx, { email, workspaceId, via: "email" })}`;

async function start(script: Script | null) {
  if (script) {
    const m = scriptedModel(script);
    t.ctx.agentModel = m.model;
    calls = m.calls;
  } else t.ctx.agentModel = null;
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server!.address() as { port: number }).port}/api/console/agent`;
}

beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  owner = await cookieFor("owner@acme.test", actor.workspaceId);
});
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
  await t.close();
});

const post = (path: string, body: unknown = {}, cookie = owner, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: "POST", headers: { cookie, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

type Ev = { type: string; [k: string]: any };
async function events(r: Response): Promise<Ev[]> {
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toMatch(/application\/x-ndjson/);
  return (await r.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}
const newThread = async (cookie = owner) => (await (await post("/threads", {}, cookie)).json()).thread.id as string;
const say = async (thread: string, text: string, cookie = owner) => events(await post(`/threads/${thread}/messages`, { text }, cookie));
const textOf = (evs: Ev[]) => evs.filter((e) => e.type === "text").map((e) => e.text).join("");

describe("console assistant: availability and auth", () => {
  it("answers 503 agent_unavailable without a model key", async () => {
    await start(null);
    const r = await fetch(base + "/threads", { headers: { cookie: owner } });
    expect(r.status).toBe(503);
    expect((await r.json()).error).toEqual({ code: "agent_unavailable", message: "The assistant isn't configured on this server." });
  });

  it("resolves the model from AGENT_MODEL only when that provider has a key", () => {
    const cfg = (env: Record<string, string>) => loadConfig({ NODE_ENV: "test", ENCRYPTION_KEY: "x", ...env } as NodeJS.ProcessEnv);
    expect(cfg({}).AGENT_MODEL).toBe("google:gemini-3.8-flash");
    expect(resolveModel(cfg({}))).toBeNull();
    expect(resolveModel(cfg({ ANTHROPIC_API_KEY: "k" }))).toBeNull();
    expect(resolveModel(cfg({ GOOGLE_GENERATIVE_AI_API_KEY: "k" }))?.modelId).toBe("gemini-3.8-flash");
    const s = resolveModel(cfg({ AGENT_MODEL: "anthropic:claude-sonnet-5-5", ANTHROPIC_API_KEY: "k" }));
    expect([s?.provider, s?.modelId]).toEqual(["anthropic", "claude-sonnet-5-5"]);
    expect(resolveModel(cfg({ AGENT_MODEL: "deepseek:deepseek-flash", DEEPSEEK_API_KEY: "k" }))?.provider).toBe("deepseek");
    // Vertex needs no key, only the Google Cloud project (it signs in as the service's identity).
    expect(resolveModel(cfg({ AGENT_MODEL: "vertex:gemini-3.8-flash" }))).toBeNull();
    const v = resolveModel(cfg({ AGENT_MODEL: "vertex:gemini-3.8-flash", GOOGLE_VERTEX_PROJECT: "p" }));
    expect(v?.provider).toBe("vertex");
    expect(v?.providerOptions).toHaveProperty("vertex");
    expect(() => cfg({ AGENT_MODEL: "openai:gpt" })).toThrow(/AGENT_MODEL/);
  });

  it("needs a session, JSON, and the same origin", async () => {
    await start([{ text: "Hi." }]);
    expect((await fetch(base + "/threads")).status).toBe(401);
    const evil = await post("/threads", {}, owner, { origin: "https://evil.test" });
    expect(evil.status).toBe(403);
    expect((await evil.json()).error.code).toBe("forbidden");
    const form = await fetch(base + "/threads", { method: "POST", headers: { cookie: owner, "content-type": "text/plain" }, body: "{}" });
    expect(form.status).toBe(403);
    const thread = await newThread();
    const cross = await post(`/threads/${thread}/messages`, { text: "hi" }, owner, { origin: "https://evil.test" });
    expect(cross.status).toBe(403);
  });

  it("keeps threads private to the person", async () => {
    await start([{ text: "Hi." }]);
    const thread = await newThread();
    await say(thread, "hello");
    await team.inviteMember(t.ctx, actor.workspaceId, { email: "owner@acme.test", role: "owner" }, { email: "mia@acme.test", role: "member" });
    const mia = await cookieFor("mia@acme.test", actor.workspaceId);
    expect((await fetch(`${base}/threads/${thread}`, { headers: { cookie: mia } })).status).toBe(404);
    const mine = await (await fetch(`${base}/threads`, { headers: { cookie: owner } })).json();
    expect(mine.threads.map((x: { id: string; title: string }) => [x.id, x.title])).toEqual([[thread, "hello"]]);
  });
});

describe("console assistant: tools", () => {
  it("runs read-only tools straight away, logs them like MCP, and replays the model's messages unchanged", async () => {
    await start([
      { reasoning: { text: "Look up the team.", signature: "sig-1" }, calls: [{ name: "team_list", input: {} }] },
      (prompt) => {
        const r = toolResults(prompt).at(-1)!;
        const members = (r.output as { type: "json"; value: { members: { email: string }[] } }).value.members;
        return { text: `You have ${members.length} member: ${members[0]!.email}.` };
      },
    ]);
    const thread = await newThread();
    const evs = await say(thread, "Who's on my team?");
    expect(evs.find((e) => e.type === "tool")).toMatchObject({ name: "team_list", label: "Checked team members", ok: true });
    expect(textOf(evs)).toBe("You have 1 member: owner@acme.test.");
    expect(evs.at(-1)).toEqual({ type: "done", changed: false });

    // The second call replays the first response as-is: reasoning with its provider signature, then the call.
    const replayed = calls[1]!.prompt.find((m) => m.role === "assistant")!;
    expect(replayed.content[0]).toMatchObject({ type: "reasoning", text: "Look up the team.", providerOptions: { anthropic: { signature: "sig-1" } } });
    expect(replayed.content[1]).toMatchObject({ type: "tool-call", toolName: "team_list" });
    // Same system prompt and tools on every call (cache-friendly).
    expect(calls[1]!.prompt[0]).toEqual(calls[0]!.prompt[0]);
    expect(calls[1]!.tools?.map((x) => x.name)).toEqual([...toolCatalog(t.ctx).keys()]);

    const [logged] = await t.ctx.db.select().from(schema.apiRequests).where(eq(schema.apiRequests.operation, "team_list"));
    expect(logged).toMatchObject({ via: "console_agent", credentialId: "owner@acme.test", ok: true });

    const view = await (await fetch(`${base}/threads/${thread}`, { headers: { cookie: owner } })).json();
    expect(view.items.map((i: { kind: string }) => i.kind)).toEqual(["user", "tool", "assistant"]);
  });

  it("saves setup answers straight away, without an approval card", async () => {
    await start([
      { calls: [{ name: "setup_profile_set", input: { number_situation: "on_business_app" } }] },
      () => ({ text: "Got it." }),
    ]);
    const thread = await newThread();
    const evs = await say(thread, "It's on the WhatsApp Business app");
    expect(evs.find((e) => e.type === "pending_action")).toBeUndefined();
    expect(evs.find((e) => e.type === "tool")).toMatchObject({ name: "setup_profile_set", label: "Noted your answers", ok: true });
    expect(textOf(evs)).toBe("Got it.");
    const view = await (await fetch(`${base}/threads/${thread}`, { headers: { cookie: owner } })).json();
    expect(view.items.map((i: { kind: string }) => i.kind)).toEqual(["user", "tool", "assistant"]);
  });

  it("shows the signup link from onboarding_start as a button", () => {
    expect(linkFor("onboarding_start", { type: "json", value: { url: "https://waba.cloud/onboard/onb_x" } })).toEqual({ label: "Open WhatsApp signup", url: "https://waba.cloud/onboard/onb_x" });
    expect(linkFor("team_list", { type: "json", value: { url: "https://x" } })).toBeUndefined();
    expect(linkFor("onboarding_start", { type: "error-text", value: "nope" })).toBeUndefined();
  });

  it("names the number people know in approval lines, not Meta's id", () => {
    const numbers = new Map([["222", "+91 98107 08044"]]);
    const input = { to: "+919537851844", phone_number_id: "222", message: { type: "text", text: "hello there" } };
    expect(changeSummary("message_send", undefined, input, numbers)).toBe("Send a text message to +919537851844 from +91\u00a098107\u00a008044");
    expect(changeSummary("message_send", undefined, { ...input, phone_number_id: "999" }, numbers)).toBe("Send a text message to +919537851844 from 999");
    expect(changeSummary("message_send", undefined, { to: "+919537851844", message: { type: "image" } })).toBe("Send an image message to +919537851844");
  });

  it("pauses a change for approval, runs it on approve, and gives the model the result", async () => {
    await start([
      { text: "I'll invite jane@acme.test as an admin.", calls: [{ name: "team_invite", input: { email: "jane@acme.test", role: "admin" }, id: "call_inv" }] },
      (prompt) => {
        const r = toolResults(prompt).at(-1)!;
        return { text: r.output.type === "json" ? "Done, the invite is on its way." : "That didn't work." };
      },
    ]);
    const thread = await newThread();
    const evs = await say(thread, "Invite jane@acme.test as admin");
    expect(evs.find((e) => e.type === "pending_action")).toEqual({
      type: "pending_action",
      id: "call_inv",
      name: "team_invite",
      input: { email: "jane@acme.test", role: "admin" },
      summary: "Invite jane@acme.test as admin",
    });
    expect(evs.at(-1)).toEqual({ type: "done", changed: false });
    expect(calls).toHaveLength(1);
    expect(await team.membership(t.ctx, actor.workspaceId, "jane@acme.test")).toBeUndefined();
    const pending = await (await fetch(`${base}/threads/${thread}`, { headers: { cookie: owner } })).json();
    expect(pending.items.at(-1)).toMatchObject({ kind: "action", status: "pending", summary: "Invite jane@acme.test as admin" });

    const done = await events(await post(`/threads/${thread}/approve`, { action_id: "call_inv" }));
    expect(done.find((e) => e.type === "action_result")).toEqual({ type: "action_result", id: "call_inv", status: "done" });
    expect(textOf(done)).toBe("Done, the invite is on its way.");
    expect(done.at(-1)).toEqual({ type: "done", changed: true });
    expect((await team.membership(t.ctx, actor.workspaceId, "jane@acme.test"))?.role).toBe("admin");
    expect(t.mailer.sent.at(-1)?.to).toBe("jane@acme.test");
    const [a] = await t.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "team.invited"));
    expect(a).toMatchObject({ actor: "console_agent:owner@acme.test", target: "jane@acme.test", detail: { role: "admin" } });

    // Can't approve twice.
    const again = await post(`/threads/${thread}/approve`, { action_id: "call_inv" });
    expect(again.status).toBe(409);
  });

  it("turns a rejection into an error result saying the person declined", async () => {
    await start([
      { calls: [{ name: "team_remove", input: { member: "owner@acme.test", confirm: true }, id: "call_rm" }] },
      (prompt) => {
        const r = toolResults(prompt).at(-1)!;
        expect(r.output).toMatchObject({ type: "error-text", value: expect.stringContaining("declined") });
        return { text: "OK, I won't." };
      },
    ]);
    const thread = await newThread();
    const evs = await say(thread, "Remove me");
    expect(evs.find((e) => e.type === "pending_action")?.summary).toBe("Remove owner@acme.test from the team");
    const no = await events(await post(`/threads/${thread}/reject`, { action_id: "call_rm" }));
    expect(no.find((e) => e.type === "action_result")).toEqual({ type: "action_result", id: "call_rm", status: "declined" });
    expect(textOf(no)).toBe("OK, I won't.");
    expect(await team.membership(t.ctx, actor.workspaceId, "owner@acme.test")).toBeDefined();
    const view = await (await fetch(`${base}/threads/${thread}`, { headers: { cookie: owner } })).json();
    expect(view.items.find((i: { kind: string }) => i.kind === "action").status).toBe("declined");
  });

  it("declines waiting changes when the person moves on", async () => {
    await start([{ calls: [{ name: "workspace_rename", input: { name: "Nope" }, id: "call_ren" }] }, { text: "Sure, what else?" }]);
    const thread = await newThread();
    await say(thread, "Rename the workspace to Nope");
    const evs = await say(thread, "Actually, never mind");
    expect(evs[0]).toEqual({ type: "action_result", id: "call_ren", status: "declined" });
    expect((await access.getWorkspace(t.ctx, actor.workspaceId)).name).not.toBe("Nope");
  });

  it("a member can't invite: the tool refuses with the console's rule", async () => {
    await team.inviteMember(t.ctx, actor.workspaceId, { email: "owner@acme.test", role: "owner" }, { email: "mia@acme.test", role: "member" });
    const mia = await cookieFor("mia@acme.test", actor.workspaceId);
    await start([
      { calls: [{ name: "team_invite", input: { email: "x@acme.test", role: "member" }, id: "call_x" }] },
      { text: "Only owners and admins can invite." },
      { calls: [{ name: "webhook_list", input: {} }] },
      { text: "You can't see webhook settings." },
    ]);
    const thread = await newThread(mia);
    await say(thread, "invite x@acme.test as member", mia);
    const evs = await events(await post(`/threads/${thread}/approve`, { action_id: "call_x" }, mia));
    expect(evs.find((e) => e.type === "action_result")).toEqual({ type: "action_result", id: "call_x", status: "failed", error: "Only owners and admins can invite people." });
    expect(await team.membership(t.ctx, actor.workspaceId, "x@acme.test")).toBeUndefined();
    // Members get read-only scopes, as in the console: a settings read needs webhooks.manage.
    const hooks = await say(thread, "list webhooks", mia);
    expect(hooks.find((e) => e.type === "tool")).toMatchObject({ name: "webhook_list", ok: false });
    const [log] = await t.ctx.db.select().from(schema.apiRequests).where(eq(schema.apiRequests.operation, "webhook_list"));
    expect(log).toMatchObject({ via: "console_agent", credentialId: "mia@acme.test", ok: false, errorCode: "insufficient_scope" });
  });

  it("refuses invalid tool input without running it", async () => {
    await start([{ calls: [{ name: "team_invite", input: { email: "jane@acme.test" }, id: "call_bad" }] }, { text: "Which role?" }]);
    const thread = await newThread();
    const evs = await say(thread, "invite jane");
    const a = evs.find((e) => e.type === "pending_action");
    // Invalid input still waits for approval (it's a write); approving reports the validation error.
    expect(a?.id).toBe("call_bad");
    const r = await events(await post(`/threads/${thread}/approve`, { action_id: "call_bad" }));
    expect(r.find((e) => e.type === "action_result")).toMatchObject({ status: "failed", error: expect.stringContaining("role") });
  });

  it("rate limits messages per person per hour", async () => {
    t.ctx.cfg.LIMIT_AGENT_MESSAGES_PER_HOUR = 2;
    await start([{ text: "Hi." }]);
    const thread = await newThread();
    await say(thread, "one");
    await say(thread, "two");
    const r = await post(`/threads/${thread}/messages`, { text: "three" });
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe("rate_limited");
  });
});

describe("team tools over MCP and HTTP", () => {
  const tools = () => toolCatalog(t.ctx);
  const run = (name: string, args: object, a: Actor) => runTool(t.ctx, name, tools().get(name)!, args as never, a);
  const oauthAs = async (email: string): Promise<Actor> => ({
    workspaceId: actor.workspaceId,
    via: "oauth",
    credentialId: "https://claude.ai/oauth",
    scopes: [...access.ALL_SCOPES],
    userId: (await team.userFor(t.ctx, email))!.id,
  });

  it("lists, invites, resends, changes roles and removes as a signed-in admin, audited like the console", async () => {
    const me = await oauthAs("owner@acme.test");
    const inv = await run("team_invite", { email: "Jane@Acme.test", role: "member" }, me);
    expect(inv).toMatchObject({ ok: true, data: { member: { email: "jane@acme.test", role: "member", pending: true } } });
    const list = await run("team_list", {}, me);
    expect((list as { data: { members: { email: string; you: boolean }[] } }).data.members.map((m) => [m.email, m.you])).toEqual([
      ["owner@acme.test", true],
      ["jane@acme.test", false],
    ]);
    const soon = await run("team_resend_invite", { member: "jane@acme.test" }, me);
    expect(soon.ok ? null : (soon.error as { code: string }).code).toBe("rate_limited");
    t.advance(11 * 60_000);
    expect((await run("team_resend_invite", { member: "jane@acme.test" }, me)).ok).toBe(true);
    expect((await run("team_set_role", { member: "jane@acme.test", role: "admin" }, me)).ok).toBe(true);
    expect((await team.membership(t.ctx, actor.workspaceId, "jane@acme.test"))?.role).toBe("admin");
    expect((await run("team_remove", { member: "jane@acme.test", confirm: true }, me)).ok).toBe(true);
    expect(await team.membership(t.ctx, actor.workspaceId, "jane@acme.test")).toBeUndefined();
    expect((await run("workspace_rename", { name: "Acme Support" }, me)).ok).toBe(true);
    const audit = await t.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, actor.workspaceId));
    const ours = audit.filter((a) => a.actor === "oauth:https://claude.ai/oauth").map((a) => a.action);
    expect(ours).toEqual(["team.invited", "team.invite_resent", "team.role_changed", "team.removed", "workspace.renamed"]);
  });

  it("refuses changes from API keys and from members, but lets anyone read the team", async () => {
    const key = await run("team_invite", { email: "x@acme.test", role: "admin" }, actor);
    expect(key.ok ? null : (key.error as { code: string; status: number })).toMatchObject({ code: "person_required", status: 403 });
    expect((await run("team_list", {}, actor)).ok).toBe(true);
    await team.inviteMember(t.ctx, actor.workspaceId, { email: "owner@acme.test", role: "owner" }, { email: "mia@acme.test", role: "member" });
    const mia = await oauthAs("mia@acme.test");
    const r = await run("team_set_role", { member: "owner@acme.test", role: "member" }, mia);
    expect(r.ok ? null : (r.error as { code: string }).code).toBe("forbidden");
    // A member may leave.
    expect((await run("team_remove", { member: "mia@acme.test", confirm: true }, mia)).ok).toBe(true);
  });

  it("serves the team tools over HTTP with the same errors", async () => {
    await start(null);
    const k = await access.createApiKey(t.ctx, actor.workspaceId, "ci");
    const api = `http://127.0.0.1:${(server!.address() as { port: number }).port}/v1`;
    const r = await fetch(`${api}/team_invite`, { method: "POST", headers: { authorization: `Bearer ${k.apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ email: "x@acme.test", role: "admin" }) });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("person_required");
    const l = await fetch(`${api}/team_list`, { method: "POST", headers: { authorization: `Bearer ${k.apiKey}`, "content-type": "application/json" }, body: "{}" });
    expect((await l.json()).members[0].email).toBe("owner@acme.test");
  });
});
