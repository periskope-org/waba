import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload, recordMetaWebhook, processLogged } from "../src/core/ingest.js";
import { schema } from "../src/db/client.js";
import { pollEvents } from "../src/core/events.js";
import * as msg from "../src/core/messages.js";
import * as compliance from "../src/core/compliance.js";
import { isBsuid, normAddress as recipientKey, resolveCustomer, identitiesOf, chatFor } from "../src/core/customers.js";
import { eq } from "drizzle-orm";
import { AppError } from "../src/lib/errors.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId);
});
afterEach(async () => t.close());

const U = "US.13491208655302741918";
const U2 = "US.99991208655302740000";
const nowTs = () => String(Math.floor(t.ctx.now().getTime() / 1000));
const wrap = (value: Record<string, unknown>) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, ...value } }] }],
});
/** A message from a username user: user id only, no phone. */
const fromUsername = (text: string, id: string, userId = U) =>
  wrap({ contacts: [{ user_id: userId, profile: { name: "Ana", username: "ana.cooks" } }], messages: [{ from_user_id: userId, id, timestamp: nowTs(), type: "text", text: { body: text } }] });
const withPhone = (phone: string, text: string, id: string, userId = U) =>
  wrap({ contacts: [{ wa_id: phone, user_id: userId, profile: { name: "Ana" } }], messages: [{ from: phone, from_user_id: userId, id, timestamp: nowTs(), type: "text", text: { body: text } }] });
async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected an error");
}

