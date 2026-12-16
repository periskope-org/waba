import { expect, it } from "vitest";
import { onboardPage } from "../src/http/pages.js";
it("says why signup ended, and keeps the error Meta gave", () => {
  const html = onboardPage({ service: "s", token: "t", mode: "cloud_api", appId: "1", configId: "2", graphVersion: "v1", accountName: "a" });
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).find((x) => x.includes("fbAsyncInit"))!;
  const el: any = {};
  const st: any = {};
  const posts: any[] = [];
  let cb: any, onmsg: any;
  const w: any = { addEventListener: (_: string, f: any) => (onmsg = f) };
  new Function("window", "document", "FB", "fetch", "location", js)(
    w,
    { getElementById: (i: string) => (i === "go" ? el : st) },
    { login: (f: any) => (cb = f) },
    async (_u: string, o: any) => (posts.push(JSON.parse(o.body)), { ok: true }),
    { pathname: "/x" },
  );
  el.onclick();
  cb({});
  expect(st.textContent).toContain("allow pop-ups");
  expect(posts[0].current_step).toBe("window_closed after 0s");
  el.onclick();
  onmsg({ origin: "https://www.facebook.com", data: { type: "WA_EMBEDDED_SIGNUP", event: "CANCEL", data: { error_message: "nope" } } });
  cb({});
  expect(st.textContent).toBe("Meta stopped the signup: nope");
  expect(posts).toHaveLength(2);
});
