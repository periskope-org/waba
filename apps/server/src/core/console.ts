/** Read models for the web console. Everything is scoped to one account. */
import { and, count, desc, eq, gt, inArray, isNull, lt, max, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { audit } from "./access.js";
import { findCustomer } from "./customers.js";

const { phoneNumbers, whatsappAccounts, messages, webhookEndpoints, webhookDeliveries, oauthTokens, oauthClients, apiKeys, events } = schema;
const DAY = 86400_000;

export async function numbersOverview(ctx: Ctx, workspaceId: string) {
  const rows = await ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected"))).orderBy(desc(phoneNumbers.createdAt));
  const ws = await ctx.db.select().from(whatsappAccounts).where(eq(whatsappAccounts.workspaceId, workspaceId));
  const since = new Date(ctx.now().getTime() - DAY);
  const stats = await ctx.db
    .select({
      pn: messages.phoneNumberId,
      out: sql<number>`count(*) filter (where ${messages.direction} <> 'in')::int`,
      inn: sql<number>`count(*) filter (where ${messages.direction} = 'in')::int`,
      failed: sql<number>`count(*) filter (where ${messages.status} = 'failed')::int`,
      last: max(messages.createdAt),
    })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), gt(messages.createdAt, since)))
    .groupBy(messages.phoneNumberId);
  return rows.map((p) => {
    const s = stats.find((x) => x.pn === p.id);
    const w = ws.find((x) => x.id === p.whatsappAccountId);
    return { ...p, waba: w, sent24h: s?.out ?? 0, received24h: s?.inn ?? 0, failed24h: s?.failed ?? 0, lastMessageAt: s?.last ?? null };
  });
}

export async function webhookHealth(ctx: Ctx, workspaceId: string) {
  const eps = await ctx.db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), isNull(webhookEndpoints.deletedAt)))
    .orderBy(desc(webhookEndpoints.createdAt));
  return eps;
}

export async function messagesPage(
  ctx: Ctx,
  workspaceId: string,
  q: { phoneNumberId?: string; direction?: string; status?: string; waId?: string; before?: string; limit?: number },
) {
  const conds = [eq(messages.workspaceId, workspaceId)];
  // phoneNumberId here is our id (pn_…): the console links and filters by it.
  if (q.phoneNumberId) conds.push(eq(messages.phoneNumberId, q.phoneNumberId));
  if (q.direction === "in" || q.direction === "out" || q.direction === "echo") conds.push(eq(messages.direction, q.direction));
  if (q.status) conds.push(eq(messages.status, q.status));
  if (q.waId) {
    const c = await findCustomer(ctx, workspaceId, q.waId);
    if (!c) return [];
    conds.push(eq(messages.customerId, c.id));
  }
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(messages.createdAt, new Date(q.before)));
  return ctx.db.select().from(messages).where(and(...conds)).orderBy(desc(messages.createdAt)).limit(Math.min(q.limit ?? 50, 200));
}

export async function messageById(ctx: Ctx, workspaceId: string, id: string) {
  return ctx.db.query.messages.findFirst({ where: and(eq(messages.workspaceId, workspaceId), eq(messages.id, id)) });
}

export async function deliveriesPage(ctx: Ctx, workspaceId: string, q: { endpointId?: string; status?: string; before?: string; limit?: number }) {
  const conds = [eq(webhookDeliveries.workspaceId, workspaceId)];
  if (q.endpointId) conds.push(eq(webhookDeliveries.endpointId, q.endpointId));
  if (q.status === "pending" || q.status === "succeeded" || q.status === "failed" || q.status === "cancelled") conds.push(eq(webhookDeliveries.status, q.status));
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(webhookDeliveries.createdAt, new Date(q.before)));
  return ctx.db
    .select({ d: webhookDeliveries, eventId: events.id, eventType: events.type, url: webhookEndpoints.url })
    .from(webhookDeliveries)
    .innerJoin(events, eq(events.seq, webhookDeliveries.eventSeq))
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(...conds))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(Math.min(q.limit ?? 50, 200));
}