describe("usernames and business-scoped user ids", () => {
  it("keeps user ids exact and phone numbers as digits", () => {
    expect(recipientKey(" US.13491208655302741918 ")).toBe(U);
    expect(recipientKey("+1 (415) 555-0123")).toBe("14155550123");
    expect(isBsuid("US.ENT.11815799212886844830")).toBe(true);
    expect(isBsuid("14155550123")).toBe(false);
  });

  it("receives from a username user, replies to the user id, and links the phone when it appears", async () => {
    await processMetaPayload(t.ctx, fromUsername("hi", "wamid.1"));
    const ev = (await pollEvents(t.ctx, actor.workspaceId, { types: ["message.received"] })).events[0]!;
    expect(ev.data).toMatchObject({ from: U, user_id: U, username: "ana.cooks" });

    const sent: any[] = [];
    t.meta.on("POST", /^\/222\/messages$/, (r) => (sent.push(r.body), { messages: [{ id: "wamid.o" + sent.length }], contacts: [{ input: U, user_id: U }] }));
    await msg.sendMessage(t.ctx, actor, { to: U, message: { type: "text", text: "hello" } });
    expect(sent[0]).toMatchObject({ recipient: U });
    expect(sent[0].to).toBeUndefined();

    // They share their number (request-contact-info): history and contact move to the phone.
    await processMetaPayload(
      t.ctx,
      wrap({ contacts: [{ wa_id: "14155550123", user_id: U, profile: { name: "Ana" } }], messages: [{ from: "14155550123", from_user_id: U, origin: "contact_request", id: "wamid.2", timestamp: nowTs(), type: "contacts", contacts: [] }] }),
    );
    const types = (await pollEvents(t.ctx, actor.workspaceId, { types: ["contact.*"] })).events.map((e) => e.type);
    expect(types).toContain("contact.phone_shared");
    const history = await msg.listMessages(t.ctx, actor.workspaceId, { waId: U });
    expect(history.length).toBe(3);
    expect(history.every((m) => m.wa_id === "14155550123")).toBe(true);
    const info = await msg.contactInfo(t.ctx, actor.workspaceId, undefined, U);
    expect(info).toMatchObject({ wa_id: "14155550123", user_id: U, username: "ana.cooks", phone_known: true, service_window_open: true });

    // Sending to the user id now goes to the phone.
    await msg.sendMessage(t.ctx, actor, { to: U, message: { type: "text", text: "again" } });
    expect(sent[1]).toMatchObject({ to: "14155550123" });
  });

  it("applies the do-not-contact list across phone and user id", async () => {
    await processMetaPayload(t.ctx, fromUsername("STOP", "wamid.s"));
    expect((await compliance.listSuppressions(t.ctx, actor.workspaceId, {})).entries[0]).toMatchObject({ wa_id: U, reason: "opted_out" });
    // Later we learn their phone: the entry moves to the phone key and still matches both ids.
    await processMetaPayload(t.ctx, withPhone("14155550123", "ok", "wamid.p"));
    const entries = (await compliance.listSuppressions(t.ctx, actor.workspaceId, {})).entries;
    expect(entries).toEqual([expect.objectContaining({ wa_id: "14155550123", user_id: U })]);
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, U)).toBeDefined();
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, "+1 415 555 0123")).toBeDefined();

    // A phone listed by the business blocks sends to the person's user id too.
    await processMetaPayload(t.ctx, withPhone("447700900123", "hey", "wamid.q", U2));
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: ["+447700900123"], scope: "all", reason: "manual", source: "crm" });
    t.advance(25 * 3600_000);
    t.meta.on("GET", /^\/111\/message_templates$/, (r) => ({ data: [{ id: "tpl", name: r.query.get("name"), language: "en_US", category: "UTILITY", status: "APPROVED", components: [] }] }));
    const e = await err(msg.sendMessage(t.ctx, actor, { to: U2, message: { type: "template", template_name: "order", language: "en_US" } }));
    expect(e.code).toBe("do_not_contact");
  });

  it("follows a regenerated user id, and refuses authentication templates to id-only people", async () => {
    await processMetaPayload(t.ctx, fromUsername("hi", "wamid.1"));
    await processMetaPayload(t.ctx, fromUsername("STOP", "wamid.2"));
    await processMetaPayload(
      t.ctx,
      wrap({ messages: [{ from_user_id: U2, id: "wamid.3", timestamp: nowTs(), type: "system", system: { type: "user_changed_user_id", body: "changed", user_id: U2, previous_user_id: U } }] }),
    );
    expect((await pollEvents(t.ctx, actor.workspaceId, { types: ["contact.identity_changed"] })).events[0]!.data).toMatchObject({ previous_user_id: U, user_id: U2 });
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, U2)).toBeDefined();
    expect((await msg.listMessages(t.ctx, actor.workspaceId, { waId: U2 })).length).toBe(3);

    t.meta.on("GET", /^\/111\/message_templates$/, (r) => ({ data: [{ id: "tpl", name: r.query.get("name"), language: "en_US", category: "AUTHENTICATION", status: "APPROVED", components: [] }] }));
    const e = await err(msg.sendMessage(t.ctx, actor, { to: U2, message: { type: "template", template_name: "otp", language: "en_US" } }));
    expect(e.code).toBe("phone_required");
  });

  it("links ids from delivery statuses and erases every id on request", async () => {
    t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: "wamid.out" }], contacts: [{ input: "14155550123", wa_id: "14155550123" }] }));
    await processMetaPayload(t.ctx, fromUsername("hi", "wamid.1"));
    await processMetaPayload(
      t.ctx,
      wrap({ statuses: [{ id: "wamid.x", status: "delivered", recipient_id: "14155550123", recipient_user_id: U, timestamp: nowTs(), contacts: [{ wa_id: "14155550123", user_id: U, profile: { name: "Ana" } }] }] }),
    );
    expect((await msg.contactInfo(t.ctx, actor.workspaceId, undefined, "14155550123")).user_id).toBe(U);
    // The raw webhook log is redacted too (only rows mentioning this person).
    const id1 = await recordMetaWebhook(t.ctx, Buffer.from(JSON.stringify(fromUsername("my address is 1 Main St", "wamid.raw"))));
    await processLogged(t.ctx, id1!);
    const id2 = await recordMetaWebhook(t.ctx, Buffer.from(JSON.stringify(withPhone("447700900123", "someone else", "wamid.other", U2))));
    await processLogged(t.ctx, id2!);
    const out = await compliance.eraseContact(t.ctx, actor, U);
    expect(out.raw_webhooks_redacted).toBe(1);
    const rawRows = await t.ctx.db.select().from(schema.metaWebhooks);
    expect(JSON.stringify(rawRows)).not.toContain("1 Main St");
    expect(JSON.stringify(rawRows)).toContain("someone else");
    expect(out.messages_redacted).toBe(2);
    const entry = (await compliance.listSuppressions(t.ctx, actor.workspaceId, {})).entries[0];
    expect(entry).toMatchObject({ wa_id: "14155550123", reason: "erased", scope: "all" });
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, U)).toBeDefined();
  });
});

