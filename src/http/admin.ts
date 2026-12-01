/**
 * Operator API: kill switches, limits and invites. Off unless ADMIN_TOKEN is set.
 * Every call needs `Authorization: Bearer <ADMIN_TOKEN>` and is written to the audit log.
 */
import express, { type Request, type Response, type NextFunction } from "express";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import { safeEqual } from "../lib/crypto.js";
import { audit } from "../core/accounts.js";
import * as safety from "../core/safety.js";

const { accounts, phoneNumbers, wabas, auditLog } = schema;

const Scope = z.enum(safety.SCOPES);
const Restrict = z.object({ scope: Scope, reason: z.string().min(3).max(500), hours: z.number().positive().max(24 * 365).nullable().default(null) });
const Suspend = z.object({ reason: z.string().min(3).max(500) });
const Policy = z
  .object({
    messages_per_minute: z.number().int().positive().nullable(),
    new_conversations_per_day: z.number().int().positive().nullable(),
    templates_per_day: z.number().int().positive().nullable(),
    trusted: z.boolean().nullable(),
    require_opt_in_for_marketing: z.boolean().nullable(),
  })
  .partial()
  .strict();
const Flags = z.object(Object.fromEntries(safety.FLAG_KEYS.map((k) => [k, z.boolean().optional()]))).strict();
const Invites = z.object({ count: z.number().int().min(1).max(100).default(1), note: z.string().max(200).optional(), days: z.number().int().positive().max(365).optional() });

export function adminRouter(ctx: Ctx) {
  const r = express.Router();
  const token = ctx.cfg.ADMIN_TOKEN!;
  r.use(express.json({ limit: "64kb" }));
  r.use((req: Request, res: Response, next: NextFunction) => {
    const got = (req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!got || !safeEqual(got, token)) {
      res.status(401).json({ error: { code: "unauthorized", message: "Admin token required" } });
      return;
    }
    next();
  });
  const by = "operator";
  const h = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof z.ZodError) res.status(400).json({ error: { code: "invalid_request", message: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") } });
      else if (e instanceof AppError) res.status(e.status).json({ error: e.toJSON() });
      else {
        ctx.log.error({ err: e }, "admin request failed");
        res.status(500).json({ error: { code: "internal_error", message: "Unexpected error" } });
      }
    }
  };
  const id = (req: Request) => String(req.params.id);

  r.get("/health", h(() => safety.portfolio(ctx)));

  r.get("/flags", h(() => safety.getFlags(ctx, true)));
  r.post("/flags", h(async (req) => safety.setFlags(ctx, Flags.parse(req.body) as Partial<safety.Flags>, by)));

  r.get(
    "/accounts",
    h(async (req) => {
      const q = String(req.query.q ?? "").trim();
      const rows = await ctx.db
        .select({ id: accounts.id, email: accounts.email, name: accounts.name, status: accounts.status, created_at: accounts.createdAt })
        .from(accounts)
        .where(q ? or(ilike(accounts.email, `%${q}%`), ilike(accounts.name, `%${q}%`), eq(accounts.id, q)) : sql`true`)
        .orderBy(desc(accounts.createdAt))
        .limit(100);
      return { accounts: rows };
    }),
  );

  r.get(
    "/accounts/:id",
    h(async (req) => {
      const a = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, id(req)) });
      if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
      const ws = await ctx.db.select({ waba_id: wabas.wabaId, name: wabas.name, status: wabas.status }).from(wabas).where(eq(wabas.accountId, a.id));
      const phones = await ctx.db
        .select({
          phone_number_id: phoneNumbers.phoneNumberId,
          display: phoneNumbers.displayPhoneNumber,
          mode: phoneNumbers.mode,
          quality: phoneNumbers.qualityRating,
          messaging_limit: phoneNumbers.messagingLimit,
          paused: phoneNumbers.sendingPausedReason,
        })
        .from(phoneNumbers)
        .where(eq(phoneNumbers.accountId, a.id));
      const log = await ctx.db
        .select({ at: auditLog.createdAt, actor: auditLog.actor, action: auditLog.action, target: auditLog.target, detail: auditLog.detail })
        .from(auditLog)
        .where(eq(auditLog.accountId, a.id))
        .orderBy(desc(auditLog.createdAt))
        .limit(50);
      return {
        account: { id: a.id, email: a.email, name: a.name, status: a.status, suspended_reason: a.suspendedReason, policy: a.policy, created_at: a.createdAt },
        wabas: ws,
        phone_numbers: phones,
        ...(await safety.safetySummary(ctx, a.id)),
        recent_audit: log,
      };
    }),
  );

  r.post(
    "/accounts/:id/suspend",
    h(async (req) => {
      const b = Suspend.parse(req.body);
      await safety.suspendAccount(ctx, id(req), b.reason, by);
      return { ok: true, status: "suspended" };
    }),
  );
  r.post(
    "/accounts/:id/unsuspend",
    h(async (req) => {
      await safety.unsuspendAccount(ctx, id(req), by);
      return { ok: true, status: "active" };
    }),
  );
  r.post(
    "/accounts/:id/restrict",
    h(async (req) => {
      const b = Restrict.parse(req.body);
      await safety.restrict(ctx, id(req), b.scope, b.reason, { hours: b.hours, by });
      return safety.safetySummary(ctx, id(req));
    }),
  );
  r.post(
    "/accounts/:id/clear",
    h(async (req) => {
      const b = z.object({ scope: Scope }).parse(req.body);
      await safety.clearRestriction(ctx, id(req), b.scope, by);
      return safety.safetySummary(ctx, id(req));
    }),
  );
  r.patch(
    "/accounts/:id/policy",
    h(async (req) => {
      const patch = Policy.parse(req.body);
      const a = await ctx.db.query.accounts.findFirst({ where: eq(accounts.id, id(req)) });
      if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
      const policy: Record<string, unknown> = { ...a.policy };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete policy[k];
        else policy[k] = v;
      }
      await ctx.db.update(accounts).set({ policy }).where(eq(accounts.id, a.id));
      await audit(ctx, a.id, by, "account.policy_updated", a.id, patch);
      return { policy, ...(await safety.safetySummary(ctx, a.id)) };
    }),
  );

  r.post(
    "/invites",
    h(async (req) => {
      const b = Invites.parse(req.body ?? {});
      return { codes: await safety.createInvites(ctx, b.count, { note: b.note, days: b.days }) };
    }),
  );

  return r;
}
