import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(8080),
  /**
   * This service's own public origin, e.g. https://mcp.waba.cloud. Meta-facing URLs stay here (the webhook callback
   * and the Embedded Signup pages at /onboard/<token>), and it keeps serving MCP, OAuth and the HTTP API as an alias of
   * PUBLIC_API_URL.
   */
  PUBLIC_URL: z.string().url().default("http://localhost:8080"),
  /**
   * The origin advertised for MCP (`${PUBLIC_API_URL}/mcp`), the HTTP API (`/v1/<tool>`) and OAuth, e.g. https://waba.cloud.
   * Defaults to PUBLIC_URL. Requests on PUBLIC_URL's host still work and get OAuth metadata for that host.
   */
  PUBLIC_API_URL: z.string().url().optional(),
  /** The website and console origin, when it isn't PUBLIC_URL without "mcp." (e.g. http://localhost:3000 in development). */
  SITE_URL: z.string().url().optional(),
  /** Postgres URL. Leave empty in dev/test to use an embedded PGlite database. */
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().optional(),
  /** 32-byte key, base64. Encrypts Meta business tokens, PINs and webhook secrets at rest. */
  ENCRYPTION_KEY: z.string().min(1),

  META_APP_ID: z.string().default(""),
  META_APP_SECRET: z.string().default(""),
  META_GRAPH_VERSION: z.string().default("v27.0"),
  /** Embedded Signup configuration IDs (Facebook Login for Business configs). */
  META_ES_CONFIG_ID: z.string().default(""),
  META_ES_COEX_CONFIG_ID: z.string().default(""),
  /**
   * Connecting numbers that stay on the WhatsApp Business app (coexistence). Meta allows it only once the app
   * has advanced access to the WhatsApp permissions (App Review); until then the console says "coming soon".
   */
  META_COEX_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  /** Token Meta sends back on the webhook verification GET. */
  META_WEBHOOK_VERIFY_TOKEN: z.string().default(""),

  /** Email delivery for signup / login codes. "log" prints codes to the server log (dev only). */
  EMAIL_PROVIDER: z.enum(["log", "resend", "gmail", "autosend"]).default("log"),
  /** gmail: the Google Workspace user mail is sent as (the service account impersonates it via domain-wide delegation). */
  GMAIL_SENDER: z.string().optional(),
  /** gmail: the service account with domain-wide delegation. Defaults to the runtime service account. */
  GOOGLE_SERVICE_ACCOUNT: z.string().optional(),
  /** gmail: instead of delegation, an OAuth client ({client_id, client_secret}) and a token ({refresh_token}) for
   * the sender's own mailbox, as JSON (the Secret Manager secrets support-oauth-client and support-gmail-token). */
  GMAIL_OAUTH_CLIENT: z.string().optional(),
  GMAIL_OAUTH_TOKEN: z.string().optional(),
  /** Reply-To on every email; the support inbox. */
  EMAIL_REPLY_TO: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  /** autosend: API key (Secret Manager: autosend-api-key). EMAIL_FROM must be on a domain verified in AutoSend. */
  AUTOSEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("waba.cloud <no-reply@waba.cloud>"),

  /** "Continue with Google" on the console sign-in page. Off when unset. Redirect URI: <site>/login/google/callback. */
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),

  SERVICE_NAME: z.string().default("waba.cloud"),

  /** Who can create workspaces: anyone, only with an invite code (create codes with the admin API), or no one. */
  SIGNUP_MODE: z.enum(["open", "invite", "closed"]).default("open"),
  /** Express `trust proxy`: how many proxies sit in front of the app (for the client IP used in rate limits). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  /** Bearer token for the /admin API (kill switches, limits, signupInvites). Admin API is off when unset. */
  ADMIN_TOKEN: z.string().optional(),
  /** Gets an email whenever an account is restricted automatically. */
  OPERATOR_EMAIL: z.string().optional(),
  /** Default per-account limits. Override per account with the admin API. */
  LIMIT_MESSAGES_PER_MINUTE: z.coerce.number().int().positive().default(60),
  /** Unique people an account can start conversations with (templates outside the 24h window) per rolling 24h. */
  LIMIT_NEW_CONVERSATIONS_PER_DAY: z.coerce.number().int().positive().default(250),
  /** Same limit once an account has earned trust: a number Meta has raised above its lowest step (TIER_250), with no RED quality. */
  LIMIT_NEW_CONVERSATIONS_PER_DAY_TRUSTED: z.coerce.number().int().positive().default(2000),
  /** WhatsApp numbers one workspace can connect. More is Enterprise; override per workspace with the admin API (policy.numbers). */
  MAX_NUMBERS_PER_WORKSPACE: z.coerce.number().int().positive().default(2),
  LIMIT_TEMPLATES_PER_DAY: z.coerce.number().int().positive().default(20),
  /** Signup and login codes one IP address can request per hour. */
  LIMIT_SIGNUPS_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(10),
  /** Signup and login codes one email address can be sent per rolling 24h. */
  LIMIT_LOGIN_CODES_PER_EMAIL_PER_DAY: z.coerce.number().int().positive().default(20),
  /**
   * The console assistant's model, as provider:model-id. Providers: google, vertex, anthropic, deepseek.
   * The assistant is off (503 agent_unavailable) until the chosen provider's key below is set, or for
   * vertex, GOOGLE_VERTEX_PROJECT (it authenticates as the service's Google identity, no key).
   */
  AGENT_MODEL: z
    .string()
    .regex(/^(google|vertex|anthropic|deepseek):[\w.\-]+$/, "Use provider:model-id, e.g. google:gemini-3.8-flash")
    .default("google:gemini-3.8-flash"),
  /** Google Cloud project and location for vertex:… models. "global" has the newest Gemini models. */
  GOOGLE_VERTEX_PROJECT: z.string().optional(),
  GOOGLE_VERTEX_LOCATION: z.string().default("global"),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),
  /** Messages one person can send the console assistant per hour, across their threads. */
  LIMIT_AGENT_MESSAGES_PER_HOUR: z.coerce.number().int().positive().default(60),
  /** Run the webhook delivery worker inside the web process (convenient for single-node deploys). */
  /** all: one process does everything (dev). api: MCP, OAuth, pages, site. events: Meta webhook intake + delivery to customer endpoints. */
  ROLE: z.enum(["all", "api", "events"]).default("all"),
  RUN_WORKER_IN_PROCESS: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  /**
   * Apply pending migrations when the server starts. Default: on for dev and tests (PGlite), off in
   * production, where the deploy runs them first as a separate job (npm run db:migrate) and the server
   * refuses to start against a database that is behind.
   */
  MIGRATE_ON_BOOT: z.enum(["true", "false"]).optional(),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === "production") {
    if (!cfg.DATABASE_URL) throw new Error("Missing required production config: DATABASE_URL");
    if (!cfg.PUBLIC_URL.startsWith("https://")) throw new Error("PUBLIC_URL must be https in production");
    if (cfg.PUBLIC_API_URL && !cfg.PUBLIC_API_URL.startsWith("https://")) throw new Error("PUBLIC_API_URL must be https in production");
    if (cfg.EMAIL_PROVIDER === "autosend" && !cfg.AUTOSEND_API_KEY) throw new Error("EMAIL_PROVIDER=autosend needs AUTOSEND_API_KEY");
    if (cfg.EMAIL_PROVIDER === "gmail" && !cfg.GMAIL_SENDER) throw new Error("EMAIL_PROVIDER=gmail needs GMAIL_SENDER");
    if (cfg.EMAIL_PROVIDER === "log") throw new Error("EMAIL_PROVIDER=log is not allowed in production");
    if (cfg.ADMIN_TOKEN && cfg.ADMIN_TOKEN.length < 32) throw new Error("ADMIN_TOKEN must be at least 32 characters");
  }
  return cfg;
}

