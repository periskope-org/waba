import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "../src/context.js";
import { chatsPage } from "../src/core/console.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { schema } from "../src/db/client.js";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId, { mode: "coexistence" });
});
afterEach(() => t.close());

const BIZ = "15550100000";
const hook = (field: string, value: Record<string, unknown>) =>
  processMetaPayload(t.ctx, {
    object: "whatsapp_business_account",
    entry: [
      { id: "111", changes: [{ field, value: { messaging_product: "whatsapp", metadata: { display_phone_number: BIZ, phone_number_id: "222" }, ...value } }] },
    ],
  });
const T0 = 1796119200;
const thread = (id: string, msgs: Record<string, unknown>[]) => ({ id, messages: msgs });
const msgIn = (id: string, from: string, ts: number, extra: Record<string, unknown> = { type: "text", text: { body: "hi" } }) => ({
  id,
  from,
  timestamp: String(ts),
  history_context: { status: "pending" },
  ...extra,
});
const msgOut = (id: string, ts: number, extra: Record<string, unknown> = { type: "text", text: { body: "hello" } }) => ({
  id,
  from: BIZ,
  timestamp: String(ts),
  history_context: { status: "read", from_me: true },
  ...extra,
});
const history = (progress: number, phase: number, threads: unknown[] = []) =>
  hook("history", { history: [{ metadata: { phase, progress, chunk_order: 1 }, threads }] });
const row = (wamid: string) => t.ctx.db.query.messages.findFirst({ where: eq(schema.messages.wamid, wamid) });
const sync = async () =>
  (await t.ctx.db.query.phoneNumbers.findFirst({ where: eq(schema.phoneNumbers.metaPhoneNumberId, "222") }))!.coexSync as Record<string, any>;

describe("coexistence sync", () => {
  it("fills in synced media, whether it arrives before or after its chat", async () => {
    const photo = { type: "image", image: { id: "media1", mime_type: "image/jpeg" } };
    const before = { id: "wamid.p1", from: "15550100101", timestamp: String(T0), ...photo };
    await hook("history", { messages: [before] });
    await history(50, 1, [
      thread("15550100101", [
        msgIn("wamid.p1", "15550100101", T0, { type: "media_placeholder" }),
        msgIn("wamid.p2", "15550100101", T0 + 5, { type: "media_placeholder" }),
        msgOut("wamid.p3", T0 + 9, { type: "media_placeholder" }),
      ]),
    ]);
    await hook("history", { messages: [{ ...before, id: "wamid.p2", timestamp: String(T0 + 5) }] });
    const echo = { id: "wamid.p3", from: BIZ, to: "15550100101", timestamp: String(T0 + 9), type: "audio", audio: { id: "media3" } };
    await hook("history", { message_echoes: [echo] });
    await hook("history", { message_echoes: [echo] }); // Meta repeats them.

    expect(await row("wamid.p1")).toMatchObject({ type: "image", direction: "in", status: "received", payload: { image: { id: "media1" } } });
    expect(await row("wamid.p2")).toMatchObject({ type: "image", direction: "in", status: "received" });
    expect(await row("wamid.p3")).toMatchObject({ type: "audio", direction: "echo", status: "read", payload: { audio: { id: "media3" } } });
    expect(await t.ctx.db.select().from(schema.chats)).toHaveLength(1);
  });

  it("doesn't report old media Meta can't download as a failed message, but still reports a failed send", async () => {
    const failed = (id: string, details: string) =>
      hook("messages", {
        statuses: [{ id, status: "failed", timestamp: String(T0 + 60), recipient_id: "15550100101", errors: [{ code: 131052, title: "Media download error", error_data: { details } }] }],
      });
    const gone = "This media is no longer available. Please ask the sender to resend it";
    await failed("wamid.early", gone); // Before its chat is stored.
    await history(100, 1, [
      thread("15550100101", [
        msgIn("wamid.early", "15550100101", T0, { type: "media_placeholder" }),
        msgIn("wamid.in", "15550100101", T0 + 1, { type: "media_placeholder" }),
        msgOut("wamid.echo", T0 + 2, { type: "media_placeholder" }),
      ]),
    ]);
    await failed("wamid.in", gone);
    await failed("wamid.echo", gone);
    expect(await row("wamid.early")).toMatchObject({ status: "received", failedAt: null });
    expect(await row("wamid.in")).toMatchObject({ status: "received", failedAt: null, error: null });
    expect(await row("wamid.echo")).toMatchObject({ status: "read", failedAt: null, error: null });

    const link = "Downloading media from weblink failed with http code 404";
    await failed("wamid.unknown", link);
    await t.ctx.db.update(schema.messages).set({ direction: "out" }).where(eq(schema.messages.wamid, "wamid.echo"));
    await hook("messages", { statuses: [{ id: "wamid.echo", status: "failed", timestamp: String(T0 + 90), recipient_id: "15550100101", errors: [{ code: 131052, error_data: { details: link } }] }] });
    expect(await row("wamid.echo")).toMatchObject({ status: "failed" });
    const failures = (await t.ctx.db.select().from(schema.events)).filter((e) => e.type === "message.failed").map((e) => (e.data as { wamid: string }).wamid);
    expect(failures).toContain("wamid.unknown");
    expect(failures).not.toContain("wamid.early");
    expect(failures).not.toContain("wamid.in");
  });

  it("an older progress update arriving late doesn't undo a finished sync", async () => {
    await history(0, 0);
    await history(100, 2);
    await history(26, 1);
    expect((await sync()).history).toMatchObject({ status: "completed", progress: 100 });
  });

  it("says when the business chose not to share its history", async () => {
    await hook("history", { history: [{ errors: [{ code: 2593109, title: "History sync is turned off" }] }] });
    expect((await sync()).history).toMatchObject({ status: "not_shared" });
  });

  it("sorts synced chats by their last message, without opening the 24-hour window", async () => {
    await history(100, 2, [
      thread("15550100102", [msgIn("wamid.a1", "15550100102", T0 + 900)]),
      thread("15550100103", [msgIn("wamid.b1", "15550100103", T0 + 100), msgOut("wamid.b2", T0 + 50)]),
    ]);
    const rows = await t.ctx.db
      .select()
      .from(schema.chats)
      .where(and(eq(schema.chats.workspaceId, actor.workspaceId)));
    const times = rows.map((r) => r.lastMessageAt!.getTime() / 1000).sort();
    expect(times).toEqual([T0 + 100, T0 + 900]);
    expect(rows.every((r) => r.lastInboundAt === null)).toBe(true);
    expect((await chatsPage(t.ctx, actor.workspaceId, {})) as unknown).toBeTruthy();
  });
});
