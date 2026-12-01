import pino from "pino";
import { loadConfig, type Config } from "./config.js";
import { openDb } from "./db/client.js";
import { Graph } from "./meta/graph.js";
import { Sealer } from "./lib/crypto.js";
import { GmailMailer, LogMailer, ResendMailer, type Mailer } from "./lib/mailer.js";
import { missingMetaConfig } from "./config.js";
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
    mailer: makeMailer(cfg, log),
    log,
    now: () => new Date(),
    fetch: globalThis.fetch,
  };
  const missing = missingMetaConfig(cfg);
  if (missing.length) log.warn({ missing }, "Meta app not configured: onboarding and Meta webhooks are off");
  return { ctx, close: handle.close };
}

function makeMailer(cfg: Config, log: pino.Logger): Mailer {
  if (cfg.EMAIL_PROVIDER === "resend") return new ResendMailer(cfg.RESEND_API_KEY ?? "", cfg.EMAIL_FROM);
  if (cfg.EMAIL_PROVIDER === "gmail") {
    return new GmailMailer({ sender: cfg.GMAIL_SENDER!, from: cfg.EMAIL_FROM, replyTo: cfg.EMAIL_REPLY_TO, serviceAccount: cfg.GOOGLE_SERVICE_ACCOUNT });
  }
  return new LogMailer((m) => log.info(m));
}
