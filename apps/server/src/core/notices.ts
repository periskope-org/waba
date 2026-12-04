/**
 * Notices: things that need a person's eyes, shown at the top of Home. waba.cloud posts them itself and any
 * AI agent can post one (notice_post) when it hits something only a human can decide or do. Each carries the
 * prompt the person's AI is given when they open it, so "open with the assistant" goes straight to work.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { actorLabel, audit } from "./access.js";

const { notices, phoneNumbers, oauthClients, apiKeys } = schema;

export type Severity = (typeof schema.NOTICE_SEVERITY)[number];
export const SYSTEM = "system";

export interface NoticeInput {
  severity?: Severity;
  title: string;
  body?: string;
  prompt?: string;
  /** Our phone number id. */
  phoneNumberId?: string | null;
  /** Posting again with the same key while it's open updates that notice instead of adding one. */
  dedupeKey?: string | null;
}

/** Post a notice, or update the open one with the same dedupe key. */
export async function postNotice(ctx: Ctx, workspaceId: string, source: string, n: NoticeInput) {
  const values = {
    severity: n.severity ?? "warning",
    title: n.title,
    body: n.body ?? "",
    prompt: n.prompt?.trim() || `Help me with this waba.cloud notice: ${n.title}. ${n.body ?? ""}`.trim(),
    phoneNumberId: n.phoneNumberId ?? null,
  };
  if (n.dedupeKey) {
    const open = await ctx.db.query.notices.findFirst({
      where: and(eq(notices.workspaceId, workspaceId), eq(notices.dedupeKey, n.dedupeKey), eq(notices.status, "open")),
    });
    if (open) {
      const [row] = await ctx.db
        .update(notices)
        .set({ ...values, source, updatedAt: ctx.now() })
        .where(eq(notices.id, open.id))
        .returning();
      return { notice: row!, created: false };
    }
  }
  const [row] = await ctx.db
    .insert(notices)
    .values({ id: newId("ntc"), workspaceId, source, dedupeKey: n.dedupeKey ?? null, ...values, createdAt: ctx.now(), updatedAt: ctx.now() })
    .returning();
  return { notice: row!, created: true };
}

/** Close a notice: resolved (it was dealt with) or dismissed (a person chose to ignore it). */
export async function closeNotice(ctx: Ctx, workspaceId: string, id: string, by: string, how: "resolved" | "dismissed", note?: string) {
  const n = await ctx.db.query.notices.findFirst({ where: and(eq(notices.id, id), eq(notices.workspaceId, workspaceId)) });
  if (!n) throw new AppError("not_found", `Notice ${id} not found`, "Call notice_list to see open notices.", 404);
  if (n.status !== "open") return n;
  const [row] = await ctx.db
    .update(notices)
    .set({ status: how, resolvedAt: ctx.now(), resolvedBy: by, resolution: note ?? null, updatedAt: ctx.now() })
    .where(eq(notices.id, id))
    .returning();
  await audit(ctx, workspaceId, by, `notice.${how}`, id, note ? { note } : undefined);
  return row!;
}

/** Close the open notice with this key, if any (a system check that no longer fails). */
export async function clearNotice(ctx: Ctx, workspaceId: string, dedupeKey: string) {
  await ctx.db
    .update(notices)
    .set({ status: "resolved", resolvedAt: ctx.now(), resolvedBy: SYSTEM, resolution: "Fixed", updatedAt: ctx.now() })
    .where(and(eq(notices.workspaceId, workspaceId), eq(notices.dedupeKey, dedupeKey), eq(notices.status, "open")));
}

const RANK: Record<string, number> = { urgent: 0, warning: 1, info: 2 };

