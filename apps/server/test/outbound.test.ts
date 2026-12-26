import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertPublicUrl, fetchPublic, isPublicAddress, publicLookup } from "../src/core/outbound.js";
import { uploadMediaFromUrl } from "../src/core/messages.js";
import { buildApp } from "../src/http/app.js";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
beforeEach(async () => void (t = await makeCtx()));
afterEach(() => t.close());
const prod = () => ({ ...t.ctx, cfg: { ...t.ctx.cfg, NODE_ENV: "production" as const } });

describe("customer URLs only reach the public internet", () => {
  it.each(["127.0.0.1", "10.1.2.3", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::", "::1", "::ffff:7f00:1", "::ffff:127.0.0.1", "0:0:0:0:0:ffff:a9fe:a9fe", "::ffff:0:a9fe:a9fe", "::7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:0:1::1", "fd20:ce::254", "fe80::1", "nonsense"])(
    "refuses %s",
    (ip) => expect(isPublicAddress(ip)).toBe(false),
  );
  it.each(["1.1.1.1", "35.227.206.185", "172.15.0.1", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e"])("allows %s", (ip) => expect(isPublicAddress(ip)).toBe(true));

  it.each(["https://[::ffff:7f00:1]:8080/", "https://[::ffff:169.254.169.254]/", "https://2130706433/", "https://localhost/hook"])("refuses the URL %s", (url) =>
    expect(assertPublicUrl(prod(), url, "Webhook URLs")).rejects.toMatchObject({ code: "invalid_url" }),
  );

  it("checks the address again when connecting, so DNS can't change in between", async () => {
    let hits = 0;
    const server = createServer((_req, res) => void (hits++, res.end("secret")));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const url = `http://localhost:${(server.address() as AddressInfo).port}/`;
      const ctx = { ...prod(), fetch: globalThis.fetch };
      await expect(fetchPublic(ctx, url, { redirect: "manual" })).rejects.toMatchObject({ code: "invalid_url" });
      expect(hits).toBe(0);
      expect((await fetch(url)).status).toBe(200); // the server was reachable: only the guard stopped it
    } finally {
      server.close();
    }
  });

  it("answers DNS in the shape the socket asked for", async () => {
    const call = (all: boolean) => new Promise<unknown[]>((r) => publicLookup("localhost", { all }, (...a: unknown[]) => r(a)));
    for (const all of [true, false]) expect((await call(all))[0]).toMatchObject({ code: "invalid_url" });
  });

  it("media_upload refuses internal URLs and redirects to them, and follows public ones", async () => {
    const actor = await makeWorkspace(t.ctx);
    await seedNumber(t.ctx, actor.workspaceId);
    const upload = (url: string) => uploadMediaFromUrl(prod(), actor, { url });
    await expect(upload("http://169.254.169.254/latest/")).rejects.toMatchObject({ code: "invalid_url" });
    expect(t.outbound).toHaveLength(0);

    t.setReceiver(() => new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8080/admin" } }));
    await expect(upload("https://1.1.1.1/a.png")).rejects.toMatchObject({ code: "invalid_url" });
    expect(t.outbound.map((o) => o.url)).toEqual(["https://1.1.1.1/a.png"]);

    t.setReceiver(() => new Response(null, { status: 302, headers: { location: "/again" } }));
    await expect(upload("https://1.1.1.1/loop")).rejects.toMatchObject({ code: "fetch_failed" });

    t.setReceiver((u) => (u.endsWith("/b.png") ? new Response("img", { headers: { "content-type": "image/png" } }) : new Response(null, { status: 302, headers: { location: "/b.png" } })));
    t.outbound.length = 0;
    await upload("https://1.1.1.1/a.png").catch(() => {}); // Meta's side is faked elsewhere; the download is what matters
    expect(t.outbound.map((o) => o.url)).toEqual(["https://1.1.1.1/a.png", "https://1.1.1.1/b.png"]);
  });
});

it("a malformed JSON body is a 400, and isn't logged", async () => {
  const logged: unknown[] = [];
  const log = Object.assign(Object.create(t.ctx.log), { error: (...a: unknown[]) => void logged.push(a) });
  const server = buildApp({ ...t.ctx, log }).listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/onboard/x/complete`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"code":"se\ncret"}' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "invalid_json" } });
    expect(logged).toEqual([]);
  } finally {
    server.close();
  }
});
