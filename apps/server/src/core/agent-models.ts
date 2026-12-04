/**
 * The console assistant's model, chosen by AGENT_MODEL (provider:model-id). Provider-neutral through the
 * AI SDK. google, anthropic and deepseek need their own API key; vertex (Gemini on Google Cloud, what
 * production runs) needs none: it signs in as the service's Google identity (Application Default
 * Credentials) in GOOGLE_VERTEX_PROJECT. The assistant is off when the chosen provider can't authenticate.
 */
import type { LanguageModel } from "ai";
import type { SharedV4ProviderOptions } from "@ai-sdk/provider";
import { createGoogle } from "@ai-sdk/google";
import { createVertex } from "@ai-sdk/google-vertex";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import type { Config } from "../config.js";

export type Provider = "google" | "vertex" | "anthropic" | "deepseek";

export interface AgentModel {
  /** provider:model-id, as configured. */
  spec: string;
  provider: Provider;
  modelId: string;
  model: LanguageModel;
  providerOptions: SharedV4ProviderOptions;
}

/** The three models we compare (evals/). The first is the default. */
export const MODELS = ["google:gemini-3.8-flash", "anthropic:claude-sonnet-5-5", "deepseek:deepseek-flash"] as const;

/** Env var holding each API-key provider's key (vertex has none). */
export const KEY_VAR: Record<Exclude<Provider, "vertex">, "GOOGLE_GENERATIVE_AI_API_KEY" | "ANTHROPIC_API_KEY" | "DEEPSEEK_API_KEY"> = {
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

/**
 * USD per million tokens, for the eval report's cost estimate only (list prices, December 2026; check the
 * providers' pricing pages before relying on them). DeepSeek is its peak-hour rate.
 */
export const PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  "gemini-3.8-flash": { input: 0.75, cachedInput: 0.075, output: 3.75 },
  "claude-sonnet-5-5": { input: 2, cachedInput: 0.1, output: 10 },
  "deepseek-flash": { input: 0.3, cachedInput: 0.006, output: 1.2 },
};

/** Request options per provider: reasoning on at a moderate level, Anthropic prompt caching and refusal fallback. */
function optionsFor(provider: Provider): SharedV4ProviderOptions {
  switch (provider) {
    case "google":
      return { google: { thinkingConfig: { thinkingLevel: "medium" } } };
    case "vertex":
      return { vertex: { thinkingConfig: { thinkingLevel: "medium" } } };
    case "anthropic":
      // Automatic prompt caching (system + tools are stable), adaptive thinking, and the server-side
      // fallback for safety refusals.
      return { anthropic: { thinking: { type: "adaptive" }, effort: "medium", cacheControl: { type: "ephemeral" }, fallbacks: "default" } };
    case "deepseek":
      return {};
  }
}

/** The configured model, or null when its provider can't authenticate (the assistant is then unavailable). */
export function resolveModel(
  cfg: Pick<Config, "AGENT_MODEL" | "GOOGLE_GENERATIVE_AI_API_KEY" | "ANTHROPIC_API_KEY" | "DEEPSEEK_API_KEY" | "GOOGLE_VERTEX_PROJECT" | "GOOGLE_VERTEX_LOCATION">,
  spec = cfg.AGENT_MODEL,
): AgentModel | null {
  const i = spec.indexOf(":");
  const provider = spec.slice(0, i) as Provider;
  const modelId = spec.slice(i + 1);
  if (!modelId) return null;
  if (provider === "vertex") {
    if (!cfg.GOOGLE_VERTEX_PROJECT) return null;
    const model = createVertex({ project: cfg.GOOGLE_VERTEX_PROJECT, location: cfg.GOOGLE_VERTEX_LOCATION })(modelId);
    return { spec, provider, modelId, model, providerOptions: optionsFor(provider) };
  }
  const apiKey = cfg[KEY_VAR[provider]] || undefined;
  if (!apiKey) return null;
  const model =
    provider === "google"
      ? createGoogle({ apiKey })(modelId)
      : provider === "anthropic"
        ? createAnthropic({ apiKey })(modelId)
        : provider === "deepseek"
          ? createDeepSeek({ apiKey })(modelId)
          : null;
  if (!model) return null;
  return { spec, provider, modelId, model, providerOptions: optionsFor(provider) };
}
