import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(8080),
  /** Public base URL of this service, e.g. https://mcp.waba.cloud. The MCP endpoint is `${PUBLIC_URL}/mcp`. */
  PUBLIC_URL: z.string().url().default("http://localhost:8080"),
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
  /** Token Meta sends back on the webhook verification GET. */
  META_WEBHOOK_VERIFY_TOKEN: z.string().default(""),

  /** Email delivery for signup / login codes. "log" prints codes to the server log (dev only). */
  EMAIL_PROVIDER: z.enum(["log", "resend"]).default("log"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("waba.cloud <no-reply@waba.cloud>"),

  SERVICE_NAME: z.string().default("waba.cloud"),

  /** Who can create accounts: anyone, only with an invite code (create codes with the admin API), or no one. */
  SIGNUP_MODE: z.enum(["open", "invite", "closed"]).default("open"),
  /** Express `trust proxy`: how many proxies sit in front of the app (for the client IP used in rate limits). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  /** Bearer token for the /admin API (kill switches, limits, invites). Admin API is off when unset. */
  ADMIN_TOKEN: z.string().optional(),
  /** Gets an email whenever an account is restricted automatically. */
  OPERATOR_EMAIL: z.string().optional(),
  /** Default per-account limits. Override per account with the admin API. */
  LIMIT_MESSAGES_PER_MINUTE: z.coerce.number().int().positive().default(60),
  /** Unique people an account can start conversations with (templates outside the 24h window) per rolling 24h. */
  LIMIT_NEW_CONVERSATIONS_PER_DAY: z.coerce.number().int().positive().default(250),
  /** Same limit once an account has earned trust: a number Meta has raised to TIER_1K or above, with no RED quality. */
  LIMIT_NEW_CONVERSATIONS_PER_DAY_TRUSTED: z.coerce.number().int().positive().default(2000),
  LIMIT_TEMPLATES_PER_DAY: z.coerce.number().int().positive().default(20),
  /** Signup and login codes one IP address can request per hour. */
  LIMIT_SIGNUPS_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(10),
  /** Run the webhook delivery worker inside the web process (convenient for single-node deploys). */
  RUN_WORKER_IN_PROCESS: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === "production") {
    const missing = (["META_APP_ID", "META_APP_SECRET", "META_ES_CONFIG_ID", "META_WEBHOOK_VERIFY_TOKEN", "DATABASE_URL"] as const).filter((k) => !cfg[k]);
    if (missing.length) throw new Error(`Missing required production config: ${missing.join(", ")}`);
    if (cfg.EMAIL_PROVIDER === "log") throw new Error("EMAIL_PROVIDER=log is not allowed in production");
    if (cfg.ADMIN_TOKEN && cfg.ADMIN_TOKEN.length < 32) throw new Error("ADMIN_TOKEN must be at least 32 characters");
  }
  return cfg;
}

export const mcpUrl = (cfg: Config) => new URL("/mcp", cfg.PUBLIC_URL).toString();
