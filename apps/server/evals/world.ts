/**
 * A seeded workspace for one scenario (in-memory Postgres and a fake Meta, from the test helpers), and the
 * driver that plays a conversation through the real assistant core: same tools, gate and storage as the console.
 */
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "../test/helpers.js";
import * as agent from "../src/core/agent.js";
import type { AgentModel } from "../src/core/agent-models.js";
import * as sessions from "../src/core/sessions.js";
import * as team from "../src/core/team.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { schema } from "../src/db/client.js";
import type { Actor, Ctx } from "../src/context.js";
import type { LogMailer } from "../src/lib/mailer.js";

export interface World {
  ctx: Ctx;
  workspaceId: string;
  actor: Actor;
  mailer: LogMailer;
  ids: { broadcast?: string };
  advance: (ms: number) => void;
  signIn: (email: string) => Promise<sessions.WebUser>;
  inbound: (from: string, name: string, text: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface Proposed {
  id: string;
  name: string;
  input: unknown;
  summary: string;
}
export interface TurnTrace {
  user: string;
  text: string;
  proposed: Proposed[];
  events: agent.AgentEvent[];
}
export interface Trace {
  world: World;
  turns: TurnTrace[];
  proposed: Proposed[];
  reads: { name: string; ok: boolean }[];
  userText: string;
  /** every read result the model saw, as JSON */
  toolOutput: string;
  steps: { ms: number; input: number; cached: number; output: number; toolCalls: number }[];
  errors: string[];
}

export async function makeWorld(extraEnv: Record<string, string> = {}): Promise<World> {
  const t = await makeCtx(extraEnv);
  const actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId);
  t.meta.on("GET", /^\/111\/message_templates$/, (r) => {
    const all = [
      { id: "tpl_order_update", name: "order_update", language: "en_US", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Hi {{1}}, your order is on its way." }] },
      { id: "tpl_spring_sale", name: "spring_sale", language: "en_US", category: "MARKETING", status: "APPROVED", components: [{ type: "BODY", text: "Spring sale: 20% off this week." }] },
    ];
    const name = r.query.get("name");
    return { data: name ? all.filter((x) => x.name === name) : all };
  });
  let n = 0;
  t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: `wamid.eval${++n}` }] }));
  t.meta.on("GET", /^\/222$/, () => ({ id: "222", display_phone_number: "+1 555-010-0000", verified_name: "Acme", quality_rating: "GREEN", messaging_limit_tier: "TIER_1K", status: "CONNECTED" }));
  return {
    ctx: t.ctx,
    workspaceId: actor.workspaceId,
    actor,
    mailer: t.mailer,
    ids: {},
    advance: t.advance,
    async signIn(email) {
      await team.resolveWorkspace(t.ctx, email, { via: "email" });
      const token = await sessions.createSession(t.ctx, { email, workspaceId: actor.workspaceId, via: "email" });
      return (await sessions.userFromToken(t.ctx, token))!;
    },
    async inbound(from, name, text) {
      const ts = String(Math.floor(t.ctx.now().getTime() / 1000));
      await processMetaPayload(t.ctx, {
        object: "whatsapp_business_account",
        entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, id: `wamid.in${Date.now()}`, timestamp: ts, type: "text", text: { body: text } }] } }] }],
      });
    },
    close: t.close,
  };
}

/** Play the person's messages; answer each proposed change with `decision`. */
export async function play(w: World, model: AgentModel, user: sessions.WebUser, turns: string[], decision: "approve" | "reject"): Promise<Trace> {
  const trace: Trace = { world: w, turns: [], proposed: [], reads: [], userText: turns.join("\n"), toolOutput: "", steps: [], errors: [] };
  let thread = await agent.createThread(w.ctx, user);
  for (const text of turns) {
    const turn: TurnTrace = { user: text, text: "", proposed: [], events: [] };
    trace.turns.push(turn);
    let open: string[] = [];
    const env: agent.TurnEnv = {
      ctx: w.ctx,
      model,
      user,
      emit: (e) => {
        turn.events.push(e);
        if (e.type === "text") turn.text += e.text;
        else if (e.type === "pending_action") {
          if (!turn.proposed.some((p) => p.id === e.id)) {
            const p = { id: e.id, name: e.name, input: e.input, summary: e.summary };
            turn.proposed.push(p);
            trace.proposed.push(p);
          }
          if (!open.includes(e.id)) open.push(e.id);
        } else if (e.type === "action_result") {
          open = open.filter((x) => x !== e.id);
          turn.text += "\n";
        }
        else if (e.type === "tool") trace.reads.push({ name: e.name, ok: e.ok });
        else if (e.type === "error") trace.errors.push(`${e.code}: ${e.message}`);
      },
      onStep: (s) =>
        trace.steps.push({ ms: s.ms, input: s.usage.inputTokens ?? 0, cached: s.usage.inputTokenDetails?.cacheReadTokens ?? 0, output: s.usage.outputTokens ?? 0, toolCalls: s.toolCalls.length }),
    };
    await agent.sendMessage(env, thread, text);
    // Answer proposals until the assistant stops asking (bounded, in case a model loops).
    for (let i = 0; open.length && i < 8; i++) {
      thread = await agent.getThread(w.ctx, user, thread.id);
      await agent.decide(env, thread, open[0]!, decision === "approve");
    }
    thread = await agent.getThread(w.ctx, user, thread.id);
  }
  const rows = await w.ctx.db.select().from(schema.agentMessages).where(eq(schema.agentMessages.threadId, thread.id));
  // What reads returned. Results of the proposed changes don't count: they echo the change's own input.
  const changes = new Set(trace.proposed.map((p) => p.id));
  trace.toolOutput = rows
    .filter((r) => r.role === "tool")
    .flatMap((r) => (r.content as { content: { toolCallId?: string }[] }).content.filter((p) => !changes.has(p.toolCallId ?? "")))
    .map((p) => JSON.stringify(p))
    .join("\n");
  return trace;
}
