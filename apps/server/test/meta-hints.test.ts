import { describe, expect, it } from "vitest";
import { MetaApiError } from "../src/meta/graph.js";

describe("MetaApiError hints", () => {
  it("explains a number shared by several accounts instead of asking to reconnect", () => {
    const e = new MetaApiError(400, { code: 10, message: "(#10) Viewer cannot access the provided Paid Message Account 1057448927191045" });
    expect(e.hint).toMatch(/more than one WhatsApp Business Account/);
    expect(e.hint).toMatch(/Reconnecting won't fix it/);
  });

  it("keeps the permission hint for other #10 errors", () => {
    const e = new MetaApiError(400, { code: 10, message: "(#10) Application does not have permission for this action" });
    expect(e.hint).toMatch(/reconnect/);
  });
});
