import { afterEach, describe, expect, it } from "vitest";
import { makeCtx } from "./helpers.js";
import * as access from "../src/core/access.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
afterEach(async () => t.close());

describe("App Review sign-in", () => {
  it("gives the review address its fixed code without sending email", async () => {
    t = await makeCtx({ REVIEW_LOGIN: "Meta-Review@waba.cloud:246810" });
    const ch = await access.startEmailChallenge(t.ctx, { email: "meta-review@waba.cloud", purpose: "login" });
    expect(t.mailer.sent).toHaveLength(0);
    const ws = await access.verifyEmailChallenge(t.ctx, { challengeId: ch.challengeId, code: "246810" });
    expect(ws.email).toBe("meta-review@waba.cloud");
  });

  it("keeps random emailed codes for everyone else, and the usual attempt limit", async () => {
    t = await makeCtx({ REVIEW_LOGIN: "meta-review@waba.cloud:246810" });
    const ch = await access.startEmailChallenge(t.ctx, { email: "someone@acme.test", purpose: "login" });
    expect(t.mailer.sent).toHaveLength(1);
    await expect(access.verifyEmailChallenge(t.ctx, { challengeId: ch.challengeId, code: "246810" })).rejects.toThrow(/not correct/);

    const r = await access.startEmailChallenge(t.ctx, { email: "meta-review@waba.cloud", purpose: "login" });
    for (let i = 0; i < 5; i++) await expect(access.verifyEmailChallenge(t.ctx, { challengeId: r.challengeId, code: "000000" })).rejects.toThrow();
    await expect(access.verifyEmailChallenge(t.ctx, { challengeId: r.challengeId, code: "246810" })).rejects.toThrow(/Too many/);
  });
});
