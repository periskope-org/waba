import { and, eq } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { checkTemplateCreate } from "./safety.js";
import { AppError } from "../lib/errors.js";
import { wabaFor } from "./waba.js";
import { audit, actorLabel } from "./access.js";

const { templates } = schema;

export type Category = "MARKETING" | "UTILITY" | "AUTHENTICATION";

/** Agent-friendly template definition; we build Meta's `components` from it. */
export interface TemplateSpec {
  name: string;
  language: string;
  category: Category;
  parameter_format?: "named" | "positional";
  header?: { format: "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION"; text?: string; example?: string; media_handle?: string };
  body: { text: string; examples?: string[] | Record<string, string> };
  footer?: { text: string };
  buttons?: Array<
    | { type: "QUICK_REPLY"; text: string }
    | { type: "URL"; text: string; url: string; example?: string }
    | { type: "PHONE_NUMBER"; text: string; phone_number: string }
    | { type: "COPY_CODE"; example: string }
    | { type: "OTP"; otp_type: "COPY_CODE" | "ONE_TAP" | "ZERO_TAP"; text?: string }
  >;
  /** Escape hatch: raw Meta components. If given, header/body/footer/buttons are ignored. */
  components?: unknown[];
  /** Let Meta move the template to a different category instead of rejecting it. */
  allow_category_change?: boolean;
}

export interface LintIssue {
  level: "error" | "warning";
  field: string;
  message: string;
}

const POSITIONAL = /\{\{\s*(\d+)\s*\}\}/g;
const NAMED = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;
const ANY_VAR = /\{\{\s*([^}]*?)\s*\}\}/g;

function vars(text: string) {
  return [...text.matchAll(ANY_VAR)].map((m) => m[1]!);
}

/**
 * Pre-flight checks that mirror Meta's most common rejection reasons, so the agent can fix them
 * before spending a review cycle (and the 100/hour creation budget).
 */
