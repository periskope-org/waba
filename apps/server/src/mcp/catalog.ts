/**
 * The tool catalog as data: JSON Schema for GET /v1/tools, and the API reference (/docs/api.md here,
 * and waba.cloud/docs/api via scripts/gen-api-docs.ts). All are generated from the same definitions MCP serves, so the docs can't drift from the code.
 */
import { z } from "zod";
import type { ToolDef } from "./kit.js";
import { EVENT_TYPES } from "../core/events.js";
import { ALL_SCOPES } from "../core/access.js";

type JsonSchema = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  const?: unknown;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  maxItems?: number;
  format?: string;
};

export function inputSchema(def: ToolDef<any>): JsonSchema {
  const { $schema: _s, ...rest } = z.toJSONSchema(z.object(def.input).strict(), { io: "input", unrepresentable: "any" }) as JsonSchema & { $schema?: string };
  return rest;
}

export function toolJson(name: string, def: ToolDef<any>) {
  return {
    name,
    title: def.title,
    description: def.description,
    http: { method: "POST", path: `/v1/${name}` },
    scope: def.scope ?? null,
    read_only: def.hints.readOnly,
    destructive: def.hints.destructive,
    idempotent: def.hints.idempotent,
    input_schema: inputSchema(def),
  };
}

/** Section of the reference each tool belongs to, by name. Order here is the order on the page. */
export const GROUPS: [string, RegExp][] = [
  ["Workspace, console and API keys", /^(workspace|console|apikey)_/],
  ["Team", /^team_/],
  ["Setup and onboarding", /^(setup|onboarding)_/],
  ["WhatsApp accounts and numbers", /^(whatsapp_account|marketing_messages|phone|profile|coex)_/],
  ["Templates", /^template_/],
  ["Messages and media", /^(message|media)_/],
  ["Contacts, consent and do-not-contact", /^(contact|suppression)_/],
  ["Broadcasts", /^broadcast_/],
  ["Quality", /^quality_/],
  ["Events and webhooks", /^(events?|webhook)_/],
];
export const groupOf = (name: string) => GROUPS.find(([, re]) => re.test(name))?.[0] ?? "Other";

/** Anchor for a tool's section in the reference (its heading's id). */
export const anchor = (name: string) => name.replace(/_/g, "-");

/** A tool's section in the API reference under the docs, e.g. /api#message-send. */
export const apiDocsPath = (name: string) => `/api#${anchor(name)}`;

/** Hand-written example bodies for tools where a generated one would be unhelpful. */
const EXAMPLES: Record<string, object> = {
  notice_post: {
    severity: "warning",
    title: "Add a payment method so templates can be sent",
    body: "Meta refused the last 3 template sends: no payment method on the WhatsApp account.",
    prompt: "Templates are failing because my WhatsApp account has no payment method. Walk me through adding one in WhatsApp Manager.",
    dedupe_key: "payment-method",
  },
  notice_resolve: { notice_id: "ntc_01HZY3", note: "Payment method added; test template delivered." },
  message_send: { to: "+14155550123", message: { type: "text", text: "Your order has shipped." }, idempotency_key: "order-1042-shipped" },
  template_create: {
    waba_id: "102290129340398",
    name: "order_shipped",
    language: "en_US",
    category: "UTILITY",
    body: { text: "Hi {{1}}, order {{2}} has shipped and arrives {{3}}.", examples: ["Asha", "1042", "Friday"] },
  },
  template_validate: { name: "order_shipped", language: "en_US", category: "UTILITY", body: { text: "Hi {{1}}, order {{2}} has shipped.", examples: ["Asha", "1042"] } },
  webhook_create: { url: "https://example.com/hooks/whatsapp", event_types: ["message.received", "message.failed"] },
  events_poll: { types: ["message.received"], limit: 50 },
  broadcast_create: { name: "Spring sale, repeat buyers", template_name: "spring_sale", language: "en_US", recipients: [{ wa_id: "+14155550123", body_params: ["Asha"] }] },
  broadcast_add_recipients: { broadcast_id: "bc_06h3fcz2qk9x", recipients: [{ wa_id: "+14155550123", body_params: ["Asha"] }, { wa_id: "+919876543210", body_params: ["Ravi"] }] },
  contact_import_opt_ins: { contacts: [{ wa_id: "+14155550123", source: "checkout_checkbox" }] },
  team_invite: { email: "jane@acme.com", role: "admin" },
  team_resend_invite: { member: "jane@acme.com" },
  team_set_role: { member: "jane@acme.com", role: "member" },
  team_remove: { member: "jane@acme.com", confirm: true },
  workspace_rename: { name: "Acme Support" },
};