/** Meta app settings this server still lacks. Onboarding and webhooks stay off until they are set. */
export const missingMetaConfig = (cfg: Config) =>
  (["META_APP_ID", "META_APP_SECRET", "META_ES_CONFIG_ID", "META_WEBHOOK_VERIFY_TOKEN"] as const).filter((k) => !cfg[k]);

/** The canonical origin for MCP, the HTTP API and OAuth (https://waba.cloud in production). */
export const apiOrigin = (cfg: Config) => new URL(cfg.PUBLIC_API_URL ?? cfg.PUBLIC_URL).origin;

/** Every origin that serves MCP, OAuth and the HTTP API: the canonical one first, then PUBLIC_URL (https://mcp.waba.cloud). */
export const apiOrigins = (cfg: Config) => [...new Set([apiOrigin(cfg), new URL(cfg.PUBLIC_URL).origin])];

/**
 * The API origin a request came in on, matched by its Host header against apiOrigins; anything else gets the
 * canonical origin. OAuth metadata, the issuer and the token audience follow it, so a client that connected to
 * either host completes sign-in on that host.
 */
export const requestApiOrigin = (cfg: Config, host: string | undefined) => apiOrigins(cfg).find((o) => new URL(o).host === host?.toLowerCase()) ?? apiOrigin(cfg);

/** The MCP endpoint on an API origin (the canonical one unless given). */
export const mcpUrl = (cfg: Config, origin = apiOrigin(cfg)) => new URL("/mcp", origin).toString();

/** The website and console origin: PUBLIC_URL without a leading "mcp." (https://mcp.waba.cloud → https://waba.cloud). */
export function siteOrigin(cfg: Config) {
  if (cfg.SITE_URL) return new URL(cfg.SITE_URL).origin;
  const u = new URL(cfg.PUBLIC_URL);
  u.hostname = u.hostname.replace(/^mcp\./, "");
  return u.origin;
}

/** The docs, on the website (https://waba.cloud/docs). */
export const docsOrigin = (cfg: Config) => `${siteOrigin(cfg)}/docs`;
