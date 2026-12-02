/**
 * Who a customer is. WhatsApp identifies people by phone number (wa_id) and, since 2026, by a
 * business-scoped user id (BSUID, e.g. "US.13491208655302741918"; parent ids look like "US.ENT.…").
 * People who adopt a username may stop sharing their phone number, so webhooks can carry only the BSUID.
 *
 * Our key for a person (contacts.wa_id, messages.wa_id, suppressions.wa_id) is their phone number when
 * we know it, otherwise their BSUID. Whenever Meta shows both together, we link them: the BSUID is
 * stored next to the phone, and rows keyed by the BSUID move to the phone key. Look-ups (the
 * do-not-contact list in particular) match either id.
 *
 * Source: developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids
 */
import { and, eq, inArray, or } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";

const { contacts, messages, suppressions } = schema;

export const BSUID_RE = /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/;
export const isBsuid = (s: string) => BSUID_RE.test(s.trim());
const PHONE_RE = /^\d{7,15}$/;

/** A send target or lookup key: phone numbers become digits; BSUIDs are kept exactly (Meta rejects altered ids). */
export function recipientKey(input: string): string {
  const t = input.trim();
  if (isBsuid(t)) return t;
  return /^[+\d\s().-]+$/.test(t) ? t.replace(/[^\d]/g, "") : t;
}
export const isValidRecipient = (key: string) => PHONE_RE.test(key) || isBsuid(key);

/**
 * Record what a webhook or send response told us about a person and return the key to use for them.
 * Links phone ↔ BSUID when both are present, merging any rows that were keyed by the BSUID alone.
 */
export async function linkIdentity(
  ctx: Ctx,
  accountId: string,
  phoneNumberId: string,
  ids: { waId?: string | null; userId?: string | null; username?: string | null },
): Promise<string | null> {
  const waId = ids.waId ? recipientKey(ids.waId) : null;
  const userId = ids.userId?.trim() || null;
  if (!waId && !userId) return null;
  if (!userId) return waId;
  if (!waId) {
    // Only the BSUID: use the phone key if we linked this person before.
    const known = await ctx.db.query.contacts.findFirst({ where: and(eq(contacts.accountId, accountId), eq(contacts.userId, userId)) });
    if (known && known.waId !== userId) {
      if (ids.username && ids.username !== known.username) await ctx.db.update(contacts).set({ username: ids.username, updatedAt: ctx.now() }).where(eq(contacts.id, known.id));
      return known.waId;
    }
    return userId;
  }
  // Both: link. Rows keyed by the BSUID alone move to the phone key.
  const byBsuid = await ctx.db.query.contacts.findFirst({ where: and(eq(contacts.phoneNumberId, phoneNumberId), eq(contacts.waId, userId)) });
  const byPhone = await ctx.db.query.contacts.findFirst({ where: and(eq(contacts.phoneNumberId, phoneNumberId), eq(contacts.waId, waId)) });
  const now = ctx.now();
  if (byBsuid && !byPhone) {
    await ctx.db.update(contacts).set({ waId, userId, username: ids.username ?? byBsuid.username, updatedAt: now }).where(eq(contacts.id, byBsuid.id));
  } else if (byBsuid && byPhone) {
    const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));
    await ctx.db
      .update(contacts)
      .set({
        userId,
        username: ids.username ?? byPhone.username ?? byBsuid.username,
        lastInboundAt: latest(byPhone.lastInboundAt, byBsuid.lastInboundAt),
        optInAt: byPhone.optInAt ?? byBsuid.optInAt,
        optInSource: byPhone.optInSource ?? byBsuid.optInSource,
        updatedAt: now,
      })
      .where(eq(contacts.id, byPhone.id));
    await ctx.db.delete(contacts).where(eq(contacts.id, byBsuid.id));
  } else if (byPhone) {
    if (byPhone.userId !== userId || (ids.username && ids.username !== byPhone.username))
      await ctx.db.update(contacts).set({ userId, username: ids.username ?? byPhone.username, updatedAt: now }).where(eq(contacts.id, byPhone.id));
  } else {
    await ctx.db
      .insert(contacts)
      .values({ id: newId("ct"), accountId, phoneNumberId, waId, userId, username: ids.username ?? null })
      .onConflictDoNothing();
  }
  await ctx.db.update(messages).set({ waId, userId }).where(and(eq(messages.accountId, accountId), eq(messages.waId, userId)));
  // Do-not-contact: carry the BSUID onto the phone entry, or move a BSUID-only entry to the phone key.
  const supPhone = await ctx.db.query.suppressions.findFirst({ where: and(eq(suppressions.accountId, accountId), eq(suppressions.waId, waId)) });
  const supBsuid = await ctx.db.query.suppressions.findFirst({ where: and(eq(suppressions.accountId, accountId), eq(suppressions.waId, userId)) });
  if (supBsuid && !supPhone) await ctx.db.update(suppressions).set({ waId, userId, updatedAt: now }).where(eq(suppressions.id, supBsuid.id));
  else if (supPhone && supPhone.userId !== userId) await ctx.db.update(suppressions).set({ userId, updatedAt: now }).where(eq(suppressions.id, supPhone.id));
  if (supBsuid && supPhone && !supBsuid.liftedAt && supPhone.liftedAt) {
    // The BSUID entry is active, the phone one isn't: keep the active one under the phone key.
    await ctx.db.delete(suppressions).where(eq(suppressions.id, supPhone.id));
    await ctx.db.update(suppressions).set({ waId, userId, updatedAt: now }).where(eq(suppressions.id, supBsuid.id));
  } else if (supBsuid && supPhone) {
    await ctx.db.delete(suppressions).where(eq(suppressions.id, supBsuid.id));
  }
  return waId;
}

/** Every id we know for a person, given one of them (phone or BSUID). */
export async function allIds(ctx: Ctx, accountId: string, key: string): Promise<string[]> {
  const rows = await ctx.db
    .select({ waId: contacts.waId, userId: contacts.userId })
    .from(contacts)
    .where(and(eq(contacts.accountId, accountId), or(eq(contacts.waId, key), eq(contacts.userId, key))));
  const ids = new Set([key]);
  for (const r of rows) {
    ids.add(r.waId);
    if (r.userId) ids.add(r.userId);
  }
  return [...ids];
}

/** Meta regenerated a person's BSUID (they changed number, or their id changed): follow it everywhere. */
export async function bsuidChanged(ctx: Ctx, accountId: string, previous: string, next: string) {
  const now = ctx.now();
  await ctx.db.update(contacts).set({ userId: next, updatedAt: now }).where(and(eq(contacts.accountId, accountId), eq(contacts.userId, previous)));
  await ctx.db.update(contacts).set({ waId: next, userId: next, updatedAt: now }).where(and(eq(contacts.accountId, accountId), eq(contacts.waId, previous)));
  await ctx.db.update(suppressions).set({ userId: next, updatedAt: now }).where(and(eq(suppressions.accountId, accountId), eq(suppressions.userId, previous)));
  await ctx.db.update(suppressions).set({ waId: next, userId: next, updatedAt: now }).where(and(eq(suppressions.accountId, accountId), eq(suppressions.waId, previous)));
  await ctx.db.update(messages).set({ waId: next, userId: next }).where(and(eq(messages.accountId, accountId), eq(messages.waId, previous)));
}

export const idsWhere = (ids: string[]) => or(inArray(suppressions.waId, ids), inArray(suppressions.userId, ids));
