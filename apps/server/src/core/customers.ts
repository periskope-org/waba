/**
 * Customers: the people a workspace talks to. One row per person per workspace with a stable id; the ways
 * WhatsApp identifies them live in customer_identities:
 *  - phone: the WhatsApp number as digits (Meta's wa_id);
 *  - bsuid: business-scoped user id, e.g. "US.13491208655302741918", scoped to a Meta business portfolio.
 *    People who adopt a username may stop sharing their phone, so webhooks can carry only this;
 *  - parent_bsuid: shared across portfolios in a parent account ("US.ENT.…").
 *
 * When WhatsApp shows two ids together that we had filed under different customers, we merge: everything
 * moves to the older customer and the other gets merged_into_id. Nothing is rewritten by string.
 *
 * Source: developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";

const { customers, customerIdentities, consents, suppressions, chats, messages, broadcastRecipients } = schema;
export type Customer = typeof customers.$inferSelect;
export type IdentityKind = (typeof schema.IDENTITY_KIND)[number];

export const BSUID_RE = /^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/;
export const PARENT_BSUID_RE = /^[A-Z]{2}\.ENT\.[A-Za-z0-9]{1,128}$/;
const PHONE_RE = /^\d{7,15}$/;

export const isBsuid = (s: string) => BSUID_RE.test(s.trim()) || PARENT_BSUID_RE.test(s.trim());

/** Normalise an address: phone numbers become digits; user ids are kept exactly (Meta rejects altered ids). */
export function normAddress(input: string): string {
  const t = input.trim();
  if (isBsuid(t)) return t;
  return /^[+\d\s().-]+$/.test(t) ? t.replace(/[^\d]/g, "") : t;
}
export const isValidAddress = (a: string) => PHONE_RE.test(a) || isBsuid(a);
export const addressKind = (a: string): IdentityKind => (PARENT_BSUID_RE.test(a) ? "parent_bsuid" : BSUID_RE.test(a) ? "bsuid" : "phone");

export interface SeenIds {
  phone?: string | null;
  bsuid?: string | null;
  parentBsuid?: string | null;
  metaBusinessId?: string | null;
  profileName?: string | null;
  username?: string | null;
}

function idsOf(seen: SeenIds) {
  const out: Array<{ kind: IdentityKind; value: string }> = [];
  if (seen.phone) out.push({ kind: "phone", value: normAddress(seen.phone) });
  if (seen.bsuid) out.push({ kind: "bsuid", value: seen.bsuid.trim() });
  if (seen.parentBsuid) out.push({ kind: "parent_bsuid", value: seen.parentBsuid.trim() });
  return out.filter((i) => i.value);
}

/** Follow merged_into_id to the surviving customer. */
async function surviving(ctx: Ctx, id: string): Promise<Customer> {
  let c = await ctx.db.query.customers.findFirst({ where: eq(customers.id, id) });
  for (let i = 0; c?.mergedIntoId && i < 10; i++) c = await ctx.db.query.customers.findFirst({ where: eq(customers.id, c.mergedIntoId) });
  return c!;
}

type Identity = typeof customerIdentities.$inferSelect;

/** A person's id of one kind: the newest, because numbers and user ids change. Earlier ones stay on file to find them by. */
const currentId = <T extends { kind: string; value: string; firstSeenAt: Date }>(ids: T[], kind: IdentityKind): string | undefined =>
  ids.filter((i) => i.kind === kind).reduce<T | undefined>((a, b) => (a && a.firstSeenAt > b.firstSeenAt ? a : b), undefined)?.value;

/** True when these ids are another person's: a different user id in the same business portfolio. */
const isSomeoneElse = (ids: Identity[], bsuid: string, metaBusinessId?: string | null) => {
  const known = ids.filter((i) => i.kind === "bsuid" && i.metaBusinessId === (metaBusinessId ?? null));
  return known.length > 0 && !known.some((i) => i.value === bsuid);
};

/** The customer for an address (phone or user id), without creating one. */
export async function findCustomer(ctx: Ctx, workspaceId: string, address: string): Promise<Customer | null> {
  const value = normAddress(address);
  const row = await ctx.db.query.customerIdentities.findFirst({ where: and(eq(customerIdentities.workspaceId, workspaceId), eq(customerIdentities.value, value)) });
  return row ? surviving(ctx, row.customerId) : null;
}