export function lintTemplate(spec: TemplateSpec): LintIssue[] {
  const issues: LintIssue[] = [];
  const err = (field: string, message: string) => issues.push({ level: "error", field, message });
  const warn = (field: string, message: string) => issues.push({ level: "warning", field, message });

  if (!/^[a-z0-9_]{1,512}$/.test(spec.name)) err("name", "Use only lowercase letters, digits and underscores (max 512).");
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(spec.language)) err("language", "Use a Meta locale code such as en_US, en, pt_BR, es_MX.");
  if (spec.components) return issues;

  const body = spec.body?.text ?? "";
  if (!body.trim()) err("body.text", "Body text is required.");
  if (body.length > 1024) err("body.text", `Body is ${body.length} chars; max is 1024.`);
  const bodyVars = vars(body);
  const fmt = spec.parameter_format ?? (bodyVars.some((v) => !/^\d+$/.test(v)) ? "named" : "positional");
  if (fmt === "positional") {
    const nums = bodyVars.map(Number);
    if (nums.some((n) => !Number.isInteger(n))) err("body.text", "Mixing named and numbered variables is not allowed.");
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    if (sorted.some((n, i) => n !== i + 1)) err("body.text", "Numbered variables must be sequential starting at {{1}}.");
  } else if (bodyVars.some((v) => !/^[a-z][a-z0-9_]*$/.test(v))) {
    err("body.text", "Named variables must be lowercase snake_case, like {{first_name}}.");
  }
  if (bodyVars.length) {
    const t = body.trim();
    if (/^\{\{[^}]+\}\}/.test(t) || /\{\{[^}]+\}\}[.!?]?$/.test(t)) err("body.text", "Meta rejects bodies that start or end with a variable. Add fixed text around it.");
    if (/\}\}\s*\{\{/.test(body)) err("body.text", "Two variables next to each other are rejected. Put words between them.");
    const words = t.replace(ANY_VAR, "").split(/\s+/).filter(Boolean).length;
    if (words < bodyVars.length * 2) warn("body.text", "Too many variables for the amount of fixed text; Meta often rejects this.");
    const ex = spec.body.examples;
    const exCount = Array.isArray(ex) ? ex.length : ex ? Object.keys(ex).length : 0;
    if (exCount < new Set(bodyVars).size) err("body.examples", `Provide an example value for each of the ${new Set(bodyVars).size} variables.`);
  }
  if (spec.header) {
    if (spec.header.format === "TEXT") {
      const ht = spec.header.text ?? "";
      if (!ht) err("header.text", "Text headers need text.");
      if (ht.length > 60) err("header.text", "Header text max is 60 chars.");
      if (vars(ht).length > 1) err("header.text", "Header text can have at most one variable.");
      if (vars(ht).length === 1 && !spec.header.example) err("header.example", "Provide an example for the header variable.");
    } else if (spec.header.format !== "LOCATION" && !spec.header.media_handle) {
      err("header.media_handle", "Media headers need an example media handle (upload a sample with media_upload_template_sample).");
    }
  }
  if (spec.footer) {
    if (spec.footer.text.length > 60) err("footer.text", "Footer max is 60 chars.");
    if (vars(spec.footer.text).length) err("footer.text", "Footers cannot contain variables.");
  }
  const buttons = spec.buttons ?? [];
  if (buttons.length > 10) err("buttons", "At most 10 buttons.");
  if (buttons.filter((b) => b.type === "URL").length > 2) err("buttons", "At most 2 URL buttons.");
  if (buttons.filter((b) => b.type === "PHONE_NUMBER").length > 1) err("buttons", "At most 1 phone number button.");
  buttons.forEach((b, i) => {
    if ("text" in b && b.text && b.text.length > 25) err(`buttons[${i}].text`, "Button text max is 25 chars.");
    if (b.type === "URL" && vars(b.url).length && !b.example) err(`buttons[${i}].example`, "URL buttons with a variable need an example URL.");
  });
  if (spec.category === "AUTHENTICATION" && !buttons.some((b) => b.type === "OTP")) {
    err("buttons", "Authentication templates need an OTP button (COPY_CODE, ONE_TAP or ZERO_TAP).");
  }
  if (spec.category === "UTILITY" && /\b(sale|discount|% off|offer|promo|deal|coupon|buy now)\b/i.test(body)) {
    warn("category", "This reads like marketing. Meta will likely recategorise it as MARKETING (charged at marketing rates).");
  }
  return issues;
}

export function buildComponents(spec: TemplateSpec): unknown[] {
  if (spec.components) return spec.components;
  const out: Record<string, unknown>[] = [];
  const named = (spec.parameter_format ?? (vars(spec.body.text).some((v) => !/^\d+$/.test(v)) ? "named" : "positional")) === "named";
  if (spec.header) {
    const h: Record<string, unknown> = { type: "HEADER", format: spec.header.format };
    if (spec.header.format === "TEXT") {
      h.text = spec.header.text;
      const hv = vars(spec.header.text ?? "");
      if (hv.length && spec.header.example) {
        h.example = named ? { header_text_named_params: [{ param_name: hv[0], example: spec.header.example }] } : { header_text: [spec.header.example] };
      }
    } else if (spec.header.media_handle) {
      h.example = { header_handle: [spec.header.media_handle] };
    }
    out.push(h);
  }
  const body: Record<string, unknown> = { type: "BODY", text: spec.body.text };
  const ex = spec.body.examples;
  if (ex) {
    if (named) {
      const map = Array.isArray(ex) ? Object.fromEntries([...new Set(vars(spec.body.text))].map((v, i) => [v, ex[i] ?? ""])) : ex;
      body.example = { body_text_named_params: Object.entries(map).map(([param_name, example]) => ({ param_name, example })) };
    } else {
      body.example = { body_text: [Array.isArray(ex) ? ex : Object.values(ex)] };
    }
  }
  out.push(body);
  if (spec.footer) out.push({ type: "FOOTER", text: spec.footer.text });
  if (spec.buttons?.length) {
    out.push({
      type: "BUTTONS",
      buttons: spec.buttons.map((b) => {
        if (b.type === "URL") return { type: "URL", text: b.text, url: b.url, ...(b.example ? { example: [b.example] } : {}) };
        if (b.type === "COPY_CODE") return { type: "COPY_CODE", example: b.example };
        return b;
      }),
    });
  }
  return out;
}

