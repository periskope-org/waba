import { evaluateHealth } from "./safety.js";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { hmacSha256Hex, safeEqual } from "../lib/crypto.js";
import { newId, sha256 } from "../lib/ids.js";
import { handleInboundKeyword, handleMarketingStopped } from "./compliance.js";
import { recordRecipientStatus } from "./broadcasts.js";
import { emitEvent, type EventType } from "./events.js";
import { upsertContact } from "./messages.js";
import { bsuidChanged, linkIdentity } from "./identity.js";
import { markOnboarded } from "./marketing.js";

const { metaWebhookLog, wabas, phoneNumbers, messages, templates } = schema;

export function verifyMetaSignature(appSecret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  return safeEqual(header.slice(7), hmacSha256Hex(appSecret, rawBody));
}

/** Store first, process after: Meta wants a fast 200 and retries for 7 days if we don't answer. */
export async function recordMetaWebhook(ctx: Ctx, rawBody: Buffer): Promise<number | null> {
  const body = JSON.parse(rawBody.toString("utf8"));
  const rows = await ctx.db
    .insert(metaWebhookLog)
    .values({ bodyHash: sha256(rawBody.toString("utf8")), body })
    .onConflictDoNothing()
    .returning({ id: metaWebhookLog.id });
  return rows[0]?.id ?? null;
}

export async function processLogged(ctx: Ctx, logId: number) {
  const row = await ctx.db.query.metaWebhookLog.findFirst({ where: eq(metaWebhookLog.id, logId) });
  if (!row || row.processedAt) return;
  try {
    await processMetaPayload(ctx, row.body);
    await ctx.db.update(metaWebhookLog).set({ processedAt: ctx.now(), error: null }).where(eq(metaWebhookLog.id, logId));
  } catch (e) {
    ctx.log.error({ err: e, logId }, "meta webhook processing failed");
    await ctx.db.update(metaWebhookLog).set({ error: (e as Error).message }).where(eq(metaWebhookLog.id, logId));
  }
}

/** Safety net: re-process anything that was stored but never finished (crash, deploy). */
export async function reprocessStale(ctx: Ctx) {
  const stale = await ctx.db
    .select({ id: metaWebhookLog.id })
    .from(metaWebhookLog)
    .where(and(isNull(metaWebhookLog.processedAt), lt(metaWebhookLog.receivedAt, new Date(ctx.now().getTime() - 60_000))))
    .limit(100);
  for (const r of stale) await processLogged(ctx, r.id);
  return stale.length;
}

type Change = { field: string; value: Record<string, any> };

export async function processMetaPayload(ctx: Ctx, body: Record<string, any>) {
  if (body.object !== "whatsapp_business_account") return;
  for (const entry of body.entry ?? []) {
    const wabaId = String(entry.id);
    const waba = await ctx.db.query.wabas.findFirst({ where: eq(wabas.wabaId, wabaId) });
    if (!waba) {
      ctx.log.warn({ wabaId }, "webhook for unknown WABA; ignoring");
      continue;
    }
    for (const change of (entry.changes ?? []) as Change[]) {
      await handleChange(ctx, waba, change);
    }
  }
}

