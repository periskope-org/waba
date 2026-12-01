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

/** Prefixed, URL-safe random id, e.g. `acct_7k2...`. */
export const newId = (prefix: string, bytes = 12) => `${prefix}_${base32(randomBytes(bytes))}`;

/** High-entropy secret token (for API keys, OAuth tokens, onboarding links). */
export const newSecret = (prefix: string) => `${prefix}_${base32(randomBytes(32))}`;

/** Store only hashes of bearer secrets. */
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Numeric one-time code. */
export function newOtp(digits = 6): string {
  const n = randomBytes(4).readUInt32BE(0) % 10 ** digits;
  return n.toString().padStart(digits, "0");
}