/**
 * Record what WhatsApp (or the business) told us about a person and return their customer, creating it if
 * needed. Ids seen together are linked; if they belonged to different customers, those are merged.
 */
export async function resolveCustomer(ctx: Ctx, workspaceId: string, seen: SeenIds): Promise<Customer> {
  const ids = idsOf(seen);
  if (!ids.length) throw new Error("resolveCustomer needs at least one id");
  const now = ctx.now();
  const found = await ctx.db
    .select()
    .from(customerIdentities)
    .where(and(eq(customerIdentities.workspaceId, workspaceId), inArray(customerIdentities.value, ids.map((i) => i.value))));
  // A number its customer has moved off can be given to someone else: the number goes to them, the two people aren't merged.
  const phone = found.find((f) => f.kind === "phone");
  let reassigned: Identity | undefined;
  if (phone && seen.bsuid) {
    const known = await identitiesOf(ctx, (await surviving(ctx, phone.customerId)).id);
    if (currentId(known, "phone") !== phone.value && isSomeoneElse(known, seen.bsuid.trim(), seen.metaBusinessId)) reassigned = phone;
  }
  const owners = [...new Set(await Promise.all(found.filter((f) => f !== reassigned).map(async (f) => (await surviving(ctx, f.customerId)).id)))];
  let customer: Customer;
  if (!owners.length) {
    [customer] = (await ctx.db
      .insert(customers)
      .values({ id: newId("cus"), workspaceId, profileName: seen.profileName ?? null, username: seen.username ?? null, createdAt: now, updatedAt: now })
      .returning()) as [Customer];
  } else {
    const rows = await ctx.db.select().from(customers).where(inArray(customers.id, owners)).orderBy(asc(customers.createdAt));
    customer = rows[0]!;
    for (const other of rows.slice(1)) await mergeCustomers(ctx, customer, other);
  }
  for (const i of ids) {
    const existing = found.find((f) => f.value === i.value);
    if (existing) {
      if (existing.customerId !== customer.id || now.getTime() - existing.lastSeenAt.getTime() > 3600_000)
        await ctx.db.update(customerIdentities).set({ customerId: customer.id, lastSeenAt: now, ...(existing === reassigned ? { firstSeenAt: now } : {}) }).where(eq(customerIdentities.id, existing.id));
    } else {
      await ctx.db
        .insert(customerIdentities)
        .values({ id: newId("cid"), workspaceId, customerId: customer.id, kind: i.kind, value: i.value, metaBusinessId: i.kind === "phone" ? null : (seen.metaBusinessId ?? null), firstSeenAt: now, lastSeenAt: now })
        .onConflictDoNothing();
    }
  }
  const patch: Partial<Customer> = {};
  if (seen.profileName && seen.profileName !== customer.profileName) patch.profileName = seen.profileName;
  if (seen.username && seen.username !== customer.username) patch.username = seen.username;
  if (Object.keys(patch).length) {
    [customer] = (await ctx.db.update(customers).set({ ...patch, updatedAt: now }).where(eq(customers.id, customer.id)).returning()) as [Customer];
  }
  return customer;
}

