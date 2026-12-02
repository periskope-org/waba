import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeCtx, makeAccount, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload, recordMetaWebhook, processLogged } from "../src/core/ingest.js";
import { schema } from "../src/db/client.js";
import { pollEvents } from "../src/core/events.js";
import * as msg from "../src/core/messages.js";
import * as compliance from "../src/core/compliance.js";
import { isBsuid, recipientKey } from "../src/core/identity.js";
import { AppError } from "../src/lib/errors.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeAccount(t.ctx);
  await seedNumber(t.ctx, actor.accountId);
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
    const ev = (await pollEvents(t.ctx, actor.accountId, { types: ["message.received"] })).events[0]!;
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
    const types = (await pollEvents(t.ctx, actor.accountId, { types: ["contact.*"] })).events.map((e) => e.type);
    expect(types).toContain("contact.phone_shared");
    const history = await msg.listMessages(t.ctx, actor.accountId, { waId: U });
    expect(history.length).toBe(3);
    expect(history.every((m) => m.wa_id === "14155550123")).toBe(true);
    const info = await msg.contactInfo(t.ctx, actor.accountId, undefined, U);
    expect(info).toMatchObject({ wa_id: "14155550123", user_id: U, username: "ana.cooks", phone_known: true, service_window_open: true });

    // Sending to the user id now goes to the phone.
    await msg.sendMessage(t.ctx, actor, { to: U, message: { type: "text", text: "again" } });
    expect(sent[1]).toMatchObject({ to: "14155550123" });
  });

  it("applies the do-not-contact list across phone and user id", async () => {
    await processMetaPayload(t.ctx, fromUsername("STOP", "wamid.s"));
    expect((await compliance.listSuppressions(t.ctx, actor.accountId, {})).entries[0]).toMatchObject({ wa_id: U, reason: "opted_out" });
    // Later we learn their phone: the entry moves to the phone key and still matches both ids.
    await processMetaPayload(t.ctx, withPhone("14155550123", "ok", "wamid.p"));
    const entries = (await compliance.listSuppressions(t.ctx, actor.accountId, {})).entries;
    expect(entries).toEqual([expect.objectContaining({ wa_id: "14155550123", user_id: U })]);
    expect(await compliance.activeSuppression(t.ctx, actor.accountId, U)).toBeDefined();
    expect(await compliance.activeSuppression(t.ctx, actor.accountId, "+1 415 555 0123")).toBeDefined();

    // A phone listed by the business blocks sends to the person's user id too.
    await processMetaPayload(t.ctx, withPhone("447700900123", "hey", "wamid.q", U2));
    await compliance.addSuppressions(t.ctx, actor.accountId, "test", { wa_ids: ["+447700900123"], scope: "all", reason: "manual", source: "crm" });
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
    expect((await pollEvents(t.ctx, actor.accountId, { types: ["contact.identity_changed"] })).events[0]!.data).toMatchObject({ previous_user_id: U, user_id: U2 });
    expect(await compliance.activeSuppression(t.ctx, actor.accountId, U2)).toBeDefined();
    expect((await msg.listMessages(t.ctx, actor.accountId, { waId: U2 })).length).toBe(3);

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
    expect((await msg.contactInfo(t.ctx, actor.accountId, undefined, "14155550123")).user_id).toBe(U);
    // The raw webhook log is redacted too (only rows mentioning this person).
    const id1 = await recordMetaWebhook(t.ctx, Buffer.from(JSON.stringify(fromUsername("my address is 1 Main St", "wamid.raw"))));
    await processLogged(t.ctx, id1!);
    const id2 = await recordMetaWebhook(t.ctx, Buffer.from(JSON.stringify(withPhone("447700900123", "someone else", "wamid.other", U2))));
    await processLogged(t.ctx, id2!);
    const out = await compliance.eraseContact(t.ctx, actor, U);
    expect(out.raw_webhooks_redacted).toBe(1);
    const rawRows = await t.ctx.db.select().from(schema.metaWebhookLog);
    expect(JSON.stringify(rawRows)).not.toContain("1 Main St");
    expect(JSON.stringify(rawRows)).toContain("someone else");
    expect(out.contact_records_deleted).toBe(1);
    expect(out.messages_redacted).toBe(2);
    const entry = (await compliance.listSuppressions(t.ctx, actor.accountId, {})).entries[0];
    expect(entry).toMatchObject({ wa_id: "14155550123", user_id: U, reason: "erased", scope: "all" });
    expect(await compliance.activeSuppression(t.ctx, actor.accountId, U)).toBeDefined();
  });
});