async function handleChange(ctx: Ctx, waba: typeof wabas.$inferSelect, { field, value }: Change) {
  const accountId = waba.accountId;
  const pnId: string | undefined = value?.metadata?.phone_number_id;
  const emit = (type: EventType, data: Record<string, unknown>, dedupeKey: string, phoneNumberId = pnId) =>
    emitEvent(ctx, { accountId, type, wabaId: waba.wabaId, phoneNumberId, data, dedupeKey });

  switch (field) {
    case "messages": {
      // Usernames/BSUIDs: `from` (phone) can be missing; `from_user_id` (business-scoped id) is always there.
      const people = new Map<string, { name?: string; username?: string }>();
      for (const c of value.contacts ?? []) {
        const p = { name: c.profile?.name, username: c.profile?.username };
        if (c.wa_id) people.set(String(c.wa_id), p);
        if (c.user_id) people.set(String(c.user_id), p);
      }
      for (const m of value.messages ?? []) {
        const userId: string | undefined = m.from_user_id;
        const person = people.get(userId ?? "") ?? people.get(m.from ?? "") ?? {};
        if (m.type === "system" && (m.system?.type === "user_changed_number" || m.system?.type === "user_changed_user_id")) {
          const next = m.system.user_id ?? userId;
          const previous = m.system.previous_user_id;
          if (previous && next && previous !== next) {
            await bsuidChanged(ctx, accountId, previous, next);
            await emit("contact.identity_changed", { previous_user_id: previous, user_id: next, reason: m.system.type, wa_id: m.from ?? null }, `idc:${m.id}`);
          }
        }
        const from = (await linkIdentity(ctx, accountId, pnId!, { waId: m.from, userId, username: person.username }))!;
        if (m.type === "contacts" && m.origin === "contact_request" && m.from && userId) {
          await emit("contact.phone_shared", { wa_id: from, user_id: userId, username: person.username ?? null }, `ps:${m.id}`);
        }
        const at = new Date(Number(m.timestamp) * 1000);
        await upsertContact(ctx, accountId, pnId!, from, { profileName: person.name, lastInboundAt: at, ...(userId ? { userId } : {}), ...(person.username ? { username: person.username } : {}) });
        await ctx.db
          .insert(messages)
          .values({ id: newId("msg"), accountId, phoneNumberId: pnId!, waId: from, userId: userId ?? null, direction: "in", wamid: m.id, type: m.type, payload: m, status: "received", createdAt: at })
          .onConflictDoNothing();
        await emit(
          "message.received",
          {
            wamid: m.id,
            from,
            user_id: userId ?? null,
            username: person.username ?? null,
            profile_name: person.name ?? null,
            type: m.type,
            timestamp: at.toISOString(),
            message: m,
            reply_window_expires_at: new Date(at.getTime() + 24 * 3600_000).toISOString(),
          },
          `in:${m.id}`,
        );
        // "STOP"-style opt-outs: record them so marketing is blocked automatically.
        const text: string = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        if (text && (await handleInboundKeyword(ctx, { accountId, wabaId: waba.wabaId, phoneNumberId: pnId!, waId: from, text, wamid: m.id })) === "stop") {
          await evaluateHealth(ctx, accountId);
        }
      }
      // Marketing Messages API click tracking.
      for (const a of value.user_actions ?? []) {
        if (a.action_type !== "marketing_messages_link_click" && a.action_type !== "landing_page_view") continue;
        const key = await linkIdentity(ctx, accountId, pnId!, { waId: a.from ?? a.wa_id, userId: a.from_user_id ?? a.user_id });
        const click = a.marketing_messages_link_click_data ?? a.landing_page_view_data ?? null;
        await emit(
          "message.link_clicked",
          { wamid: a.context?.id ?? a.message_id ?? null, from: key, action: a.action_type, click, timestamp: a.timestamp ? new Date(Number(a.timestamp) * 1000).toISOString() : null },
          `click:${click?.click_id ?? sha256(JSON.stringify(a)).slice(0, 32)}`,
        );
      }
      // Sent/delivered/read statuses carry the person's ids together: link them.
      const statusKey = new Map<string, string>();
      for (const s of value.statuses ?? []) {
        const c = (s.contacts ?? value.contacts ?? []).find((x: { user_id?: string; wa_id?: string }) => x.user_id === s.recipient_user_id || (s.recipient_id && x.wa_id === s.recipient_id));
        const key = await linkIdentity(ctx, accountId, pnId!, { waId: s.recipient_id ?? c?.wa_id, userId: s.recipient_user_id ?? c?.user_id, username: c?.profile?.username });
        if (key) statusKey.set(s.id, key);
      }
      for (const s of value.statuses ?? []) {
        const status: string = s.status;
        const update: Record<string, unknown> = { status, updatedAt: ctx.now() };
        if (s.pricing) update.pricing = s.pricing;
        if (s.errors) update.error = { errors: s.errors };
        await ctx.db.update(messages).set(update).where(eq(messages.wamid, s.id));
        await recordRecipientStatus(ctx, s.id, status, s.errors);
        const type = (`message.${status}` as EventType) in EVENT_SET ? (`message.${status}` as EventType) : "meta.unhandled";
        await emit(
          type,
          {
            wamid: s.id,
            status,
            recipient: statusKey.get(s.id) ?? s.recipient_id ?? s.recipient_user_id,
            recipient_user_id: s.recipient_user_id ?? null,
            timestamp: new Date(Number(s.timestamp) * 1000).toISOString(),
            pricing: s.pricing ?? null,
            errors: s.errors ?? null,
            biz_opaque_callback_data: s.biz_opaque_callback_data ?? null,
          },
          `st:${s.id}:${status}`,
        );
      }
      for (const s of value.statuses ?? []) {
        // 131050: the person turned off marketing from this business in WhatsApp. Keep them off our sends too.
        if (s.status === "failed" && (s.errors ?? []).some((e: { code?: number }) => Number(e.code) === 131050) && (s.recipient_id ?? s.recipient_user_id)) {
          await handleMarketingStopped(ctx, { accountId, wabaId: waba.wabaId, phoneNumberId: pnId!, waId: statusKey.get(s.id) ?? String(s.recipient_id ?? s.recipient_user_id), wamid: s.id });
        }
      }
      if ((value.statuses ?? []).some((s: { status: string }) => s.status === "failed")) await evaluateHealth(ctx, accountId);
      return;
    }

    case "smb_message_echoes": {
      for (const m of value.message_echoes ?? []) {
        const to = (await linkIdentity(ctx, accountId, pnId!, { waId: m.to, userId: m.to_user_id }))!;
        await ctx.db
          .insert(messages)
          .values({ id: newId("msg"), accountId, phoneNumberId: pnId!, waId: to, direction: "echo", wamid: m.id, type: m.type, payload: m, status: "sent" })
          .onConflictDoNothing();
        await emit("message.echo", { wamid: m.id, to, type: m.type, timestamp: new Date(Number(m.timestamp) * 1000).toISOString(), message: m }, `echo:${m.id}`);
      }
      return;
    }

    case "history": {
      for (const h of value.history ?? []) {
        const threads = h.threads ?? [];
        let count = 0;
        for (const t of threads) {
          for (const m of t.messages ?? []) {
            const fromBusiness = m.from && m.from === value.metadata?.display_phone_number?.replace(/\D/g, "");
            await ctx.db
              .insert(messages)
              .values({
                id: newId("msg"),
                accountId,
                phoneNumberId: pnId!,
                waId: String(t.id),
                direction: fromBusiness ? "echo" : "in",
                wamid: m.id,
                type: m.type,
                payload: m,
                status: m.history_context?.status ?? "historical",
                createdAt: new Date(Number(m.timestamp) * 1000),
              })
              .onConflictDoNothing();
            count++;
          }
        }
        if (pnId) await mergeCoex(ctx, pnId, { history: { status: h.metadata?.progress === 100 ? "completed" : "in_progress", progress: h.metadata?.progress, phase: h.metadata?.phase } });
        await emit(
          "coexistence.history_synced",
          { metadata: h.metadata ?? null, threads: threads.length, messages: count, errors: h.errors ?? null },
          `hist:${sha256(JSON.stringify(h)).slice(0, 32)}`,
        );
      }
      return;
    }

    case "smb_app_state_sync": {
      let added = 0;
      for (const s of value.state_sync ?? []) {
        if (s.type !== "contact" || !s.contact) continue;
        const waId = await linkIdentity(ctx, accountId, pnId!, { waId: s.contact.phone_number, userId: s.contact.user_id });
        if (!waId) continue;
        if (s.action === "add") {
          await upsertContact(ctx, accountId, pnId!, waId, { profileName: s.contact.full_name ?? s.contact.first_name });
          added++;
        }
      }
      if (pnId) await mergeCoex(ctx, pnId, { smb_app_state_sync: { status: "completed" } });
      await emit("coexistence.contacts_synced", { contacts: added, raw_count: (value.state_sync ?? []).length }, `sync:${sha256(JSON.stringify(value)).slice(0, 32)}`);
      return;
    }

    case "message_template_status_update": {
      await ctx.db
        .update(templates)
        .set({ status: value.event, rejectedReason: value.reason && value.reason !== "NONE" ? value.reason : null, updatedAt: ctx.now() })
        .where(eq(templates.templateId, String(value.message_template_id)));
      await emit(
        "template.status_updated",
        {
          template_id: String(value.message_template_id),
          name: value.message_template_name,
          language: value.message_template_language,
          status: value.event,
          reason: value.reason ?? null,
          category: value.message_template_category ?? null,
          details: value.rejection_info ?? value.other_info ?? value.disable_info ?? null,
        },
        `tpl:${value.message_template_id}:${value.event}:${sha256(JSON.stringify(value)).slice(0, 12)}`,
        undefined,
      );
      if (value.event === "REJECTED") await evaluateHealth(ctx, accountId);
      return;
    }

    case "template_category_update": {
      if (value.new_category) {
        await ctx.db.update(templates).set({ category: value.new_category, updatedAt: ctx.now() }).where(eq(templates.templateId, String(value.message_template_id)));
      }
      await emit("template.category_updated", { ...value, template_id: String(value.message_template_id) }, `tplcat:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "message_template_quality_update": {
      await ctx.db
        .update(templates)
        .set({ qualityScore: value.new_quality_score, updatedAt: ctx.now() })
        .where(eq(templates.templateId, String(value.message_template_id)));
      await emit("template.quality_updated", { ...value, template_id: String(value.message_template_id) }, `tplq:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "phone_number_quality_update": {
      const display = String(value.display_phone_number ?? "").replace(/\D/g, "");
      const all = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.wabaRef, waba.id));
      const pn = all.find((p) => (p.displayPhoneNumber ?? "").replace(/\D/g, "") === display);
      if (pn) {
        const flagged = value.event === "FLAGGED";
        const unflagged = value.event === "UNFLAGGED";
        await ctx.db
          .update(phoneNumbers)
          .set({
            ...(value.current_limit ? { messagingLimit: value.current_limit } : {}),
            ...(flagged ? { sendingPausedReason: "Quality flagged by Meta (RED). Marketing paused until it recovers.", qualityRating: "RED" } : {}),
            ...(unflagged ? { sendingPausedReason: null } : {}),
            updatedAt: ctx.now(),
          })
          .where(eq(phoneNumbers.id, pn.id));
      }
      await emit("phone_number.quality_updated", { ...value }, `pnq:${sha256(JSON.stringify(value)).slice(0, 32)}`, pn?.phoneNumberId);
      return;
    }

    case "phone_number_name_update": {
      await emit("phone_number.name_updated", { ...value }, `pnn:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "account_update": {
      const ev: string = value.event;
      if (ev === "PARTNER_REMOVED" || ev === "ACCOUNT_OFFBOARDED") {
        await ctx.db.update(wabas).set({ status: "disconnected", updatedAt: ctx.now() }).where(eq(wabas.id, waba.id));
        await emit("waba.disconnected", { reason: ev, ...value }, `acct:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      } else {
        if (ev === "ACCOUNT_RECONNECTED") await ctx.db.update(wabas).set({ status: "connected", updatedAt: ctx.now() }).where(eq(wabas.id, waba.id));
        if (ev === "MM_LITE_TERMS_SIGNED") {
          const target = String(value.waba_info?.waba_id ?? value.waba_id ?? waba.wabaId);
          const w = target === waba.wabaId ? waba : await ctx.db.query.wabas.findFirst({ where: eq(wabas.wabaId, target) });
          if (w && w.accountId === accountId) await markOnboarded(ctx, w);
        }
        await emit("waba.updated", { ...value }, `acct:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      }
      return;
    }

    case "account_review_update":
      await ctx.db.update(wabas).set({ reviewStatus: value.decision, updatedAt: ctx.now() }).where(eq(wabas.id, waba.id));
      await emit("waba.updated", { review: value }, `rev:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;

    case "account_alerts":
    case "business_capability_update":
      await emit("account.alert", { field, ...value }, `alert:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;

    default:
      await emit("meta.unhandled", { field, value }, `raw:${field}:${sha256(JSON.stringify(value)).slice(0, 32)}`);
  }
}

const EVENT_SET: Record<string, true> = { "message.sent": true, "message.delivered": true, "message.read": true, "message.failed": true };

async function mergeCoex(ctx: Ctx, phoneNumberId: string, patch: Record<string, unknown>) {
  const p = await ctx.db.query.phoneNumbers.findFirst({ where: eq(phoneNumbers.phoneNumberId, phoneNumberId) });
  if (!p) return;
  const cur = (p.coexSync ?? {}) as Record<string, any>;
  const merged = { ...cur };
  for (const [k, v] of Object.entries(patch)) merged[k] = { ...(cur[k] ?? {}), ...(v as object) };
  await ctx.db.update(phoneNumbers).set({ coexSync: merged }).where(eq(phoneNumbers.id, p.id));
}