/** Move everything from `loser` to `keep`, then mark loser merged. */
async function mergeCustomers(ctx: Ctx, keep: Customer, loser: Customer) {
  const now = ctx.now();
  await ctx.db.update(customerIdentities).set({ customerId: keep.id }).where(eq(customerIdentities.customerId, loser.id));
  // Chats: one per number and person. Where both have a chat on the same number, fold the loser's into keep's.
  const loserChats = await ctx.db.select().from(chats).where(eq(chats.customerId, loser.id));
  for (const lc of loserChats) {
    const kc = await ctx.db.query.chats.findFirst({ where: and(eq(chats.phoneNumberId, lc.phoneNumberId), eq(chats.customerId, keep.id)) });
    if (!kc) {
      await ctx.db.update(chats).set({ customerId: keep.id, updatedAt: now }).where(eq(chats.id, lc.id));
      continue;
    }
    const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));
    await ctx.db.update(messages).set({ chatId: kc.id }).where(eq(messages.chatId, lc.id));
    await ctx.db
      .update(chats)
      .set({ lastInboundAt: latest(kc.lastInboundAt, lc.lastInboundAt), lastMessageAt: latest(kc.lastMessageAt, lc.lastMessageAt), updatedAt: now })
      .where(eq(chats.id, kc.id));
    await ctx.db.delete(chats).where(eq(chats.id, lc.id));
  }
  await ctx.db.update(messages).set({ customerId: keep.id }).where(eq(messages.customerId, loser.id));
  // Consent and the do-not-contact list: keep's active entry wins; otherwise the loser's moves over.
  const merged = "merged into another record of the same person";
  if ((await ctx.db.select({ id: consents.id }).from(consents).where(and(eq(consents.customerId, keep.id), isNull(consents.withdrawnAt)))).length)
    await ctx.db.update(consents).set({ withdrawnAt: now, withdrawnReason: merged }).where(and(eq(consents.customerId, loser.id), isNull(consents.withdrawnAt)));
  if ((await ctx.db.select({ id: suppressions.id }).from(suppressions).where(and(eq(suppressions.customerId, keep.id), isNull(suppressions.liftedAt)))).length)
    await ctx.db.update(suppressions).set({ liftedAt: now, liftedBy: "system", liftedReason: merged }).where(and(eq(suppressions.customerId, loser.id), isNull(suppressions.liftedAt)));
  await ctx.db.update(consents).set({ customerId: keep.id }).where(eq(consents.customerId, loser.id));
  await ctx.db.update(suppressions).set({ customerId: keep.id }).where(eq(suppressions.customerId, loser.id));
  // Broadcasts: drop the loser's row where keep is already a recipient.
  const keepIn = (await ctx.db.select({ b: broadcastRecipients.broadcastId }).from(broadcastRecipients).where(eq(broadcastRecipients.customerId, keep.id))).map((r) => r.b);
  if (keepIn.length) await ctx.db.delete(broadcastRecipients).where(and(eq(broadcastRecipients.customerId, loser.id), inArray(broadcastRecipients.broadcastId, keepIn)));
  await ctx.db.update(broadcastRecipients).set({ customerId: keep.id }).where(eq(broadcastRecipients.customerId, loser.id));
  await ctx.db
    .update(customers)
    .set({ mergedIntoId: keep.id, profileName: keep.profileName ?? loser.profileName, username: keep.username ?? loser.username, updatedAt: now })
    .where(eq(customers.id, loser.id));
  if (!keep.profileName && loser.profileName) await ctx.db.update(customers).set({ profileName: loser.profileName }).where(eq(customers.id, keep.id));
  if (!keep.username && loser.username) await ctx.db.update(customers).set({ username: loser.username }).where(eq(customers.id, keep.id));
}

/** Meta regenerated someone's user id (they changed number, or their id changed): follow it. */
export async function bsuidChanged(ctx: Ctx, workspaceId: string, previous: string, next: string, metaBusinessId?: string | null) {
  const old = await findCustomer(ctx, workspaceId, previous);
  if (!old) return resolveCustomer(ctx, workspaceId, { bsuid: next, metaBusinessId });
  // Link the new id to the same person (merging if we'd already filed it separately).
  const c = await resolveCustomer(ctx, workspaceId, { bsuid: next, metaBusinessId });
  if (c.id !== old.id) await mergeCustomers(ctx, old.createdAt <= c.createdAt ? old : c, old.createdAt <= c.createdAt ? c : old);
  return surviving(ctx, old.id);
}