const PLACEHOLDER: Record<string, unknown> = {
  phone_number_id: "106540352242922",
  waba_id: "102290129340398",
  to: "+14155550123",
  wa_id: "14155550123",
  message_id: "wamid.HBgLMTQxNTU1NTAxMjMVAgARGBI",
  template_id: "1234567890123456",
  name: "order_shipped",
  language: "en_US",
  confirm: true,
  code: "123456",
  source: "checkout_checkbox",
  reason: "Customer asked by email to stop marketing messages",
  text: "Hello",
  url: "https://example.com/hooks/whatsapp",
};

function placeholder(key: string, s: JsonSchema): unknown {
  if (s.const !== undefined) return s.const;
  if (s.enum?.length) return s.enum[0];
  if (key in PLACEHOLDER) return PLACEHOLDER[key];
  if (s.anyOf?.length) return placeholder(key, s.anyOf.find((x) => x.type !== "null") ?? s.anyOf[0]!);
  const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (key.endsWith("_id")) return `${key.replace(/_id$/, "")}_…`;
  switch (t) {
    case "string":
      return s.format === "date-time" ? "2026-12-01T00:00:00Z" : s.format === "uri" ? "https://example.com" : "…";
    case "integer":
    case "number":
      return s.minimum ?? 1;
    case "boolean":
      return true;
    case "array":
      return [placeholder(key.replace(/s$/, ""), s.items ?? {})];
    case "object": {
      const o: Record<string, unknown> = {};
      for (const k of s.required ?? []) o[k] = placeholder(k, s.properties?.[k] ?? {});
      return o;
    }
    default:
      return {};
  }
}

export function exampleBody(name: string, def: ToolDef<any>) {
  if (EXAMPLES[name]) return EXAMPLES[name];
  const sch = inputSchema(def);
  const out: Record<string, unknown> = {};
  for (const k of sch.required ?? []) out[k] = placeholder(k, sch.properties?.[k] ?? {});
  return out;
}

function typeOf(s: JsonSchema): string {
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" \\| ");
  if (s.anyOf) return [...new Set(s.anyOf.filter((x) => x.type !== "null").map(typeOf))].join(" or ");
  const t = Array.isArray(s.type) ? s.type.filter((x) => x !== "null").join(" or ") : s.type;
  if (t === "array") return `${s.items ? typeOf(s.items) : "any"}[]`;
  return t ?? "any";
}

function constraints(s: JsonSchema) {
  const c: string[] = [];
  if (s.default !== undefined) c.push(`Default \`${JSON.stringify(s.default)}\`.`);
  if (s.maxLength !== undefined) c.push(`Up to ${s.maxLength} characters.`);
  if (s.maxItems !== undefined) c.push(`Up to ${s.maxItems} items.`);
  if (s.minimum !== undefined && s.maximum !== undefined) c.push(`${s.minimum} to ${s.maximum}.`);
  else if (s.maximum !== undefined) c.push(`At most ${s.maximum}.`);
  return c.join(" ");
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");

function toolSection(name: string, def: ToolDef<any>, apiBase: string) {
  const sch = inputSchema(def);
  const props = Object.entries(sch.properties ?? {});
  const req = new Set(sch.required ?? []);
  const traits = [def.hints.readOnly ? "Read-only" : def.hints.destructive ? "Changes things outside waba.cloud; can't be undone" : "Writes", def.hints.idempotent ? "Safe to retry" : null].filter(Boolean).join(" · ");
  const lines = [
    `### ${name}`,
    "",
    `**${def.title}.** ${def.description}`,
    "",
    `\`POST /v1/${name}\`${def.scope ? ` · scope \`${def.scope}\`` : ""} · ${traits}`,
    "",
  ];
  if (props.length) {
    lines.push("| Parameter | Type | Description |", "|---|---|---|");
    for (const [k, s] of props) lines.push(`| \`${k}\`${req.has(k) ? " **required**" : ""} | ${cell(typeOf(s))} | ${cell([s.description ?? "", constraints(s)].filter(Boolean).join(" "))} |`);
  } else lines.push("No parameters.");
  lines.push("", "```", curlExample(name, def, apiBase), "```", "");
  return lines.join("\n");
}