describe("customers", () => {
  it("merges two people into one when a message shows both ids, keeping history, chats, consent and the list", async () => {
    // Known separately first: a phone from an import, a user id from a username chat.
    await msg.recordOptIn(t.ctx, actor, { wa_id: "14155550123", source: "checkout" });
    await processMetaPayload(t.ctx, fromUsername("hi", "wamid.m1"));
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: [U], scope: "marketing", reason: "opted_out", source: "STOP" });
    const before = await t.ctx.db.select().from(schema.customers).where(eq(schema.customers.workspaceId, actor.workspaceId));
    expect(before.length).toBe(2);

    // A message carrying both ids links them.
    await processMetaPayload(t.ctx, withPhone("14155550123", "it's me", "wamid.m2"));
    const live = (await t.ctx.db.select().from(schema.customers).where(eq(schema.customers.workspaceId, actor.workspaceId))).filter((c) => !c.mergedIntoId);
    expect(live.length).toBe(1);
    const keep = live[0]!;
    expect((await identitiesOf(t.ctx, keep.id)).map((i) => i.value).sort()).toEqual(["14155550123", U].sort());

    // One chat on the number, holding both messages.
    const chats = await t.ctx.db.select().from(schema.chats).where(eq(schema.chats.customerId, keep.id));
    expect(chats.length).toBe(1);
    const msgs = await t.ctx.db.select().from(schema.messages).where(eq(schema.messages.chatId, chats[0]!.id));
    expect(msgs.length).toBe(2);

    // Consent and the do-not-contact entry followed the merge.
    expect(await msg.activeConsent(t.ctx, keep.id)).toBeTruthy();
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, "+1 415 555 0123")).toBeDefined();
    expect((await compliance.listSuppressions(t.ctx, actor.workspaceId, {})).entries.length).toBe(1);
  });

  it("finds the same customer from any of their ids and never duplicates identities", async () => {
    const a = await resolveCustomer(t.ctx, actor.workspaceId, { phone: "14155550123" });
    const b = await resolveCustomer(t.ctx, actor.workspaceId, { phone: "+1 (415) 555-0123", bsuid: U });
    const c = await resolveCustomer(t.ctx, actor.workspaceId, { bsuid: U });
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    expect((await identitiesOf(t.ctx, a.id)).length).toBe(2);
    const pn = (await t.ctx.db.select().from(schema.phoneNumbers))[0]!.id;
    const ch1 = await chatFor(t.ctx, actor.workspaceId, pn, a.id);
    const ch2 = await chatFor(t.ctx, actor.workspaceId, pn, a.id);
    expect(ch2.id).toBe(ch1.id);
  });

  it("keeps workspaces apart: the same phone is a different customer in another workspace", async () => {
    const other = await makeWorkspace(t.ctx, "other@shop.test");
    const a = await resolveCustomer(t.ctx, actor.workspaceId, { phone: "14155550123" });
    const b = await resolveCustomer(t.ctx, other.workspaceId, { phone: "14155550123" });
    expect(b.id).not.toBe(a.id);
  });
});

