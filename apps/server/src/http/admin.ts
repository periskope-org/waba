/**
 * Operator API: kill switches, limits and invites. Off unless ADMIN_TOKEN is set.
 * Every call needs `Authorization: Bearer <ADMIN_TOKEN>` and is written to the audit log.
 */
import express, { type Request, type Response, type NextFunction } from "express";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import { safeEqual } from "../lib/crypto.js";
import { audit } from "../core/access.js";
import * as safety from "../core/safety.js";
import * as status from "../core/status.js";
import { STATUS_COMPONENTS, INCIDENT_IMPACT, INCIDENT_STATUS } from "../db/schema.js";

const { workspaces, workspaceMembers, users, phoneNumbers, whatsappAccounts, auditLog } = schema;

const Scope = z.enum(safety.SCOPES);
const Restrict = z.object({ scope: Scope, reason: z.string().min(3).max(500), hours: z.number().positive().max(24 * 365).nullable().default(null) });
const Suspend = z.object({ reason: z.string().min(3).max(500) });
const Policy = z
  .object({
    messages_per_minute: z.number().int().positive().nullable(),
    new_conversations_per_day: z.number().int().positive().nullable(),
    templates_per_day: z.number().int().positive().nullable(),
    /** WhatsApp numbers the workspace may connect (Enterprise). */
    numbers: z.number().int().positive().nullable(),
    trusted: z.boolean().nullable(),
    require_opt_in_for_marketing: z.boolean().nullable(),
  })
  .partial()
  .strict();
const Flags = z.object(Object.fromEntries(safety.FLAG_KEYS.map((k) => [k, z.boolean().optional()]))).strict();
const IncidentNew = z.object({
  title: z.string().min(3).max(200),
  impact: z.enum(INCIDENT_IMPACT),
  components: z.array(z.enum(STATUS_COMPONENTS)).min(1),
  status: z.enum(INCIDENT_STATUS).optional(),
  body: z.string().min(3).max(4000),
  started_at: z.string().datetime().optional(),
});
const IncidentUpdate = z.object({ status: z.enum(INCIDENT_STATUS), body: z.string().min(3).max(4000), title: z.string().min(3).max(200).optional(), components: z.array(z.enum(STATUS_COMPONENTS)).min(1).optional() });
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

  // Incidents on waba.cloud/status. Updates are public as written.
  r.get("/incidents", h(() => status.listIncidents(ctx)));
  r.post(
    "/incidents",
    h(async (req) => {
      const b = IncidentNew.parse(req.body);
      return status.createIncident(ctx, { ...b, startedAt: b.started_at ? new Date(b.started_at) : undefined, by });
    }),
  );
  r.post("/incidents/:id/updates", h(async (req) => status.updateIncident(ctx, id(req), IncidentUpdate.parse(req.body))));

  r.get("/flags", h(() => safety.getFlags(ctx, true)));
  r.post("/flags", h(async (req) => safety.setFlags(ctx, Flags.parse(req.body) as Partial<safety.Flags>, by)));

  r.get(
    "/accounts",
    h(async (req) => {
      const q = String(req.query.q ?? "").trim();
      const rows = await ctx.db
        .select({ id: workspaces.id, owner_email: users.email, name: workspaces.name, status: workspaces.status, created_at: workspaces.createdAt })
        .from(workspaces)
        .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.role, "owner")))
        .leftJoin(users, eq(users.id, workspaceMembers.userId))
        .where(q ? or(ilike(users.email, `%${q}%`), ilike(workspaces.name, `%${q}%`), eq(workspaces.id, q)) : sql`true`)
        .orderBy(desc(workspaces.createdAt))
        .limit(100);
      return { workspaces: rows };
    }),
  );

  r.get(
    "/accounts/:id",
    h(async (req) => {
      const a = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, id(req)) });
      if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
      const ws = await ctx.db.select({ waba_id: whatsappAccounts.metaWabaId, name: whatsappAccounts.name, status: whatsappAccounts.status }).from(whatsappAccounts).where(eq(whatsappAccounts.workspaceId, a.id));
      const phones = await ctx.db
        .select({
          phone_number_id: phoneNumbers.metaPhoneNumberId,
          display: phoneNumbers.displayPhoneNumber,
          mode: phoneNumbers.mode,
          quality: phoneNumbers.metaQualityRating,
          messaging_limit: phoneNumbers.metaMessagingLimit,
          paused: phoneNumbers.marketingPausedReason,
        })
        .from(phoneNumbers)
        .where(eq(phoneNumbers.workspaceId, a.id));
      const log = await ctx.db
        .select({ at: auditLog.createdAt, actor: auditLog.actor, action: auditLog.action, target: auditLog.target, detail: auditLog.detail })
        .from(auditLog)
        .where(eq(auditLog.workspaceId, a.id))
        .orderBy(desc(auditLog.createdAt))
        .limit(50);
      return {
        workspace: { id: a.id, owner_email: await safety.ownerEmail(ctx, a.id), name: a.name, status: a.status, suspended_reason: a.suspendedReason, policy: a.policy, created_at: a.createdAt },
        whatsapp_accounts: ws,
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
      const a = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, id(req)) });
      if (!a) throw new AppError("not_found", "Account not found", undefined, 404);
      const policy: Record<string, unknown> = { ...a.policy };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete policy[k];
        else policy[k] = v;
      }
      await ctx.db.update(workspaces).set({ policy }).where(eq(workspaces.id, a.id));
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
