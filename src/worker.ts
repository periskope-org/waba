/** Standalone webhook dispatcher for multi-node deploys (set RUN_WORKER_IN_PROCESS=false on web nodes). */
import { bootstrap } from "./bootstrap.js";
import { startDispatcher } from "./core/webhooks.js";
import { reprocessStale } from "./core/ingest.js";

const { ctx, close } = await bootstrap();
const stop = startDispatcher(ctx);
const t = setInterval(() => void reprocessStale(ctx).catch((e) => ctx.log.error({ err: e }, "reprocess failed")), 60_000);
ctx.log.info("webhook worker started");
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, async () => {
    clearInterval(t);
    await stop();
    await close();
    process.exit(0);
  });
}
