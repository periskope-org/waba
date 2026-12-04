import { bootstrap } from "./bootstrap.js";
import { buildApp, buildEventsApp } from "./http/app.js";
import { startDispatcher } from "./core/webhooks.js";
import { startBroadcaster } from "./core/broadcasts.js";
import { scanQuality } from "./core/quality.js";
import { reprocessStale } from "./core/ingest.js";
import { startRetention } from "./core/retention.js";
import { startStatusProbe } from "./core/status.js";

const { ctx, close } = await bootstrap();
const role = ctx.cfg.ROLE;
const app = role === "events" ? buildEventsApp(ctx) : buildApp(ctx);
const server = app.listen(ctx.cfg.PORT, () => ctx.log.info({ role }, `listening on :${ctx.cfg.PORT} (${ctx.cfg.PUBLIC_URL})`));

// Delivery to customer endpoints and the retry of unprocessed Meta webhooks run on the events role
// (or in-process in dev). The api role never runs them.
const stops: Array<() => Promise<void>> = [];
if (role === "events" || (role === "all" && ctx.cfg.RUN_WORKER_IN_PROCESS)) {
  stops.push(startDispatcher(ctx));
  stops.push(startBroadcaster(ctx));
  const q = setInterval(() => void scanQuality(ctx).catch((e) => ctx.log.error({ err: e }, "quality scan failed")), 3600_000);
  stops.push(async () => clearInterval(q));
  const t = setInterval(() => void reprocessStale(ctx).catch((e) => ctx.log.error({ err: e }, "reprocess failed")), 60_000);
  stops.push(async () => clearInterval(t));
  // Partitions ahead, old months dropped, message content past retention removed (core/retention.ts).
  stops.push(startRetention(ctx));
  // Probes the public endpoints every minute for waba.cloud/status (core/status.ts).
  stops.push(startStatusProbe(ctx));
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, async () => {
    ctx.log.info(`${sig}: shutting down`);
    server.close();
    for (const s of stops) await s();
    await close();
    process.exit(0);
  });
}
