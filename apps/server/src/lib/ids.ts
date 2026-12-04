import { randomBytes, createHash } from "node:crypto";

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"; // Crockford-ish base32, lowercase

function base32(bytes: Buffer): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/**
 * Prefixed, time-sortable id, e.g. `msg_01jf3k9q2m7xw…`: 48-bit millisecond timestamp, then 80 random bits
 * (ULID layout, lowercase Crockford base32). Sorting by id sorts by creation time, and new rows land at the
 * end of indexes. Prefixes are listed in ID_PREFIXES.
 */
export function newId(prefix: string) {
  const time = Buffer.alloc(6);
  time.writeUIntBE(Date.now(), 0, 6);
  return `${prefix}_${base32(time)}${base32(randomBytes(10))}`;
}

/** Every id prefix in use, so they stay unique and readable. */
export const ID_PREFIXES = {
  usr: "users",
  ws: "workspaces",
  mem: "workspace_members",
  ses: "sessions",
  code: "login_codes",
  inv: "signup_invites",
  key: "api_keys",
  cli: "oauth_clients (dynamically registered)",
  onb: "onboarding_sessions",
  wab: "whatsapp_accounts",
  pn: "phone_numbers",
  tpl: "templates",
  cus: "customers",
  cid: "customer_identities",
  cns: "consents",
  sup: "suppressions",
  chat: "chats",
  msg: "messages",
  bc: "broadcasts",
  whk: "webhook_endpoints",
  dlv: "webhook_deliveries",
  evt: "events",
  inc: "incidents",
  thr: "agent_threads",
  ntc: "notices",
} as const;

/** High-entropy secret token (for API keys, OAuth tokens, onboarding links). */
export const newSecret = (prefix: string) => `${prefix}_${base32(randomBytes(32))}`;

/** Store only hashes of bearer secrets. */
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Numeric one-time code. */
export function newOtp(digits = 6): string {
  const n = randomBytes(4).readUInt32BE(0) % 10 ** digits;
  return n.toString().padStart(digits, "0");
}
