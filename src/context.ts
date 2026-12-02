import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import type { Graph } from "./meta/graph.js";
import type { Sealer } from "./lib/crypto.js";
import type { Mailer } from "./lib/mailer.js";
import type { Logger } from "pino";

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
}

/** Who is calling: resolved from an OAuth access token or an API key. */
export interface Actor {
  accountId: string;
  via: "oauth" | "api_key" | "broadcast";
  /** OAuth client id or API key id. */
  credentialId: string;
  scopes: string[];
}
