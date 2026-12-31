import { evaluateHealth } from "./safety.js";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { hmacSha256Hex, safeEqual } from "../lib/crypto.js";
import { newId, sha256 } from "../lib/ids.js";
import { handleInboundKeyword, handleMarketingStopped } from "./compliance.js";
import { recordRecipientStatus } from "./broadcasts.js";
import { emitEvent, type EventType } from "./events.js";
import { clearNotice, postNotice, SYSTEM } from "./notices.js";
import { bsuidChanged, chatFor, normAddress, phoneChanged, resolveCustomer, type SeenIds } from "./customers.js";
import { markOnboarded } from "./marketing.js";
import { markDisconnected } from "./waba.js";

const { metaWebhooks, whatsappAccounts, phoneNumbers, messages, templates, chats } = schema;
type WhatsappAccount = typeof whatsappAccounts.$inferSelect;
type PhoneRow = typeof phoneNumbers.$inferSelect;

export function verifyMetaSignature(appSecret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  return safeEqual(header.slice(7), hmacSha256Hex(appSecret, rawBody));
}

/** Store first, process after: Meta wants a fast 200 and retries for 7 days if we don't answer. */
export async function recordMetaWebhook(ctx: Ctx, rawBody: Buffer): Promise<number | null> {
  const text = rawBody.toString("utf8");
  const body = JSON.parse(text);
  const bodyHash = sha256(text);
  // Meta retries identical bodies; skip ones seen this week (downstream is idempotent anyway).
  const seen = await ctx.db
    .select({ id: metaWebhooks.id })
    .from(metaWebhooks)
    .where(and(eq(metaWebhooks.bodyHash, bodyHash), gt(metaWebhooks.receivedAt, new Date(ctx.now().getTime() - 7 * 86400_000))))
    .limit(1);
  if (seen.length) return null;
  const metaWabaId = body?.entry?.[0]?.id ? String(body.entry[0].id) : null;
  const waba = metaWabaId ? await connectedWaba(ctx, metaWabaId) : undefined;
  const rows = await ctx.db
    .insert(metaWebhooks)
    .values({ bodyHash, body, metaWabaId, workspaceId: waba?.workspaceId ?? null, receivedAt: ctx.now() })
    .returning({ id: metaWebhooks.id });
  return rows[0]?.id ?? null;
}

async function connectedWaba(ctx: Ctx, metaWabaId: string) {
  return ctx.db.query.whatsappAccounts.findFirst({ where: and(eq(whatsappAccounts.metaWabaId, metaWabaId), eq(whatsappAccounts.status, "connected")) });
}

export async function processLogged(ctx: Ctx, logId: number) {
  const row = await ctx.db.query.metaWebhooks.findFirst({ where: eq(metaWebhooks.id, logId) });
  if (!row || row.processedAt) return;
  try {
    await processMetaPayload(ctx, row.body);
    await ctx.db.update(metaWebhooks).set({ processedAt: ctx.now(), error: null }).where(eq(metaWebhooks.id, logId));
  } catch (e) {
    ctx.log.error({ err: e, logId }, "meta webhook processing failed");
    await ctx.db.update(metaWebhooks).set({ error: (e as Error).message }).where(eq(metaWebhooks.id, logId));
  }
}

/** Safety net: re-process anything that was stored but never finished (crash, deploy). */
export async function reprocessStale(ctx: Ctx) {
  const stale = await ctx.db
    .select({ id: metaWebhooks.id })
    .from(metaWebhooks)
    .where(and(isNull(metaWebhooks.processedAt), lt(metaWebhooks.receivedAt, new Date(ctx.now().getTime() - 60_000))))
    .limit(100);
  for (const r of stale) await processLogged(ctx, r.id);
  return stale.length;
}

type Change = { field: string; value: Record<string, any> };

