import pino from "pino";
import { loadConfig, type Config } from "./config.js";
import { openDb } from "./db/client.js";
import { Graph } from "./meta/graph.js";
import { Sealer } from "./lib/crypto.js";
import { LogMailer, ResendMailer } from "./lib/mailer.js";
import type { Ctx } from "./context.js";

export async function bootstrap(cfg: Config = loadConfig()) {
  const log = pino({ level: cfg.NODE_ENV === "production" ? "info" : "debug", redact: ["req.headers.authorization", "*.access_token", "*.api_key"] });
  const handle = openDb({ databaseUrl: cfg.DATABASE_URL, pgliteDir: cfg.PGLITE_DIR });
  await handle.migrate();
  const ctx: Ctx = {
    cfg,
    db: handle.db,
    graph: new Graph({ appId: cfg.META_APP_ID, appSecret: cfg.META_APP_SECRET, version: cfg.META_GRAPH_VERSION }),
    sealer: new Sealer(cfg.ENCRYPTION_KEY),
    mailer: cfg.EMAIL_PROVIDER === "resend" ? new ResendMailer(cfg.RESEND_API_KEY ?? "", cfg.EMAIL_FROM) : new LogMailer((m) => log.info(m)),
    log,
    now: () => new Date(),
    fetch: globalThis.fetch,
  };
  return { ctx, close: handle.close };
}