const publicTemplate = (t: Record<string, any>) => ({
  id: t.id,
  name: t.name,
  language: t.language,
  category: t.category,
  status: t.status,
  quality_score: t.quality_score?.score ?? t.quality_score ?? null,
  rejected_reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
  parameter_format: t.parameter_format,
  components: t.components,
});

async function cache(ctx: Ctx, workspaceId: string, whatsappAccountId: string, t: Record<string, any>) {
  const values = {
    name: t.name,
    language: t.language,
    category: t.category,
    metaStatus: t.status,
    rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
    metaQualityScore: t.quality_score?.score ?? null,
    components: t.components ?? [],
    updatedAt: ctx.now(),
  };
  await ctx.db
    .insert(templates)
    .values({ id: newId("tpl"), workspaceId, whatsappAccountId, metaTemplateId: t.id, ...values })
    .onConflictDoUpdate({ target: [templates.whatsappAccountId, templates.metaTemplateId], set: values });
}

export async function listTemplates(ctx: Ctx, workspaceId: string, wabaId: string, q: { status?: string; name?: string; limit?: number; after?: string }) {
  const { waba, token } = await wabaFor(ctx, workspaceId, wabaId);
  const res = await ctx.graph.listTemplates(wabaId, token, { status: q.status, name: q.name, limit: q.limit ?? 50, after: q.after });
  for (const t of res.data) await cache(ctx, workspaceId, waba.id, t);
  return { templates: res.data.map(publicTemplate), next_cursor: res.paging?.next ? res.paging?.cursors?.after ?? null : null };
}

export async function getTemplate(ctx: Ctx, workspaceId: string, wabaId: string, templateId: string) {
  const { waba, token } = await wabaFor(ctx, workspaceId, wabaId);
  const t = await ctx.graph.getTemplate(templateId, token);
  await cache(ctx, workspaceId, waba.id, { ...t, id: templateId });
  return publicTemplate({ ...t, id: templateId });
}

/** Lint + build the exact payload without touching Meta. */
export function validateTemplate(spec: TemplateSpec) {
  const issues = lintTemplate(spec);
  return {
    valid: !issues.some((i) => i.level === "error"),
    issues,
    payload: { name: spec.name, language: spec.language, category: spec.category, components: buildComponents(spec) },
  };
}

export async function createTemplate(ctx: Ctx, actor: Actor, wabaId: string, spec: TemplateSpec, opts: { dryRun?: boolean } = {}) {
  const issues = lintTemplate(spec);
  const errors = issues.filter((i) => i.level === "error");
  const components = buildComponents(spec);
  if (opts.dryRun || errors.length) {
    if (errors.length && !opts.dryRun) {
      throw new AppError("template_invalid", `Template has ${errors.length} problem(s) Meta would reject.`, "Fix the listed issues and call template_create again.", 400, { issues });
    }
    return { dry_run: true, issues, payload: { name: spec.name, language: spec.language, category: spec.category, components } };
  }
  await checkTemplateCreate(ctx, actor.workspaceId);
  const { waba, token } = await wabaFor(ctx, actor.workspaceId, wabaId);
  const body: Record<string, unknown> = { name: spec.name, language: spec.language, category: spec.category, components };
  if (spec.parameter_format) body.parameter_format = spec.parameter_format.toUpperCase();
  else if (vars(spec.body?.text ?? "").some((v) => !/^\d+$/.test(v))) body.parameter_format = "NAMED";
  if (spec.allow_category_change) body.allow_category_change = true;
  const res = await ctx.graph.createTemplate(wabaId, token, body);
  await cache(ctx, actor.workspaceId, waba.id, { id: res.id, name: spec.name, language: spec.language, category: res.category, status: res.status, components });
  await audit(ctx, actor.workspaceId, actorLabel(actor), "template.created", res.id, { name: spec.name });
  return {
    id: res.id,
    status: res.status,
    category: res.category,
    warnings: issues.filter((i) => i.level === "warning"),
    next:
      res.status === "APPROVED"
        ? "Approved instantly. You can send it now with message_send type=template."
        : "Review usually takes minutes, up to 24h. Watch for template.status_updated or call template_get.",
  };
}