/** The reference as data, for the docs site: groups of tools with their parameters and an example request. */
export function apiReferenceData(tools: Map<string, ToolDef<any>>, apiBase: string) {
  const byGroup = new Map<string, [string, ToolDef<any>][]>();
  for (const [name, def] of tools) {
    const g = groupOf(name);
    byGroup.set(g, [...(byGroup.get(g) ?? []), [name, def]]);
  }
  const order = [...GROUPS.map(([g]) => g), "Other"].filter((g) => byGroup.has(g));
  return {
    groups: order.map((g) => ({
      name: g,
      slug: g.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      tools: byGroup.get(g)!.map(([name, def]) => {
        const sch = inputSchema(def);
        const req = new Set(sch.required ?? []);
        return {
          name,
          title: def.title,
          description: def.description,
          path: `/v1/${name}`,
          scope: def.scope ?? null,
          read_only: def.hints.readOnly,
          destructive: def.hints.destructive,
          idempotent: def.hints.idempotent,
          params: Object.entries(sch.properties ?? {}).map(([k, p]) => ({
            name: k,
            type: typeOf(p).replace(/ \\\| /g, " | "),
            required: req.has(k),
            description: [p.description ?? "", constraints(p)].filter(Boolean).join(" "),
          })),
          example: curlExample(name, def, apiBase),
        };
      }),
    })),
    events: Object.entries(EVENT_TYPES).map(([type, when]) => ({ type, when })),
  };
}

function curlExample(name: string, def: ToolDef<any>, apiBase: string) {
  const body = JSON.stringify(exampleBody(name, def), null, 2);
  return [`curl ${apiBase}/v1/${name} \\`, `  -H "Authorization: Bearer $WABA_API_KEY" \\`, `  -H "Content-Type: application/json" \\`, `  -d '${body.replace(/'/g, "'\\''")}'`].join("\n");
}

/** `aliases`: other origins that serve the same MCP server and API (https://mcp.waba.cloud). */
export function apiReferenceMarkdown(tools: Map<string, ToolDef<any>>, apiBase: string, mcp: string, aliases: string[] = []) {
  const alsoAt = aliases.length ? ` The same MCP server and API also answer at ${aliases.map((a) => `\`${a}\``).join(" and ")} (\`/mcp\`, \`/v1/<tool>\`), so existing setups keep working.` : "";
  const byGroup = new Map<string, [string, ToolDef<any>][]>();
  for (const [name, def] of tools) {
    const g = groupOf(name);
    byGroup.set(g, [...(byGroup.get(g) ?? []), [name, def]]);
  }
  const order = [...GROUPS.map(([g]) => g), "Other"].filter((g) => byGroup.has(g));
  return `# API reference

Everything waba.cloud does is a tool. Your AI agent calls tools over MCP at \`${mcp}\`; your code calls the same tools over HTTP at \`${apiBase}/v1/<tool>\`. Both take the same arguments, check the same permissions and limits, and return the same JSON.${alsoAt}

## Authentication

Create an API key in the console, or with \`apikey_create\`, and send it on every request:

\`\`\`
Authorization: Bearer wk_live_...
\`\`\`

A key carries scopes: ${ALL_SCOPES.map((s) => `\`${s}\``).join(", ")}. A tool that needs a scope the key doesn't have returns \`403\`. MCP clients sign in with OAuth instead and never see a key.

## Requests and responses

- Every tool is \`POST /v1/<tool>\` with a JSON body of its parameters. Unknown parameters are rejected.
- A success is \`200\` with the tool's result as JSON.
- An error has a status code and a body like \`{"error": {"code": "outside_service_window", "message": "…", "hint": "…"}}\`. The \`hint\` says what to do next.
- Status codes: \`400\` invalid request, \`401\` missing or bad key, \`403\` missing scope or a restriction on the workspace, \`404\` not found, \`409\` conflict, \`429\` over a limit (the \`hint\` says when to retry), \`5xx\` our side or Meta's.
- Pass \`idempotency_key\` to \`message_send\` so a retry never sends twice.
- \`GET ${apiBase}/v1/tools\` returns every tool with its JSON Schema, for code generation.

## Receiving events

Receive messages and status updates by polling \`events_poll\` with its cursor, or by registering an HTTPS endpoint with \`webhook_create\`. Webhooks follow [Standard Webhooks](https://www.standardwebhooks.com): each request carries \`webhook-id\`, \`webhook-timestamp\` and \`webhook-signature\` headers, signed with the endpoint's \`whsec_\` secret. Failed deliveries are retried with backoff and can be replayed.

| Event | When |
|---|---|
${Object.entries(EVENT_TYPES)
  .map(([k, v]) => `| \`${k}\` | ${cell(v)} |`)
  .join("\n")}

## Tools

${order.map((g) => `- **${g}:** ${byGroup.get(g)!.map(([n]) => `[${n}](#${anchor(n)})`).join(", ")}`).join("\n")}

${order.map((g) => `## ${g}\n\n${byGroup.get(g)!.map(([n, d]) => toolSection(n, d, apiBase)).join("\n")}`).join("\n")}
`;
}