export async function processMetaPayload(ctx: Ctx, body: Record<string, any>) {
  if (body.object !== "whatsapp_business_account") return;
  for (const entry of body.entry ?? []) {
    const metaWabaId = String(entry.id);
    const waba = await connectedWaba(ctx, metaWabaId);
    for (const change of (entry.changes ?? []) as Change[]) {
      // Partner events (MM_LITE_TERMS_SIGNED, PARTNER_APP_INSTALLED, …) arrive under the business id, naming the WABA in waba_info.
      const target = waba ?? (change.value?.waba_info?.waba_id ? await connectedWaba(ctx, String(change.value.waba_info.waba_id)) : undefined);
      if (!target) {
        ctx.log.warn({ metaWabaId, field: change.field }, "webhook for unknown WABA; ignoring");
        continue;
      }
      await handleChange(ctx, target, change);
    }
  }
}

const STATUS_RANK: Record<string, number> = { queued: 0, accepted: 1, sent: 2, delivered: 3, read: 4, played: 5 };

async function handleChange(ctx: Ctx, waba: WhatsappAccount, { field, value }: Change) {
  const workspaceId = waba.workspaceId;
  const pnId: string | undefined = value?.metadata?.phone_number_id;
  const phone: PhoneRow | undefined = pnId
    ? await ctx.db.query.phoneNumbers.findFirst({ where: and(eq(phoneNumbers.metaPhoneNumberId, pnId), eq(phoneNumbers.whatsappAccountId, waba.id)) })
    : undefined;
  const emit = (type: EventType, data: Record<string, unknown>, dedupeKey: string, metaPhoneNumberId: string | undefined = pnId, customerId?: string) =>
    emitEvent(ctx, { workspaceId, type, metaWabaId: waba.metaWabaId, metaPhoneNumberId, customerId, data, dedupeKey });
  /** Something a person has to look at: a notice on Home. Same key while open = update it. */
  const notice = (dedupeKey: string, n: { severity: "urgent" | "warning" | "info"; title: string; body: string; prompt: string }) =>
    postNotice(ctx, workspaceId, SYSTEM, { ...n, dedupeKey });
  const person = (ids: SeenIds) => resolveCustomer(ctx, workspaceId, { metaBusinessId: waba.metaBusinessId, ...ids });
  const needPhone = () => {
    if (!phone) throw new Error(`webhook for unknown phone number ${pnId} on WABA ${waba.metaWabaId}`);
    return phone;
  };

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
        const p = people.get(userId ?? "") ?? people.get(m.from ?? "") ?? {};
        if (m.type === "system" && (m.system?.type === "user_changed_number" || m.system?.type === "user_changed_user_id")) {
          const next = m.system.user_id ?? userId;
          const previous: string | undefined = m.system.previous_user_id;
          // `from` is still the old number here; system.wa_id is the new one (Meta leaves both out for people who hide their number).
          const newPhone: string | undefined = m.system.type === "user_changed_number" && m.system.wa_id ? normAddress(String(m.system.wa_id)) : undefined;
          if (next && previous !== next && (previous || newPhone)) {
            let c = previous ? await bsuidChanged(ctx, workspaceId, previous, next, waba.metaBusinessId) : await person({ phone: m.from, bsuid: next });
            if (m.from) c = await person({ phone: m.from, bsuid: next });
            if (newPhone) c = await phoneChanged(ctx, workspaceId, c, newPhone, next, waba.metaBusinessId);
            await emit(
              "contact.identity_changed",
              { previous_user_id: previous ?? null, user_id: next, reason: m.system.type, wa_id: newPhone ?? m.from ?? null, previous_wa_id: newPhone ? (m.from ?? null) : null, customer_id: c.id },
              `idc:${m.id}`,
              pnId,
              c.id,
            );
          }
        }
        const pn = needPhone();
        const customer = await person({ phone: m.from, bsuid: userId, parentBsuid: m.from_parent_user_id, profileName: p.name, username: p.username });
        const from: string = m.from ?? userId;
        if (m.type === "contacts" && m.origin === "contact_request" && m.from && userId) {
          await emit("contact.phone_shared", { wa_id: m.from, user_id: userId, username: p.username ?? null, customer_id: customer.id }, `ps:${m.id}`, pnId, customer.id);
        }
        const at = new Date(Number(m.timestamp) * 1000);
        const chat = await chatFor(ctx, workspaceId, pn.id, customer.id);
        const later = (d: Date | null) => (!d || at > d ? at : d);
        await ctx.db.update(chats).set({ lastInboundAt: later(chat.lastInboundAt), lastMessageAt: later(chat.lastMessageAt), updatedAt: ctx.now() }).where(eq(chats.id, chat.id));
        await ctx.db
          .insert(messages)
          .values({ id: newId("msg"), workspaceId, chatId: chat.id, customerId: customer.id, phoneNumberId: pn.id, address: from, direction: "in", wamid: m.id, type: m.type, payload: m, status: "received", createdAt: at })
          .onConflictDoNothing();
        await emit(
          "message.received",
          {
            wamid: m.id,
            from,
            customer_id: customer.id,
            user_id: userId ?? null,
            username: p.username ?? null,
            profile_name: p.name ?? null,
            type: m.type,
            timestamp: at.toISOString(),
            message: m,
            reply_window_expires_at: new Date(at.getTime() + 24 * 3600_000).toISOString(),
          },
          `in:${m.id}`,
          pnId,
          customer.id,
        );
        // "STOP"-style opt-outs: record them so marketing is blocked automatically.
        const text: string = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        if (text && (await handleInboundKeyword(ctx, { workspaceId, metaWabaId: waba.metaWabaId, metaPhoneNumberId: pnId!, customerId: customer.id, address: from, text, wamid: m.id })) === "stop") {
          await evaluateHealth(ctx, workspaceId);
        }
      }
      // Marketing Messages API click tracking.
      for (const a of value.user_actions ?? []) {
        if (a.action_type !== "marketing_messages_link_click" && a.action_type !== "landing_page_view") continue;
        const phoneId = a.from ?? a.wa_id;
        const bsuid = a.from_user_id ?? a.user_id;
        const c = phoneId || bsuid ? await person({ phone: phoneId, bsuid }) : null;
        const click = a.marketing_messages_link_click_data ?? a.landing_page_view_data ?? null;
        await emit(
          "message.link_clicked",
          { wamid: a.context?.id ?? a.message_id ?? null, from: phoneId ?? bsuid ?? null, customer_id: c?.id ?? null, action: a.action_type, click, timestamp: a.timestamp ? new Date(Number(a.timestamp) * 1000).toISOString() : null },
          `click:${click?.click_id ?? sha256(JSON.stringify(a)).slice(0, 32)}`,
          pnId,
          c?.id,
        );
      }
      // Sent/delivered/read statuses carry the person's ids together: link them.
      for (const st of value.statuses ?? []) {
        const c = (st.contacts ?? value.contacts ?? []).find((x: { user_id?: string; wa_id?: string }) => x.user_id === st.recipient_user_id || (st.recipient_id && x.wa_id === st.recipient_id));
        const phoneId = st.recipient_id ?? c?.wa_id;
        const bsuid = st.recipient_user_id ?? c?.user_id;
        const customer = phoneId || bsuid ? await person({ phone: phoneId, bsuid, parentBsuid: st.recipient_parent_user_id ?? c?.parent_user_id, username: c?.profile?.username }) : null;
        const status: string = st.status;
        const at = new Date(Number(st.timestamp) * 1000);
        const row = await ctx.db.query.messages.findFirst({ where: eq(messages.wamid, st.id) });
        const lostMedia = status === "failed" && isLostSyncedMedia(st.errors, row?.direction);
        if (row && !lostMedia) {
          const update: Partial<typeof messages.$inferInsert> = { updatedAt: ctx.now() };
          // Forward only: a late "delivered" never overwrites "read". "failed" always wins.
          if (status === "failed" || (STATUS_RANK[status] ?? 0) >= (STATUS_RANK[row.status] ?? 0)) update.status = status;
          if (status === "sent" && !row.sentAt) update.sentAt = at;
          if (status === "delivered" && !row.deliveredAt) update.deliveredAt = at;
          if (status === "read" && !row.readAt) update.readAt = at;
          if (status === "failed" && !row.failedAt) update.failedAt = at;
          if (st.pricing) {
            update.pricing = st.pricing;
            update.pricingCategory = st.pricing.category ?? null;
            update.billable = typeof st.pricing.billable === "boolean" ? st.pricing.billable : null;
          }
          if (st.errors) update.error = { errors: st.errors };
          await ctx.db.update(messages).set(update).where(eq(messages.id, row.id));
        }
        if (!lostMedia) await recordRecipientStatus(ctx, st.id, status, st.errors);
        const type = !lostMedia && (`message.${status}` as EventType) in EVENT_SET ? (`message.${status}` as EventType) : "meta.unhandled";
        const recipient = phoneId ?? bsuid ?? null;
        await emit(
          type,
          {
            wamid: st.id,
            status,
            recipient,
            customer_id: customer?.id ?? row?.customerId ?? null,
            recipient_user_id: bsuid ?? null,
            timestamp: at.toISOString(),
            pricing: st.pricing ?? null,
            errors: st.errors ?? null,
            biz_opaque_callback_data: st.biz_opaque_callback_data ?? null,
          },
          `st:${st.id}:${status}`,
          pnId,
          customer?.id ?? row?.customerId ?? undefined,
        );
        // 131050: the person turned off marketing from this business in WhatsApp. Keep them off our sends too.
        const customerId = customer?.id ?? row?.customerId;
        if (status === "failed" && customerId && recipient && (st.errors ?? []).some((e: { code?: number }) => Number(e.code) === 131050)) {
          await handleMarketingStopped(ctx, { workspaceId, metaWabaId: waba.metaWabaId, metaPhoneNumberId: pnId!, customerId, address: recipient, wamid: st.id });
        }
      }
      if ((value.statuses ?? []).some((s: { status: string }) => s.status === "failed")) await evaluateHealth(ctx, workspaceId);
      return;
    }

    case "smb_message_echoes": {
      for (const m of value.message_echoes ?? []) {
        const pn = needPhone();
        const customer = await person({ phone: m.to, bsuid: m.to_user_id });
        const to: string = m.to ?? m.to_user_id;
        const at = new Date(Number(m.timestamp) * 1000);
        const chat = await chatFor(ctx, workspaceId, pn.id, customer.id);
        await ctx.db
          .insert(messages)
          .values({ id: newId("msg"), workspaceId, chatId: chat.id, customerId: customer.id, phoneNumberId: pn.id, address: to, direction: "echo", wamid: m.id, type: m.type, payload: m, status: "sent", sentAt: at, createdAt: at })
          .onConflictDoNothing();
        await ctx.db.update(chats).set({ lastMessageAt: at, updatedAt: ctx.now() }).where(and(eq(chats.id, chat.id)));
        await emit("message.echo", { wamid: m.id, to, customer_id: customer.id, type: m.type, timestamp: at.toISOString(), message: m }, `echo:${m.id}`, pnId, customer.id);
      }
      return;
    }

    case "history": {
      const businessNumber = value.metadata?.display_phone_number?.replace(/\D/g, "");
      // Media in synced chats comes in its own webhooks, before or after the chat itself (where it's a media_placeholder).
      for (const m of [...(value.messages ?? []), ...(value.message_echoes ?? [])]) {
        const pn = needPhone();
        const fromBusiness = m.from && m.from === businessNumber;
        const placeholder = and(eq(messages.phoneNumberId, pn.id), eq(messages.wamid, m.id), eq(messages.type, "media_placeholder"));
        const fill = () => ctx.db.update(messages).set({ type: m.type, payload: m, updatedAt: ctx.now() }).where(placeholder).returning({ id: messages.id });
        if ((await fill()).length) continue;
        const phoneId = fromBusiness ? m.to : m.from;
        const userId = fromBusiness ? m.to_user_id : m.from_user_id;
        const customer = await person({ phone: phoneId, bsuid: userId });
        const chat = await chatFor(ctx, workspaceId, pn.id, customer.id);
        const at = new Date(Number(m.timestamp) * 1000);
        const added = await ctx.db
          .insert(messages)
          .values({
            id: newId("msg"),
            workspaceId,
            chatId: chat.id,
            customerId: customer.id,
            phoneNumberId: pn.id,
            address: phoneId ?? userId,
            direction: fromBusiness ? "echo" : "in",
            wamid: m.id,
            type: m.type,
            payload: m,
            status: fromBusiness ? "historical" : "received",
            createdAt: at,
          })
          .onConflictDoNothing()
          .returning({ id: messages.id });
        if (added.length) await chatActive(ctx, chat.id, at);
        else await fill(); // Its chat was stored in the meantime.
      }
      for (const h of value.history ?? []) {
        const threads = h.threads ?? [];
        let count = 0;
        for (const t of threads) {
          const pn = needPhone();
          const threadId = String(t.id);
          const customer = await person(/^[A-Z]{2}\./.test(threadId) ? { bsuid: threadId } : { phone: threadId });
          const chat = await chatFor(ctx, workspaceId, pn.id, customer.id);
          let latest: Date | undefined;
          for (const m of t.messages ?? []) {
            const at = new Date(Number(m.timestamp) * 1000);
            if (!latest || at > latest) latest = at;
            const fromBusiness = m.from && m.from === businessNumber;
            await ctx.db
              .insert(messages)
              .values({
                id: newId("msg"),
                workspaceId,
                chatId: chat.id,
                customerId: customer.id,
                phoneNumberId: pn.id,
                address: threadId,
                direction: fromBusiness ? "echo" : "in",
                wamid: m.id,
                type: m.type,
                payload: m,
                // For messages the business received, history_context.status says whether it read them; that's not a delivery status.
                status: fromBusiness ? (m.history_context?.status ?? "historical") : "received",
                createdAt: at,
              })
              .onConflictDoNothing();
            count++;
          }
          if (latest) await chatActive(ctx, chat.id, latest);
        }
        const declined = (h.errors ?? []).some((e: { code?: number }) => Number(e.code) === HISTORY_NOT_SHARED);
        if (pnId) {
          await mergeCoex(ctx, pnId, {
            history: declined
              ? { status: "not_shared" }
              : { status: h.metadata?.progress === 100 ? "completed" : "in_progress", progress: h.metadata?.progress, phase: h.metadata?.phase },
          });
        }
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
        if (!s.contact.phone_number && !s.contact.user_id) continue;
        if (s.action === "add") {
          await person({ phone: s.contact.phone_number, bsuid: s.contact.user_id, profileName: s.contact.full_name ?? s.contact.first_name });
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
        .set({ metaStatus: value.event, rejectedReason: value.reason && value.reason !== "NONE" ? value.reason : null, updatedAt: ctx.now() })
        .where(and(eq(templates.whatsappAccountId, waba.id), eq(templates.metaTemplateId, String(value.message_template_id))));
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
      if (value.event === "REJECTED") await evaluateHealth(ctx, workspaceId);
      const key = `tpl:${value.message_template_id}`;
      const name = String(value.message_template_name ?? "a template");
      if (value.event === "REJECTED" || value.event === "PAUSED" || value.event === "DISABLED") {
        const why = value.reason && value.reason !== "NONE" ? ` Meta's reason: ${String(value.reason).replace(/_/g, " ").toLowerCase()}.` : "";
        await notice(key, {
          severity: value.event === "REJECTED" ? "warning" : "urgent",
          title: `Template ${name} was ${String(value.event).toLowerCase()}`,
          body: `${value.event === "REJECTED" ? "It can't be sent until a fixed version is approved." : "Sends using it will fail until it's fixed."}${why}`,
          prompt: `My WhatsApp template "${name}" (${value.message_template_language ?? ""}) was ${String(value.event).toLowerCase()} by Meta.${why} Explain why and draft a version that will be approved.`,
        });
      } else if (value.event === "APPROVED") await clearNotice(ctx, workspaceId, key);
      return;
    }

    case "template_category_update": {
      if (value.new_category) {
        await ctx.db.update(templates).set({ category: value.new_category, updatedAt: ctx.now() }).where(and(eq(templates.whatsappAccountId, waba.id), eq(templates.metaTemplateId, String(value.message_template_id))));
      }
      await emit("template.category_updated", { ...value, template_id: String(value.message_template_id) }, `tplcat:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "message_template_quality_update": {
      await ctx.db
        .update(templates)
        .set({ metaQualityScore: value.new_quality_score, updatedAt: ctx.now() })
        .where(and(eq(templates.whatsappAccountId, waba.id), eq(templates.metaTemplateId, String(value.message_template_id))));
      await emit("template.quality_updated", { ...value, template_id: String(value.message_template_id) }, `tplq:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "phone_number_quality_update": {
      const display = String(value.display_phone_number ?? "").replace(/\D/g, "");
      const all = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.whatsappAccountId, waba.id));
      const pn = all.find((p) => (p.displayPhoneNumber ?? "").replace(/\D/g, "") === display);
      if (pn) {
        const flagged = value.event === "FLAGGED";
        const unflagged = value.event === "UNFLAGGED";
        await ctx.db
          .update(phoneNumbers)
          .set({
            ...(value.current_limit ? { metaMessagingLimit: value.current_limit } : {}),
            ...(flagged ? { marketingPausedReason: "Quality flagged by Meta (RED). Marketing paused until it recovers.", metaQualityRating: "RED" } : {}),
            ...(unflagged ? { marketingPausedReason: null } : {}),
            updatedAt: ctx.now(),
          })
          .where(eq(phoneNumbers.id, pn.id));
      }
      await emit("phone_number.quality_updated", { ...value }, `pnq:${sha256(JSON.stringify(value)).slice(0, 32)}`, pn?.metaPhoneNumberId);
      return;
    }

    case "phone_number_name_update": {
      await emit("phone_number.name_updated", { ...value }, `pnn:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      return;
    }

    case "account_update": {
      const ev: string = value.event;
      if (ev === "PARTNER_REMOVED" || ev === "ACCOUNT_OFFBOARDED") {
        await markDisconnected(ctx, waba.id);
        await emit("whatsapp_account.disconnected", { reason: ev, ...value }, `acct:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
        await notice(`acct:${waba.metaWabaId}:disconnected`, {
          severity: "urgent",
          title: `${waba.name ?? "A WhatsApp account"} was disconnected`,
          body: "Its numbers can't send or receive through waba.cloud until it's connected again.",
          prompt: `My WhatsApp Business Account ${waba.metaWabaId} was disconnected from waba.cloud (${ev}). What happened, and how do I reconnect it?`,
        });
      } else {
        if (ev === "ACCOUNT_RECONNECTED") {
          await ctx.db.update(whatsappAccounts).set({ status: "connected", disconnectedAt: null, updatedAt: ctx.now() }).where(eq(whatsappAccounts.id, waba.id));
          await clearNotice(ctx, workspaceId, `acct:${waba.metaWabaId}:disconnected`);
        }
        if (ev === "ACCOUNT_VIOLATION" || ev === "ACCOUNT_RESTRICTION" || ev === "DISABLED_UPDATE") {
          await notice(`acct:${waba.metaWabaId}:${ev}`, {
            severity: "urgent",
            title: ev === "ACCOUNT_VIOLATION" ? "Meta found a policy violation" : ev === "ACCOUNT_RESTRICTION" ? "Meta restricted your WhatsApp account" : "Meta disabled your WhatsApp account",
            body: "Sending may be limited. Read what Meta said and what to change.",
            prompt: `Meta sent ${ev} for my WhatsApp Business Account ${waba.metaWabaId}: ${JSON.stringify(value).slice(0, 500)}. Explain what it means, what's limited, and what I should do.`,
          });
        }
        if (ev === "MM_LITE_TERMS_SIGNED") {
          const target = String(value.waba_info?.waba_id ?? value.waba_id ?? waba.metaWabaId);
          const w = target === waba.metaWabaId ? waba : await connectedWaba(ctx, target);
          if (w && w.workspaceId === workspaceId) await markOnboarded(ctx, w);
        }
        await emit("whatsapp_account.updated", { ...value }, `acct:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      }
      return;
    }

    case "account_review_update":
      await ctx.db.update(whatsappAccounts).set({ metaReviewStatus: value.decision, updatedAt: ctx.now() }).where(eq(whatsappAccounts.id, waba.id));
      await emit("whatsapp_account.updated", { review: value }, `rev:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      if (value.decision === "REJECTED")
        await notice(`acct:${waba.metaWabaId}:review`, {
          severity: "urgent",
          title: "Meta rejected your WhatsApp account review",
          body: "Sending is limited until the account passes review.",
          prompt: `Meta rejected the review of my WhatsApp Business Account ${waba.metaWabaId}. What does that mean and how do I appeal or fix it?`,
        });
      else if (value.decision === "APPROVED") await clearNotice(ctx, workspaceId, `acct:${waba.metaWabaId}:review`);
      return;

    case "account_alerts":
    case "business_capability_update":
      await emit("whatsapp_account.alert", { field, ...value }, `alert:${sha256(JSON.stringify(value)).slice(0, 32)}`, undefined);
      if (field === "account_alerts" && value.alert_info) {
        const a = value.alert_info as { alert_severity?: string; alert_status?: string; alert_type?: string; alert_description?: string };
        const key = `alert:${value.entity_id ?? waba.metaWabaId}:${a.alert_type ?? "alert"}`;
        if (a.alert_status === "NONE" || a.alert_status === "RESOLVED") await clearNotice(ctx, workspaceId, key);
        else
          await notice(key, {
            severity: a.alert_severity === "CRITICAL" ? "urgent" : a.alert_severity === "WARNING" ? "warning" : "info",
            title: a.alert_description ? a.alert_description.slice(0, 120) : `Meta alert: ${String(a.alert_type ?? "").replace(/_/g, " ").toLowerCase()}`,
            body: a.alert_description ?? "",
            prompt: `Meta sent this alert for my WhatsApp account: ${JSON.stringify(value).slice(0, 500)}. Explain it and tell me what to do.`,
          });
      }
      return;

    default:
      await emit("meta.unhandled", { field, value }, `raw:${field}:${sha256(JSON.stringify(value)).slice(0, 32)}`);
  }
}

const EVENT_SET: Record<string, true> = { "message.sent": true, "message.delivered": true, "message.read": true, "message.played": true, "message.failed": true };

/**
 * While syncing chat history, Meta reports old media it can no longer download as a "failed" status, even on messages the
 * customer sent. Nothing failed to send. It often comes before the message itself is stored; then only the wording tells it
 * apart from a media link we sent that Meta couldn't fetch (same code).
 */
const isLostSyncedMedia = (errors: { code?: number; error_data?: { details?: string } }[] | undefined, direction?: string) =>
  (errors ?? []).some((e) => Number(e.code) === 131052 && (direction ? direction !== "out" : /ask the sender to resend/i.test(e.error_data?.details ?? "")));

/** Meta's error when the business chose not to share its chat history. */
const HISTORY_NOT_SHARED = 2593109;

/**
 * A synced chat's last activity, so chats sort by it. Not last_inbound_at: messages from before the number was
 * connected don't open the 24-hour window.
 */
async function chatActive(ctx: Ctx, chatId: string, at: Date) {
  await ctx.db
    .update(chats)
    .set({ lastMessageAt: at, updatedAt: ctx.now() })
    .where(and(eq(chats.id, chatId), or(isNull(chats.lastMessageAt), lt(chats.lastMessageAt, at))));
}

/** Records sync progress. Meta's chunks arrive in parallel and out of order, so progress only moves forward. */
async function mergeCoex(ctx: Ctx, phoneNumberId: string, patch: Record<string, Record<string, any>>) {
  await ctx.db.transaction(async (tx) => {
    const [p] = await tx.select().from(phoneNumbers).where(and(eq(phoneNumbers.metaPhoneNumberId, phoneNumberId), eq(phoneNumbers.status, "connected"))).for("update");
    if (!p) return;
    const cur = (p.coexSync ?? {}) as Record<string, any>;
    const merged = { ...cur };
    for (const [k, v] of Object.entries(patch)) {
      const old = cur[k] ?? {};
      if (old.status === "completed" || (old.progress ?? -1) > (v.progress ?? 100)) continue;
      merged[k] = { ...old, ...v };
    }
    await tx.update(phoneNumbers).set({ coexSync: merged }).where(eq(phoneNumbers.id, p.id));
  });
}
