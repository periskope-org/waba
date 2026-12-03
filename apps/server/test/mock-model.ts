/**
 * A scripted model for the console assistant, built on the AI SDK's MockLanguageModelV4. Each call to the
 * model plays the next step: some text, optional reasoning (with a provider signature, to check replay),
 * and optional tool calls. A step can be a function of the prompt so far. Used by the tests and by the eval
 * harness's offline mode.
 */
import { MockLanguageModelV4, convertArrayToReadableStream } from "ai/test";
import type { LanguageModelV4CallOptions, LanguageModelV4Prompt, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { AgentModel } from "../src/core/agent-models.js";

export interface Step {
  text?: string;
  reasoning?: { text: string; signature: string };
  calls?: { name: string; input: Record<string, unknown>; id?: string }[];
  /** finish reason override, e.g. "length" */
  finish?: "stop" | "length" | "tool-calls" | "content-filter";
}
export type Script = (Step | ((prompt: LanguageModelV4Prompt, n: number) => Step))[];

let ids = 0;

export function scriptedModel(script: Script, opts: { modelId?: string } = {}) {
  const calls: LanguageModelV4CallOptions[] = [];
  let n = 0;
  const model = new MockLanguageModelV4({
    provider: "mock",
    modelId: opts.modelId ?? "scripted",
    doStream: async (options) => {
      calls.push(options);
      const entry = script[Math.min(n, script.length - 1)];
      const step: Step = typeof entry === "function" ? entry(options.prompt, n) : (entry ?? { text: "OK." });
      n++;
      const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
      if (step.reasoning) {
        parts.push(
          { type: "reasoning-start", id: "r" },
          { type: "reasoning-delta", id: "r", delta: step.reasoning.text },
          { type: "reasoning-end", id: "r", providerMetadata: { anthropic: { signature: step.reasoning.signature } } },
        );
      }
      if (step.text) {
        const words = step.text.split(/(?<= )/);
        parts.push({ type: "text-start", id: "t" }, ...words.map((w) => ({ type: "text-delta" as const, id: "t", delta: w })), { type: "text-end", id: "t" });
      }
      for (const c of step.calls ?? []) parts.push({ type: "tool-call", toolCallId: c.id ?? `call_${++ids}`, toolName: c.name, input: JSON.stringify(c.input) });
      const unified = step.finish ?? (step.calls?.length ? "tool-calls" : "stop");
      parts.push({
        type: "finish",
        finishReason: { unified, raw: unified },
        usage: { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 50, text: 50, reasoning: 0 } },
      });
      return { stream: convertArrayToReadableStream(parts) };
    },
  });
  const agentModel: AgentModel = { spec: `mock:${model.modelId}`, provider: "google", modelId: model.modelId, model, providerOptions: {} };
  return { model: agentModel, calls };
}

/** The text of the last user message in a prompt. */
export function lastUserText(prompt: LanguageModelV4Prompt) {
  const m = [...prompt].reverse().find((x) => x.role === "user");
  return m && Array.isArray(m.content) ? m.content.map((p) => (p.type === "text" ? p.text : "")).join("") : "";
}

/** Tool results in the prompt, newest last. */
export function toolResults(prompt: LanguageModelV4Prompt) {
  return prompt.flatMap((m) => (m.role === "tool" ? m.content.filter((p) => p.type === "tool-result") : []));
}
