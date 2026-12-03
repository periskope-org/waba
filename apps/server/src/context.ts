import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import type { Graph } from "./meta/graph.js";
import type { Sealer } from "./lib/crypto.js";
import type { Mailer } from "./lib/mailer.js";
import type { Logger } from "pino";
import type { AgentModel } from "./core/agent-models.js";

/** Everything a core function needs. Built once at startup (or per test). */
export interface Ctx {
  cfg: Config;
  db: Db;
  graph: Graph;
  sealer: Sealer;
  mailer: Mailer;
  log: Logger;
  now: () => Date;
  /** Outbound HTTP for customer webhook delivery (injectable for tests). */
  fetch: typeof fetch;
  /** The console assistant's model. Unset: resolved from AGENT_MODEL and its key. null: assistant off. (Tests inject a mock.) */
  agentModel?: AgentModel | null;
}

/** Who is calling: resolved from an OAuth access token or an API key. */
export interface Actor {
  workspaceId: string;
  /** console_agent: the console assistant, acting as the signed-in person (credentialId is their email). */
  via: "oauth" | "api_key" | "broadcast" | "console_agent";
  /** OAuth client id, API key id, broadcast id, or (console_agent) the person's email. */
  credentialId: string;
  scopes: string[];
  /** The person behind an OAuth grant (API keys belong to the workspace, not a person). */
  userId?: string;
}