/** They moved to a new phone number: it becomes the one we send to. The old number still finds them. */
export async function phoneChanged(ctx: Ctx, workspaceId: string, customer: Customer, nextPhone: string, bsuid: string, metaBusinessId?: string | null): Promise<Customer> {
  const value = normAddress(nextPhone);
  const row = await ctx.db.query.customerIdentities.findFirst({ where: and(eq(customerIdentities.workspaceId, workspaceId), eq(customerIdentities.kind, "phone"), eq(customerIdentities.value, value)) });
  const owner = row && (await surviving(ctx, row.customerId));
  // Known from an import: the same person, so merge. Held by someone else before: only the number moves.
  if (owner && owner.id !== customer.id && !isSomeoneElse(await identitiesOf(ctx, owner.id), bsuid, metaBusinessId)) {
    const [keep, loser] = owner.createdAt < customer.createdAt ? [owner, customer] : [customer, owner];
    await mergeCustomers(ctx, keep, loser);
    customer = await surviving(ctx, keep.id);
  }
  const phones = (await identitiesOf(ctx, customer.id)).filter((i) => i.kind === "phone");
  if (currentId(phones, "phone") === value) return customer;
  const now = ctx.now();
  const firstSeenAt = new Date(Math.max(now.getTime(), ...phones.map((i) => i.firstSeenAt.getTime() + 1)));
  await ctx.db
    .insert(customerIdentities)
    .values({ id: newId("cid"), workspaceId, customerId: customer.id, kind: "phone", value, metaBusinessId: null, firstSeenAt, lastSeenAt: now })
    .onConflictDoUpdate({ target: [customerIdentities.workspaceId, customerIdentities.kind, customerIdentities.value], set: { customerId: customer.id, firstSeenAt, lastSeenAt: now } });
  return customer;
}

export async function identitiesOf(ctx: Ctx, customerId: string) {
  return ctx.db.select().from(customerIdentities).where(eq(customerIdentities.customerId, customerId)).orderBy(asc(customerIdentities.firstSeenAt));
}

/** The address to send to: their current phone number when known (Meta's advice), otherwise their user id. */
export async function sendAddress(ctx: Ctx, customerId: string, preferred?: string): Promise<string> {
  const ids = await identitiesOf(ctx, customerId);
  return currentId(ids, "phone") ?? (preferred && ids.some((i) => i.value === preferred) ? preferred : (currentId(ids, "bsuid") ?? ids[0]!.value));
}

/** The one-to-one chat between one of our numbers and a customer, created on first use. */
export async function chatFor(ctx: Ctx, workspaceId: string, phoneNumberId: string, customerId: string) {
  const found = await ctx.db.query.chats.findFirst({ where: and(eq(chats.phoneNumberId, phoneNumberId), eq(chats.customerId, customerId), eq(chats.kind, "individual")) });
  if (found) return found;
  await ctx.db.insert(chats).values({ id: newId("chat"), workspaceId, phoneNumberId, kind: "individual", customerId }).onConflictDoNothing();
  return (await ctx.db.query.chats.findFirst({ where: and(eq(chats.phoneNumberId, phoneNumberId), eq(chats.customerId, customerId), eq(chats.kind, "individual")) }))!;
}

/** Customers for many addresses at once (imports, broadcasts), creating the missing ones. */
export async function resolveMany(ctx: Ctx, workspaceId: string, addresses: string[]) {
  const values = [...new Set(addresses)];
  const out = new Map<string, string>();
  for (let i = 0; i < values.length; i += 500) {
    const chunk = values.slice(i, i + 500);
    const rows = await ctx.db
      .select({ value: customerIdentities.value, customerId: customerIdentities.customerId, merged: customers.mergedIntoId })
      .from(customerIdentities)
      .innerJoin(customers, eq(customers.id, customerIdentities.customerId))
      .where(and(eq(customerIdentities.workspaceId, workspaceId), inArray(customerIdentities.value, chunk)));
    for (const r of rows) out.set(r.value, r.merged ? (await surviving(ctx, r.customerId)).id : r.customerId);
    for (const v of chunk) if (!out.has(v)) out.set(v, (await resolveCustomer(ctx, workspaceId, addressKind(v) === "phone" ? { phone: v } : addressKind(v) === "bsuid" ? { bsuid: v } : { parentBsuid: v })).id);
  }
  return out;
}

/** Customer ids matching an address or a customer id (for filters). */
export async function customerIdsFor(ctx: Ctx, workspaceId: string, addressOrId: string) {
  if (addressOrId.startsWith("cus_")) return [addressOrId];
  const c = await findCustomer(ctx, workspaceId, addressOrId);
  return c ? [c.id] : [];
}

export const publicCustomer = (c: Customer, ids: Identity[]) => ({
  customer_id: c.id,
  wa_id: currentId(ids, "phone") ?? currentId(ids, "bsuid") ?? null,
  phone: currentId(ids, "phone") ?? null,
  user_id: currentId(ids, "bsuid") ?? null,
  parent_user_id: currentId(ids, "parent_bsuid") ?? null,
  username: c.username,
  profile_name: c.profileName,
});

