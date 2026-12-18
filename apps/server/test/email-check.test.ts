import { describe, expect, it } from "vitest";
import { EMAIL_RE } from "../src/core/team.js";
import { AutoSendMailer, InvalidRecipientError } from "../src/lib/mailer.js";

describe("sign-in email addresses", () => {
  it("accepts ordinary and international addresses", () => {
    for (const e of ["a@b.co", "first.last+tag@example.com", "x@mail.example.co.in", "ana@empresa.com.br", "user@xn--80ak6aa92e.com", "user@例え.jp"])
      expect(EMAIL_RE.test(e), e).toBe(true);
  });
  it("refuses addresses mail providers refuse", () => {
    for (const e of [
      "first..last@example.com",
      ".a@example.com",
      "a.@example.com",
      "a@example..com",
      "a@example.com.",
      "a@.example.com",
      "a@example",
      "a b@example.com",
      "a@@example.com",
      "@example.com",
    ])
      expect(EMAIL_RE.test(e), e).toBe(false);
  });
  it("AutoSend refusing the recipient is an invalid address, not a server error", async () => {
    const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const send = (f: typeof fetch) => new AutoSendMailer({ apiKey: "k", from: "s@waba.cloud", fetch: f }).send("a@b.co", "s", "t");
    await expect(send(reply(400, { success: false, error: { message: "To.email is invalid", code: "VALIDATION_ERROR" } }))).rejects.toBeInstanceOf(
      InvalidRecipientError,
    );
    const other = await send(reply(500, { success: false })).catch((e) => e);
    expect(other).toBeInstanceOf(Error);
    expect(other).not.toBeInstanceOf(InvalidRecipientError);
  });
});
