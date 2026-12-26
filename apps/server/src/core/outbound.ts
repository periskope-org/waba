import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent } from "undici";
import type { Ctx } from "../context.js";
import { AppError } from "../lib/errors.js";

/**
 * Requests to addresses a customer gives us (webhooks, media URLs, OAuth client metadata).
 * They may only reach the public internet, never our own network or the cloud's metadata server.
 */

const blockedV4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  blockedV4.addSubnet(net, bits, "ipv4");

// IPv6 is an allowlist: global unicast only. That leaves out loopback, link-local, unique-local and every form that
// carries an IPv4 address (::ffff:7f00:1, 64:ff9b::). 6to4 and Teredo carry one too, inside global unicast.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
blockedV6.addSubnet("2001::", 32, "ipv6");
blockedV6.addSubnet("2001:db8::", 32, "ipv6");
blockedV6.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blockedV4.check(ip, "ipv4");
  if (v === 6) return globalV6.check(ip, "ipv6") && !blockedV6.check(ip, "ipv6");
  return false;
}

const notPublic = (what: string) => new AppError("invalid_url", `${what} must resolve to a public address.`, "Use a publicly reachable https endpoint.");

type LookupCallback = (err: Error | null, address?: string | { address: string; family: number }[], family?: number) => void;

/** DNS for the connection itself, so a name can't pass a check and then resolve to somewhere else. */
export function publicLookup(host: string, options: { all?: boolean }, cb: LookupCallback) {
  lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => !isPublicAddress(a.address))) return cb(notPublic("The URL"));
    if (options.all) cb(null, addrs);
    else cb(null, addrs[0]!.address, addrs[0]!.family);
  });
}

const agent = new Agent({ connect: { lookup: publicLookup as LookupFunction } });

/** Reject a URL that isn't public. Dev and test allow any host, for local receivers. */
export async function assertPublicUrl(ctx: Ctx, raw: string, what: string, protocols = ["https:"]): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("invalid_url", `Not a valid URL: ${raw}`);
  }
  const prod = ctx.cfg.NODE_ENV === "production";
  if (!protocols.includes(url.protocol) && (prod || url.protocol !== "http:")) throw new AppError("invalid_url", `${what} must use https.`, "Provide an https:// URL.");
  if (url.username || url.password) throw new AppError("invalid_url", `${what} must not contain credentials.`);
  if (!prod) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw notPublic(what);
    return url;
  }
  await new Promise<void>((resolve, reject) =>
    publicLookup(host, {}, (err) => {
      if (!err) resolve();
      else reject(err instanceof AppError ? notPublic(what) : new AppError("invalid_url", `Cannot resolve ${host}.`, "Check the hostname."));
    }),
  );
  return url;
}

/** fetch for a URL that passed assertPublicUrl. It doesn't follow redirects: check each hop's URL first. */
export async function fetchPublic(ctx: Ctx, url: string, init: RequestInit & { redirect: "manual" | "error" }): Promise<Response> {
  if (ctx.cfg.NODE_ENV !== "production") return ctx.fetch(url, init);
  try {
    return await ctx.fetch(url, { ...init, dispatcher: agent } as RequestInit);
  } catch (e) {
    const cause = (e as Error).cause;
    throw cause instanceof AppError ? cause : e;
  }
}