export async function deliveryDetail(ctx: Ctx, workspaceId: string, id: string) {
  const [row] = await ctx.db
    .select({ d: webhookDeliveries, e: events, url: webhookEndpoints.url })
    .from(webhookDeliveries)
    .innerJoin(events, eq(events.seq, webhookDeliveries.eventSeq))
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(eq(webhookDeliveries.workspaceId, workspaceId), eq(webhookDeliveries.id, id)));
  if (!row) return null;
  const attempts = await ctx.db
    .select()
    .from(schema.webhookAttempts)
    .where(eq(schema.webhookAttempts.deliveryId, id))
    .orderBy(desc(schema.webhookAttempts.attemptedAt));
  return { ...row, attempts };
}

/** AI apps connected over OAuth: one row per client with a live refresh or access token. */
export async function connectedApps(ctx: Ctx, workspaceId: string) {
  const rows = await ctx.db
    .select({ clientId: oauthTokens.clientId, scopes: sql<string[]>`max(${oauthTokens.scopes}::text)`, last: max(oauthTokens.createdAt), n: count() })
    .from(oauthTokens)
    .where(and(eq(oauthTokens.workspaceId, workspaceId), isNull(oauthTokens.revokedAt), gt(oauthTokens.expiresAt, ctx.now())))
    .groupBy(oauthTokens.clientId);
  if (!rows.length) return [];
  const clients = await ctx.db.select().from(oauthClients).where(inArray(oauthClients.clientId, rows.map((r) => r.clientId)));
  return rows.map((r) => {
    const info = clients.find((c) => c.clientId === r.clientId)?.info as { client_name?: string; client_uri?: string; redirect_uris?: string[] } | undefined;
    let name = info?.client_name;
    if (!name) {
      try {
        name = new URL(info?.redirect_uris?.[0] ?? r.clientId).host;
      } catch {
        name = r.clientId;
      }
    }
    const scopes = String(r.scopes ?? "").replace(/[{}"]/g, "").split(",").filter(Boolean);
    return { clientId: r.clientId, name, scopes, lastAuthorizedAt: r.last };
  });
}

export async function revokeApp(ctx: Ctx, workspaceId: string, clientId: string, by: string) {
  await ctx.db
    .update(oauthTokens)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(oauthTokens.workspaceId, workspaceId), eq(oauthTokens.clientId, clientId), isNull(oauthTokens.revokedAt)));
  await audit(ctx, workspaceId, by, "oauth.revoked", clientId);
}

/** Human labels for credential ids in logs: API key names and OAuth app names. */
export async function credentialLabels(ctx: Ctx, workspaceId: string) {
  const keys = await ctx.db.select({ id: apiKeys.id, name: apiKeys.name }).from(apiKeys).where(eq(apiKeys.workspaceId, workspaceId));
  const apps = await ctx.db
    .select({ clientId: oauthTokens.clientId })
    .from(oauthTokens)
    .where(eq(oauthTokens.workspaceId, workspaceId))
    .groupBy(oauthTokens.clientId);
  const clients = apps.length ? await ctx.db.select().from(oauthClients).where(inArray(oauthClients.clientId, apps.map((a) => a.clientId))) : [];
  const map = new Map<string, string>();
  for (const k of keys) map.set(k.id, `Key “${k.name}”`);
  for (const c of clients) map.set(c.clientId, ((c.info as { client_name?: string }).client_name ?? "OAuth app").slice(0, 60));
  return map;
}

/**
 * The Chats list: one row per conversation (a number and a customer or group), newest activity first, with
 * the last message and whether the 24-hour customer-service window is open. `q` matches a name, a username
 * or digits of a phone number. Cursor: `before` is the previous page's last activity time.
 */