export async function listNotices(ctx: Ctx, workspaceId: string, opts: { status?: "open" | "closed" | "all"; limit?: number } = {}) {
  const status = opts.status ?? "open";
  const rows = await ctx.db
    .select({ n: notices, phone: phoneNumbers.displayPhoneNumber, metaPhoneNumberId: phoneNumbers.metaPhoneNumberId })
    .from(notices)
    .leftJoin(phoneNumbers, eq(phoneNumbers.id, notices.phoneNumberId))
    .where(
      and(
        eq(notices.workspaceId, workspaceId),
        status === "open" ? eq(notices.status, "open") : status === "closed" ? inArray(notices.status, ["resolved", "dismissed"]) : undefined,
      ),
    )
    .orderBy(desc(notices.createdAt))
    .limit(opts.limit ?? 50);
  if (status === "open") rows.sort((a, b) => (RANK[a.n.severity] ?? 9) - (RANK[b.n.severity] ?? 9));
  const names = await sourceNames(ctx, rows.map((r) => r.n.source));
  return rows.map((r) => noticeOut(r.n, names, r.phone ? { display_phone_number: r.phone, phone_number_id: r.metaPhoneNumberId } : null));
}

/** "Claude", "Support bot (API key)", "waba.cloud" … instead of credential ids. */
async function sourceNames(ctx: Ctx, sources: string[]) {
  const out = new Map<string, string>([[SYSTEM, "waba.cloud"]]);
  const ids = (via: string) => [...new Set(sources.filter((s) => s.startsWith(`${via}:`)).map((s) => s.slice(via.length + 1)))];
  const clients = ids("oauth");
  if (clients.length)
    for (const c of await ctx.db.select().from(oauthClients).where(inArray(oauthClients.clientId, clients)))
      out.set(`oauth:${c.clientId}`, String((c.info as { client_name?: string }).client_name ?? "An AI app"));
  const keys = ids("api_key");
  if (keys.length) for (const k of await ctx.db.select().from(apiKeys).where(inArray(apiKeys.id, keys))) out.set(`api_key:${k.id}`, `${k.name} (API key)`);
  for (const s of sources) if (s.startsWith("console_agent:")) out.set(s, "waba.cloud assistant");
  return out;
}

export function noticeOut(n: typeof notices.$inferSelect, names: Map<string, string>, number: { display_phone_number: string | null; phone_number_id: string | null } | null) {
  return {
    id: n.id,
    severity: n.severity,
    title: n.title,
    body: n.body,
    prompt: n.prompt,
    posted_by: names.get(n.source) ?? (n.source.startsWith("api_key:") ? "An API key" : "An AI app"),
    number,
    status: n.status,
    created_at: n.createdAt.toISOString(),
    updated_at: n.updatedAt.toISOString(),
    resolved_at: n.resolvedAt?.toISOString() ?? null,
    resolution: n.resolution,
  };
}

export type NoticeOut = ReturnType<typeof noticeOut>;

/** For notice_post: resolve Meta's phone_number_id to ours. */
export async function postFromAgent(ctx: Ctx, actor: Actor, a: { severity?: Severity; title: string; body?: string; prompt?: string; phone_number_id?: string; dedupe_key?: string }) {
  let phoneNumberId: string | null = null;
  if (a.phone_number_id) {
    const p = await ctx.db.query.phoneNumbers.findFirst({ where: and(eq(phoneNumbers.workspaceId, actor.workspaceId), eq(phoneNumbers.metaPhoneNumberId, a.phone_number_id)) });
    if (!p) throw new AppError("not_found", `Phone number ${a.phone_number_id} is not in this workspace`, "Call phone_list for phone_number_id values, or leave it out.", 404);
    phoneNumberId = p.id;
  }
  const label = actorLabel(actor);
  const { notice, created } = await postNotice(ctx, actor.workspaceId, label, { ...a, phoneNumberId, dedupeKey: a.dedupe_key ? `agent:${a.dedupe_key}` : null });
  const names = await sourceNames(ctx, [label]);
  return {
    notice: noticeOut(notice, names, null),
    created,
    next: "The notice is at the top of Home in the console. Watch notice_list (status=closed) or check back later to see whether a person resolved it.",
  };
}
