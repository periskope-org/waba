import { bootstrap } from "./bootstrap.js";
import { buildApp } from "./http/app.js";
import { startDispatcher } from "./core/webhooks.js";
import { reprocessStale } from "./core/ingest.js";

const { ctx, close } = await bootstrap();
const app = buildApp(ctx);
const server = app.listen(ctx.cfg.PORT, () => ctx.log.info(`listening on ${ctx.cfg.PUBLIC_URL} (MCP at /mcp)`));

const stops: Array<() => Promise<void>> = [];
if (ctx.cfg.RUN_WORKER_IN_PROCESS) {
  stops.push(startDispatcher(ctx));
  const t = setInterval(() => void reprocessStale(ctx).catch((e) => ctx.log.error({ err: e }, "reprocess failed")), 60_000);
  stops.push(async () => clearInterval(t));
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