export async function chatsPage(ctx: Ctx, workspaceId: string, q: { q?: string; phoneNumberId?: string; before?: string; limit?: number }) {
  const { chats, customers, customerIdentities } = schema;
  const activity = sql<Date>`coalesce(${chats.lastMessageAt}, ${chats.createdAt})`;
  const conds = [eq(chats.workspaceId, workspaceId)];
  if (q.phoneNumberId) conds.push(eq(chats.phoneNumberId, q.phoneNumberId));
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(sql`${activity} < ${new Date(q.before)}`);
  const term = q.q?.trim();
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const digits = term.replace(/\D/g, "");
    const byIdentity = ctx.db
      .select({ id: customerIdentities.customerId })
      .from(customerIdentities)
      .where(and(eq(customerIdentities.workspaceId, workspaceId), sql`${customerIdentities.value} ilike ${digits.length >= 3 ? `%${digits}%` : like}`));
    const byName = ctx.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.workspaceId, workspaceId), sql`(${customers.profileName} ilike ${like} or ${customers.username} ilike ${like})`));
    conds.push(sql`(${inArray(chats.customerId, byIdentity)} or ${inArray(chats.customerId, byName)} or ${chats.metaGroupId} ilike ${like})`);
  }
  const rows = await ctx.db
    .select({ chat: chats, name: customers.profileName, username: customers.username, activity })
    .from(chats)
    .leftJoin(customers, eq(customers.id, chats.customerId))
    .where(and(...conds))
    .orderBy(desc(activity), desc(chats.id))
    .limit(Math.min(q.limit ?? 50, 200));
  if (!rows.length) return [];

  const ids = rows.map((r) => r.chat.id);
  const custIds = rows.map((r) => r.chat.customerId).filter((x): x is string => !!x);
  const [last, phones, nums] = await Promise.all([
    ctx.db.selectDistinctOn([messages.chatId]).from(messages).where(inArray(messages.chatId, ids)).orderBy(messages.chatId, desc(messages.createdAt)),
    custIds.length
      ? ctx.db
          .select({ customerId: customerIdentities.customerId, value: customerIdentities.value })
          .from(customerIdentities)
          .where(and(inArray(customerIdentities.customerId, custIds), eq(customerIdentities.kind, "phone")))
      : Promise.resolve([] as { customerId: string; value: string }[]),
    ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.workspaceId, workspaceId)),
  ]);
  return rows.map((r) => ({
    ...r,
    phone: phones.find((p) => p.customerId === r.chat.customerId)?.value ?? null,
    number: nums.find((n) => n.id === r.chat.phoneNumberId) ?? null,
    last: last.find((m) => m.chatId === r.chat.id) ?? null,
  }));
}

/** One line of a message's content, for lists. */
export function preview(p: Record<string, unknown> | null, type: string): string {
  if (!p) return "(content removed after the retention period)";
  const t = (p.text as { body?: string } | undefined)?.body ?? (p.body as string | undefined);
  if (typeof t === "string") return t;
  const tpl = p.template as { name?: string } | undefined;
  if (tpl?.name) return `Template: ${tpl.name}`;
  const media = (p[type] as { caption?: string } | undefined)?.caption;
  if (media) return `${type}: ${media}`;
  const inter = p.interactive as { body?: { text?: string }; button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined;
  if (inter) return inter.body?.text ?? inter.button_reply?.title ?? inter.list_reply?.title ?? "Interactive";
  return type[0]!.toUpperCase() + type.slice(1);
}

type ChatRow = Awaited<ReturnType<typeof chatsPage>>[number];
const isoOf = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/** A chat as the console and the chat_list tool return it. */
export function chatOut(r: ChatRow, now: Date) {
  const closes = r.chat.lastInboundAt ? r.chat.lastInboundAt.getTime() + DAY : null;
  const open = closes !== null && closes > now.getTime();
  return {
    id: r.chat.id,
    kind: r.chat.kind,
    name: r.name ?? null,
    username: r.username,
    contact: r.phone ? `+${r.phone}` : (r.chat.metaGroupId ?? null),
    wa_id: r.phone,
    number: r.number ? { id: r.number.id, phone_number_id: r.number.metaPhoneNumberId, display_phone_number: r.number.displayPhoneNumber, verified_name: r.number.verifiedName } : null,
    last_message: r.last
      ? { id: r.last.id, direction: r.last.direction, type: r.last.type, status: r.last.status, preview: preview(r.last.payload, r.last.type), at: isoOf(r.last.createdAt) }
      : null,
    window_open: open,
    window_closes_at: open ? new Date(closes!).toISOString() : null,
    last_inbound_at: isoOf(r.chat.lastInboundAt),
    last_activity_at: isoOf(r.activity),
    first_contacted_at: isoOf(r.chat.createdAt),
  };
}