export async function editTemplate(ctx: Ctx, actor: Actor, wabaId: string, templateId: string, patch: { category?: Category; spec?: Omit<TemplateSpec, "name" | "language" | "category"> }) {
  const { token } = await wabaFor(ctx, actor.workspaceId, wabaId);
  const current = await ctx.graph.getTemplate(templateId, token);
  if (!["APPROVED", "REJECTED", "PAUSED"].includes(current.status)) {
    throw new AppError("not_editable", `Templates in status ${current.status} cannot be edited.`, "Only APPROVED, REJECTED or PAUSED templates can be edited.");
  }
  if (patch.category && current.status === "APPROVED" && patch.category !== current.category) {
    throw new AppError("category_locked", "An approved template's category cannot change.", "Create a new template instead.");
  }
  const body: Record<string, unknown> = {};
  if (patch.category) body.category = patch.category;
  if (patch.spec) {
    const full = { ...patch.spec, name: current.name, language: current.language, category: patch.category ?? current.category } as TemplateSpec;
    const errors = lintTemplate(full).filter((i) => i.level === "error");
    if (errors.length) throw new AppError("template_invalid", "Edited template has problems.", "Fix the issues and retry.", 400, { issues: errors });
    body.components = buildComponents(full);
  }
  await ctx.graph.editTemplate(templateId, token, body);
  await audit(ctx, actor.workspaceId, actorLabel(actor), "template.edited", templateId);
  return {
    id: templateId,
    submitted: true,
    note: current.status === "APPROVED" ? "Approved templates can be edited once per 24h and 10 times per 30 days. It goes back to review." : "Resubmitted for review.",
  };
}

export async function deleteTemplate(ctx: Ctx, actor: Actor, wabaId: string, input: { name: string; templateId?: string }) {
  const { token } = await wabaFor(ctx, actor.workspaceId, wabaId);
  await ctx.graph.deleteTemplate(wabaId, token, input.name, input.templateId);
  if (input.templateId) await ctx.db.delete(templates).where(eq(templates.metaTemplateId, input.templateId));
  else await ctx.db.delete(templates).where(and(eq(templates.workspaceId, actor.workspaceId), eq(templates.name, input.name)));
  await audit(ctx, actor.workspaceId, actorLabel(actor), "template.deleted", input.templateId ?? input.name);
  return { deleted: true, note: "The name cannot be reused for 30 days if the template was approved." };
}

/** Cached lookup used by message_send guardrails. Refreshes from Meta on a miss. */
export async function findTemplate(ctx: Ctx, workspaceId: string, whatsappAccountId: string, wabaId: string, token: string, name: string, language: string) {
  let t = await ctx.db.query.templates.findFirst({
    where: and(eq(templates.whatsappAccountId, whatsappAccountId), eq(templates.name, name), eq(templates.language, language)),
  });
  if (!t) {
    const res = await ctx.graph.listTemplates(wabaId, token, { name, limit: 50 });
    for (const row of res.data) await cache(ctx, workspaceId, whatsappAccountId, row);
    t = await ctx.db.query.templates.findFirst({
      where: and(eq(templates.whatsappAccountId, whatsappAccountId), eq(templates.name, name), eq(templates.language, language)),
    });
  }
  return t ?? null;
}
