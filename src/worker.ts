/** Standalone webhook dispatcher for multi-node deploys (set RUN_WORKER_IN_PROCESS=false on web nodes). */
import { bootstrap } from "./bootstrap.js";
import { startDispatcher } from "./core/webhooks.js";
import { startBroadcaster } from "./core/broadcasts.js";
import { scanQuality } from "./core/quality.js";
import { reprocessStale } from "./core/ingest.js";
import { purgeRequestLog } from "./core/requestlog.js";

const { ctx, close } = await bootstrap();
const stop = startDispatcher(ctx);
const stopBroadcasts = startBroadcaster(ctx);
const qs = setInterval(() => void scanQuality(ctx).catch((e) => ctx.log.error({ err: e }, "quality scan failed")), 3600_000);
const t = setInterval(() => void reprocessStale(ctx).catch((e) => ctx.log.error({ err: e }, "reprocess failed")), 60_000);
const p = setInterval(() => void purgeRequestLog(ctx).catch((e) => ctx.log.error({ err: e }, "request log purge failed")), 3600_000);
ctx.log.info("webhook worker started");
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, async () => {
    clearInterval(t);
    clearInterval(p);
    clearInterval(qs);
    await stop();
    await stopBroadcasts();
    await close();
    process.exit(0);
  });
}
