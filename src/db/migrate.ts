import { loadConfig } from "../config.js";
import { openDb } from "./client.js";

const cfg = loadConfig();
const h = openDb({ databaseUrl: cfg.DATABASE_URL, pgliteDir: cfg.PGLITE_DIR });
await h.migrate();
await h.close();
console.log("migrations applied");
