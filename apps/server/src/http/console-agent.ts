/**
 * The console assistant's API, under /api/console/agent. Same session cookie and CSRF rules as the rest of
 * the console API (console-api.ts). Turns stream as NDJSON: one AgentEvent per line, flushed as it happens.
 *
 *   GET  /threads                         recent conversations
 *   POST /threads                         start one
 *   GET  /threads/:id                     the conversation as the panel shows it
 *   POST /threads/:id/messages            {text}       → stream
 *   POST /threads/:id/approve             {action_id}  → stream (runs the change, then continues)
 *   POST /threads/:id/reject              {action_id}  → stream
 *
 * Without a model key the endpoints answer 503 agent_unavailable.
 */
import express, { type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError } from "../lib/errors.js";
import type { WebUser } from "../core/sessions.js";
import * as agent from "../core/agent.js";
import { resolveModel } from "../core/agent-models.js";
import { consoleSession } from "./console-api.js";

const Text = z.object({ text: z.string().min(1, "Type a message.").max(4000, "Keep messages under 4000 characters.") });
const Decision = z.object({ action_id: z.string().min(1).max(200) });

export function consoleAgentRouter(ctx: Ctx) {
  const r = express.Router();
  const model = ctx.agentModel !== undefined ? ctx.agentModel : resolveModel(ctx.cfg);
  if (model) ctx.log.info({ model: model.spec }, "console assistant on");

  r.use((_req, res, next) => {
    res.set({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
    next();
  });
  r.use(consoleSession(ctx));
  r.use((_req, res, next) => {
    if (!model) return void res.status(503).json({ error: { code: "agent_unavailable", message: "The assistant isn't configured on this server." } });
    next();
  });
  r.use(express.json({ limit: "32kb" }));

  const userOf = (res: Response) => res.locals.user as WebUser;
  const iso = (d: Date) => d.toISOString();

  r.get("/threads", async (_req, res) => {
    const list = await agent.listThreads(ctx, userOf(res));
    res.json({ threads: list.map((t) => ({ id: t.id, title: t.title || "New chat", updated_at: iso(t.updatedAt) })), model: model!.spec });
  });

  r.post("/threads", async (_req, res) => {
    const t = await agent.createThread(ctx, userOf(res));
    res.status(201).json({ thread: { id: t.id, title: t.title, created_at: iso(t.createdAt), updated_at: iso(t.updatedAt), full: false }, items: [] });
  });

  r.get("/threads/:id", async (req, res) => {
    const t = await agent.getThread(ctx, userOf(res), String(req.params.id));
    res.json(await agent.threadView(ctx, t));
  });

  /** Streams a turn. Errors before the first event (validation, permissions, busy) are ordinary JSON errors. */
  const stream = (run: (env: agent.TurnEnv, thread: agent.Thread, body: unknown) => Promise<unknown>) => async (req: Request, res: Response) => {
    const user = userOf(res);
    const thread = await agent.getThread(ctx, user, String(req.params.id));
    const abort = new AbortController();
    const start = () => {
      if (res.headersSent) return;
      // Nothing may buffer this: not Express, not the Next.js proxy, not an nginx-like proxy in front.
      res.status(200).set({ "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" });
      res.flushHeaders();
    };
    res.on("close", () => {
      if (!res.writableFinished) abort.abort();
    });
    const env: agent.TurnEnv = {
      ctx,
      model: model!,
      user,
      signal: abort.signal,
      emit: (e) => {
        start();
        if (!res.writableEnded) res.write(JSON.stringify(e) + "\n");
      },
    };
    try {
      await run(env, thread, req.body);
    } catch (e) {
      if (!res.headersSent) throw e;
      env.emit({ type: "error", code: e instanceof AppError ? e.code : "internal_error", message: e instanceof AppError ? e.message : "Something went wrong. Try again." });
    }
    start();
    res.end();
  };

  r.post("/threads/:id/messages", stream((env, thread, body) => agent.sendMessage(env, thread, Text.parse(body).text)));
  r.post("/threads/:id/approve", stream((env, thread, body) => agent.decide(env, thread, Decision.parse(body).action_id, true)));
  r.post("/threads/:id/reject", stream((env, thread, body) => agent.decide(env, thread, Decision.parse(body).action_id, false)));

  r.use((_req, res) => void res.status(404).json({ error: { code: "not_found", message: "No such endpoint." } }));
  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return void res.status(err.status).json({ error: err.toJSON() });
    if (err instanceof z.ZodError) return void res.status(400).json({ error: { code: "invalid_request", message: err.issues[0]?.message ?? "Invalid request." } });
    const e = err as { type?: string };
    if (e?.type === "entity.parse.failed") return void res.status(400).json({ error: { code: "invalid_json", message: "The request body isn't valid JSON." } });
    if (e?.type === "entity.too.large") return void res.status(413).json({ error: { code: "too_large", message: "The request body is too large." } });
    ctx.log.error({ err }, "console agent error");
    res.status(500).json({ error: { code: "internal_error", message: "Something went wrong. Try again." } });
  });

  return r;
}
