import pino from "pino";
import { loadConfig, type Config } from "./config.js";
import { openDb } from "./db/client.js";
import { Graph } from "./meta/graph.js";
import { Sealer } from "./lib/crypto.js";
import { GmailMailer, LogMailer, AutoSendMailer, ResendMailer, type Mailer } from "./lib/mailer.js";
import { missingMetaConfig } from "./config.js";
import type { Ctx } from "./context.js";

export async function bootstrap(cfg: Config = loadConfig()) {
  const log = pino({ level: cfg.NODE_ENV === "production" ? "info" : "debug", redact: ["req.headers.authorization", "*.access_token", "*.api_key"] });
  const handle = openDb({
    databaseUrl: cfg.DATABASE_URL,
    pgliteDir: cfg.PGLITE_DIR,
    onIdleError: (err) => log.warn({ err }, "postgres idle client error (connection discarded)"),
  });
  const migrateOnBoot = cfg.MIGRATE_ON_BOOT ? cfg.MIGRATE_ON_BOOT === "true" : !(cfg.NODE_ENV === "production" && cfg.DATABASE_URL);
  if (migrateOnBoot) await handle.migrate();
  else {
    const pending = await handle.pending();
    if (pending.length) {
      await handle.close();
      throw new Error(`Database is behind by ${pending.length} migration(s) (${pending.join(", ")}). Run the migrate job first (npm run db:migrate).`);
    }
  }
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
  if (cfg.EMAIL_PROVIDER === "autosend") return new AutoSendMailer({ apiKey: cfg.AUTOSEND_API_KEY!, from: cfg.EMAIL_FROM, replyTo: cfg.EMAIL_REPLY_TO });
  if (cfg.EMAIL_PROVIDER === "resend") return new ResendMailer(cfg.RESEND_API_KEY ?? "", cfg.EMAIL_FROM);
  if (cfg.EMAIL_PROVIDER === "gmail") {
    let oauth: { clientId: string; clientSecret: string; refreshToken: string } | undefined;
    if (cfg.GMAIL_OAUTH_CLIENT && cfg.GMAIL_OAUTH_TOKEN) {
      const c = JSON.parse(cfg.GMAIL_OAUTH_CLIENT) as { client_id: string; client_secret: string };
      const t = JSON.parse(cfg.GMAIL_OAUTH_TOKEN) as { refresh_token: string };
      oauth = { clientId: c.client_id, clientSecret: c.client_secret, refreshToken: t.refresh_token };
    }
    return new GmailMailer({ sender: cfg.GMAIL_SENDER!, from: cfg.EMAIL_FROM, replyTo: cfg.EMAIL_REPLY_TO, serviceAccount: cfg.GOOGLE_SERVICE_ACCOUNT, oauth });
  }
  return new LogMailer((m) => log.info(m));
}
