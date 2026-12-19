import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
import { makeCtx } from "./helpers.js";
import { buildApp, buildEventsApp } from "../src/http/app.js";
import { AutoSendMailer, GmailMailer } from "../src/lib/mailer.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let server: Server;
let base: string;
beforeAll(async () => {
  t = await makeCtx();
  await new Promise<void>((r) => (server = buildApp(t.ctx).listen(0, () => r())));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await t.close();
});

describe("site", () => {
  const html = (path: string) => fetch(base + path, { headers: { accept: "text/html,*/*" }, redirect: "manual" });

  it("serves markdown to agents", async () => {
    for (const req of [fetch(base + "/", { headers: { accept: "text/markdown" } }), fetch(base + "/index.md"), fetch(base + "/llms.txt"), fetch(base + "/?format=md")]) {
      const r = await req;
      expect(r.headers.get("content-type")).toMatch(/text\/markdown/);
      const md = await r.text();
      expect(md.startsWith("# waba.cloud")).toBe(true);
      expect(md).toContain("http://localhost:8080/mcp");
      expect(md).toContain("/setup.md");
      expect(md).toContain("http://localhost:8080/docs/api");
      expect(md).toContain("http://localhost:8080/login");
    }
    for (const p of ["/privacy", "/terms", "/docs", "/docs/api", "/setup"]) {
      const r = await fetch(base + p + ".md");
      expect(r.status, p).toBe(200);
      expect(r.headers.get("content-type"), p).toMatch(/text\/markdown/);
      const neg = await fetch(base + p, { headers: { accept: "text/markdown" } });
      expect(neg.status, p).toBe(200);
      expect(neg.headers.get("content-type"), p).toMatch(/text\/markdown/);
      expect(neg.headers.get("vary"), p).toMatch(/Accept/);
    }
    const setup = await (await fetch(base + "/setup.md")).text();
    expect(setup).toContain("onboarding_start");
    expect(setup).toContain("http://localhost:8080/mcp");
    const docs = await (await fetch(base + "/docs.md")).text();
    expect(docs).toContain("http://localhost:8080/setup");
    expect(docs).toContain("http://localhost:8080/cookbook");
    expect((await fetch(base + "/robots.txt")).status).toBe(200);
    expect((await fetch(base + "/globe.json")).status).toBe(404);
  });

  it("redirects people to the same page on the website, keeping the query", async () => {
    const table: [string, string][] = [
      ["/", "http://localhost:8080/"],
      ["/privacy", "http://localhost:8080/privacy"],
      ["/terms?x=1", "http://localhost:8080/terms?x=1"],
      ["/status", "http://localhost:8080/status"],
      ["/login?next=%2Fapp%2Flogs", "http://localhost:8080/login?next=%2Fapp%2Flogs"],
      ["/login/link/wsl_abc", "http://localhost:8080/login/link/wsl_abc"],
      ["/app", "http://localhost:8080/app"],
      ["/app/logs/webhooks?status=failed", "http://localhost:8080/app/logs/webhooks?status=failed"],
      ["/docs", "http://localhost:8080/docs"],
      ["/docs/api", "http://localhost:8080/docs/api"],
      ["/setup?ref=x", "http://localhost:8080/setup?ref=x"],
      ["/cookbook", "http://localhost:8080/cookbook"],
      ["/cookbook/campaigns", "http://localhost:8080/cookbook/campaigns"],
      ["/cookbook/number-health", "http://localhost:8080/cookbook/number-health"],
    ];
    for (const [from, to] of table) {
      const r = await html(from);
      expect(r.status, from).toBe(302);
      expect(r.headers.get("location"), from).toBe(to);
    }
    expect((await html("/login.md")).headers.get("location")).toBe("/setup.md");
  });

  it("follows SITE_URL for the website and docs links", async () => {
    const t2 = await makeCtx({ SITE_URL: "https://site.example.test" });
    let s!: Server;
    await new Promise<void>((r) => (s = buildApp(t2.ctx).listen(0, () => r())));
    const b = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
    expect((await fetch(b + "/docs/api", { headers: { accept: "text/html" }, redirect: "manual" })).headers.get("location")).toBe("https://site.example.test/docs/api");
    expect(await (await fetch(b + "/llms.txt")).text()).toContain("https://site.example.test/docs/api");
    await new Promise<void>((r) => s.close(() => r()));
    await t2.close();
  });

  it("serves the logo and icons", async () => {
    for (const p of ["/brand/mark.png", "/brand/logo-color-512.png", "/brand/logo-mono-black-512.png", "/apple-touch-icon.png", "/favicon.ico"]) {
      const r = await fetch(base + p);
      expect(r.status, p).toBe(200);
      expect(r.headers.get("content-type"), p).toMatch(/image\//);
    }
    expect((await fetch(base + "/brand/nope.png")).status).toBe(404);
    expect((await fetch(base + "/favicon.ico/")).status).toBe(200);
  });

  it("publishes the cookbooks as markdown", async () => {
    const index = await (await fetch(base + "/cookbook.md")).text();
    expect(index).toContain("waba://cookbook/campaigns");
    expect(index).toContain("http://localhost:8080/cookbook/campaigns");
    expect(await (await fetch(base + "/cookbook", { headers: { accept: "text/markdown" } })).text()).toBe(index);
    for (const name of ["campaigns", "templates", "formatting", "number-health", "replies", "re-engagement"]) {
      for (const r of [await fetch(base + `/cookbook/${name}.md`), await fetch(base + `/cookbook/${name}`, { headers: { accept: "text/markdown" } })]) {
        expect(r.status, name).toBe(200);
        expect(r.headers.get("content-type"), name).toMatch(/text\/markdown/);
        expect((await r.text()).startsWith("# "), name).toBe(true);
      }
    }
    expect(await (await fetch(base + "/llms.txt")).text()).toContain("/cookbook/number-health.md");
    expect(await (await fetch(base + "/llms.txt")).text()).toContain("invites your team");
    expect(await (await fetch(base + "/setup.md")).text()).toContain("`team_invite`");
  });

  it("the events app exposes only health and the Meta webhook", async () => {
    let s!: Server;
    await new Promise<void>((r) => (s = buildEventsApp(t.ctx).listen(0, () => r())));
    const b = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
    expect((await fetch(b + "/healthz")).status).toBe(200);
    expect((await fetch(b + "/mcp", { method: "POST" })).status).toBe(404);
    expect((await fetch(b + "/webhooks/meta", { method: "POST", body: "{}" })).status).toBe(401);
    await new Promise<void>((r) => s.close(() => r()));
  });
});

describe("AutoSendMailer", () => {
  it("posts from/to/replyTo as objects and plain text, stripping header injection", async () => {
    let req: { url: string; init?: RequestInit } | undefined;
    const fake = (async (url: string | URL, init?: RequestInit) => {
      req = { url: String(url), init };
      return Response.json({ success: true, data: { emailId: "e1" } });
    }) as typeof fetch;
    const m = new AutoSendMailer({ apiKey: "k", from: "waba.cloud <hello@mail.waba.cloud>", replyTo: "support@waba.cloud", fetch: fake });
    await m.send("a@b.com\r\nBcc: x@y.com", "Code: 1\r\nX: 2", "Your code is 1");
    expect(req!.url).toBe("https://api.autosend.com/v1/mails/send");
    expect((req!.init!.headers as Record<string, string>).authorization).toBe("Bearer k");
    const b = JSON.parse(String(req!.init!.body));
    expect(b.from).toEqual({ email: "hello@mail.waba.cloud", name: "waba.cloud" });
    expect(b.replyTo).toEqual({ email: "support@waba.cloud" });
    expect(b.to).toEqual({ email: "a@b.com Bcc: x@y.com" });
    expect(b.subject).toBe("Code: 1 X: 2");
    expect(b.text).toBe("Your code is 1");
  });
  it("throws when AutoSend rejects the send", async () => {
    const fake = (async () => Response.json({ success: false, error: "domain not verified" }, { status: 400 })) as unknown as typeof fetch;
    await expect(new AutoSendMailer({ apiKey: "k", from: "a@b.com", fetch: fake }).send("c@d.com", "s", "t")).rejects.toThrow(/AutoSend send failed: 400/);
  });
});

describe("GmailMailer", () => {
  it("uses the mailbox's own OAuth refresh token when given one, without delegation", async () => {
    const calls: { url: string; body: string }[] = [];
    const fake = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      if (String(url).includes("oauth2.googleapis.com")) return Response.json({ access_token: "mine", expires_in: 3600 });
      return Response.json({ id: "m1" });
    }) as typeof fetch;
    const m = new GmailMailer({ sender: "support@waba.cloud", from: "waba.cloud <support@waba.cloud>", oauth: { clientId: "cid", clientSecret: "cs", refreshToken: "rt" }, fetch: fake });
    await m.send("a@b.com", "Code", "123");
    await m.send("c@d.com", "Code", "456");
    expect(calls.some((c) => c.url.includes("metadata.google.internal") || c.url.includes(":signJwt"))).toBe(false);
    const tok = calls.filter((c) => c.url.includes("oauth2.googleapis.com"));
    expect(tok).toHaveLength(1); // cached
    expect(new URLSearchParams(tok[0]!.body).get("grant_type")).toBe("refresh_token");
    expect(new URLSearchParams(tok[0]!.body).get("refresh_token")).toBe("rt");
    expect(calls.filter((c) => c.url.endsWith("/messages/send"))).toHaveLength(2);
  });

  it("signs a delegation JWT with IAM, then sends a sanitized message", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fake = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, init });
      if (u.endsWith("/email")) return new Response("waba-runtime@p.iam.gserviceaccount.com");
      if (u.includes("metadata.google.internal") && u.endsWith("/token")) return Response.json({ access_token: "own" });
      if (u.includes(":signJwt")) return Response.json({ signedJwt: "jwt" });
      if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "delegated", expires_in: 3600 });
      return Response.json({ id: "m1" });
    }) as typeof fetch;
    const m = new GmailMailer({ sender: "support@waba.cloud", from: "waba.cloud <support@waba.cloud>", replyTo: "support@waba.cloud", fetch: fake });
    await m.send("a@b.com\r\nBcc: evil@x.com", "Code: 123\r\nX-Injected: 1", "Your code is 123");
    await m.send("c@d.com", "again", "hi");

    const sign = calls.find((c) => c.url.includes(":signJwt"))!;
    const claims = JSON.parse(JSON.parse(String(sign.init!.body)).payload);
    expect(claims).toMatchObject({ iss: "waba-runtime@p.iam.gserviceaccount.com", sub: "support@waba.cloud", scope: "https://www.googleapis.com/auth/gmail.send" });
    expect(calls.filter((c) => c.url.includes(":signJwt"))).toHaveLength(1); // token cached

    const send = calls.find((c) => c.url.includes("/messages/send"))!;
    expect((send.init!.headers as Record<string, string>).authorization).toBe("Bearer delegated");
    const mime = Buffer.from(JSON.parse(String(send.init!.body)).raw, "base64url").toString();
    const headers = mime.split("\r\n\r\n")[0]!.split("\r\n");
    expect(headers).toContain("To: a@b.com Bcc: evil@x.com"); // folded onto one line, not a new header
    expect(headers.some((h) => h.startsWith("Bcc:"))).toBe(false);
    expect(headers.some((h) => h.startsWith("X-Injected"))).toBe(false);
    expect(headers).toContain("Reply-To: support@waba.cloud");
  });
});
