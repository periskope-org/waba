import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import type { Ctx, Actor } from "../context.js";
import { AppError } from "../lib/errors.js";
import { requireScope, type Scope } from "../core/accounts.js";
import { logRequest } from "../core/requestlog.js";

type Shape = Record<string, z.ZodType>;
type Infer<S extends Shape> = { [K in keyof S]: z.infer<S[K]> };

export interface ToolDef<S extends Shape> {
  title: string;
  description: string;
  input: S;
  scope?: Scope;
  /** Every hint set explicitly — ChatGPT app review requires it; Claude uses them for confirmation and retries. */
  hints: { readOnly: boolean; destructive: boolean; idempotent: boolean; openWorld: boolean };
  /** Status text shown by ChatGPT while the tool runs. */
  invoking?: string;
  invoked?: string;
  run: (args: Infer<S>, actor: Actor) => Promise<object>;
}

export function toolResult(data: object): CallToolResult {
  const structured = Array.isArray(data) ? { items: data } : (data as Record<string, unknown>);
  return { content: [{ type: "text", text: JSON.stringify(structured, null, 2) }], structuredContent: structured };
}

export function errorResult(e: unknown, ctx: Ctx): CallToolResult {
  const err =
    e instanceof AppError
      ? e.toJSON()
      : (ctx.log.error({ err: e }, "tool crashed"), { code: "internal_error", message: "Something went wrong on our side.", hint: "Retry once; if it persists, report it." });
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: err }, null, 2) }], structuredContent: { error: err } };
}

export function addTool<S extends Shape>(server: McpServer, ctx: Ctx, getActor: (extra: any) => Actor, name: string, def: ToolDef<S>) {
  const annotations: ToolAnnotations = {
    title: def.title,
    readOnlyHint: def.hints.readOnly,
    destructiveHint: def.hints.destructive,
    idempotentHint: def.hints.idempotent,
    openWorldHint: def.hints.openWorld,
  };
  server.registerTool(
    name,
    {
      title: def.title,
      description: def.description,
      inputSchema: def.input,
      annotations,
      _meta: {
        ...(def.invoking ? { "openai/toolInvocation/invoking": def.invoking } : {}),
        ...(def.invoked ? { "openai/toolInvocation/invoked": def.invoked } : {}),
        securitySchemes: [{ type: "oauth2", scopes: def.scope ? [def.scope] : [] }],
      },
    } as any,
    (async (args: Infer<S>, extra: any) => {
      const started = Date.now();
      let actor: Actor | undefined;
      let result: CallToolResult;
      try {
        actor = getActor(extra);
        if (def.scope) requireScope(actor, def.scope);
        result = toolResult(await def.run(args, actor));
      } catch (e) {
        result = errorResult(e, ctx);
      }
      if (actor) {
        const err = result.isError ? (result.structuredContent as { error?: { code?: string } } | undefined)?.error : undefined;
        void logRequest(ctx, actor, { operation: name, ok: !result.isError, errorCode: err?.code, durationMs: Date.now() - started, request: args, response: result.structuredContent });
      }
      return result;
    }) as any,
  );
}

export const READ = { readOnly: true, destructive: false, idempotent: true, openWorld: false } as const;
export const WRITE = { readOnly: false, destructive: false, idempotent: false, openWorld: false } as const;
export const WRITE_IDEMPOTENT = { readOnly: false, destructive: false, idempotent: true, openWorld: false } as const;
export const DESTRUCTIVE = { readOnly: false, destructive: true, idempotent: false, openWorld: false } as const;