describe("a customer changes phone number", () => {
  const OLD = "14155550123";
  const NEW = "14155550188";
  const moved = (id: string, previous: string | undefined = U) =>
    wrap({
      messages: [{ from: OLD, from_user_id: U2, id, timestamp: nowTs(), type: "system", system: { type: "user_changed_number", body: `User A changed from ${OLD} to ${NEW}`, wa_id: NEW, user_id: U2, previous_user_id: previous } }],
    });
  const live = async () => (await t.ctx.db.select().from(schema.customers).where(eq(schema.customers.workspaceId, actor.workspaceId))).filter((c) => !c.mergedIntoId);
  const sentTo = () => {
    const to: string[] = [];
    t.meta.on("POST", /^\/222\/messages$/, (r) => (to.push(r.body.to), { messages: [{ id: "wamid.n" + to.length }], contacts: [{ input: r.body.to, wa_id: r.body.to }] }));
    return to;
  };

  it("sends to the new number, whichever number the caller names, and keeps history and opt-outs", async () => {
    const to = sentTo();
    await processMetaPayload(t.ctx, withPhone(OLD, "STOP", "wamid.1"));
    await processMetaPayload(t.ctx, moved("wamid.2"));
    await processMetaPayload(t.ctx, moved("wamid.3")); // Meta sends it more than once
    expect((await live()).length).toBe(1);
    expect((await pollEvents(t.ctx, actor.workspaceId, { types: ["contact.identity_changed"] })).events[0]!.data).toMatchObject({ previous_user_id: U, user_id: U2, wa_id: NEW, previous_wa_id: OLD });

    for (const a of [OLD, NEW, U2]) await msg.sendMessage(t.ctx, actor, { to: a, message: { type: "text", text: "hello" } });
    expect(to).toEqual([NEW, NEW, NEW]);
    expect(await msg.contactInfo(t.ctx, actor.workspaceId, undefined, OLD)).toMatchObject({ phone: NEW, user_id: U2 });
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, NEW)).toBeDefined();
    expect((await msg.listMessages(t.ctx, actor.workspaceId, { waId: NEW })).length).toBe(6);
  });

  it("works when the change is the first we hear of them, with or without a previous user id", async () => {
    const to = sentTo();
    await processMetaPayload(t.ctx, wrap({ messages: [{ ...(moved("wamid.1") as any).entry[0].changes[0].value.messages[0], system: { type: "user_changed_number", wa_id: NEW, user_id: U2 } }] }));
    await msg.sendMessage(t.ctx, actor, { to: OLD, message: { type: "text", text: "hello" } });
    expect(to).toEqual([NEW]);
    expect((await live()).length).toBe(1);
  });

  it("follows someone who goes back to their first number", async () => {
    const to = sentTo();
    await processMetaPayload(t.ctx, withPhone(OLD, "hi", "wamid.1"));
    await processMetaPayload(t.ctx, moved("wamid.2"));
    await processMetaPayload(t.ctx, wrap({ messages: [{ from: NEW, from_user_id: U, id: "wamid.3", timestamp: nowTs(), type: "system", system: { type: "user_changed_number", wa_id: OLD, user_id: U, previous_user_id: U2 } }] }));
    await msg.sendMessage(t.ctx, actor, { to: NEW, message: { type: "text", text: "hello" } });
    expect(to).toEqual([OLD]);
    expect((await live()).length).toBe(1);
  });

  it("treats the next holder of the old number as a different person", async () => {
    const to = sentTo();
    const U3 = "SD.5550001";
    await processMetaPayload(t.ctx, withPhone(OLD, "hi", "wamid.1"));
    await processMetaPayload(t.ctx, moved("wamid.2"));
    await processMetaPayload(t.ctx, withPhone(OLD, "I'm new here", "wamid.3", U3));
    expect((await live()).length).toBe(2);
    await msg.sendMessage(t.ctx, actor, { to: OLD, message: { type: "text", text: "for the new holder" } });
    await msg.sendMessage(t.ctx, actor, { to: U2, message: { type: "text", text: "for the person who moved" } });
    expect(to).toEqual([OLD, NEW]);
    expect((await msg.listMessages(t.ctx, actor.workspaceId, { waId: U3 })).length).toBe(2);
  });

  it("merges a new number known only from an import, but takes it over from someone else", async () => {
    await msg.recordOptIn(t.ctx, actor, { wa_id: NEW, source: "checkout" });
    await processMetaPayload(t.ctx, withPhone(OLD, "hi", "wamid.1"));
    await processMetaPayload(t.ctx, moved("wamid.2"));
    expect((await live()).length).toBe(1);

    const other = "447700900123";
    await processMetaPayload(t.ctx, withPhone(other, "hey", "wamid.4", "GB.777"));
    await processMetaPayload(t.ctx, wrap({ messages: [{ from: NEW, from_user_id: "GB.888", id: "wamid.5", timestamp: nowTs(), type: "system", system: { type: "user_changed_number", wa_id: other, user_id: "GB.888", previous_user_id: U2 } }] }));
    expect((await live()).length).toBe(2);
    expect((await msg.contactInfo(t.ctx, actor.workspaceId, undefined, "GB.888")).phone).toBe(other);
    expect((await msg.contactInfo(t.ctx, actor.workspaceId, undefined, "GB.777")).phone).toBeNull();
  });
});
