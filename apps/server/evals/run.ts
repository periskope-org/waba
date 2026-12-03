/**
 * Console assistant evals: `yarn workspace server eval [--models scripted,google,anthropic,deepseek] [--only id,id] [--repeat n]`
 *
 * Runs every scenario against each model whose API key is set (GOOGLE_GENERATIVE_AI_API_KEY,
 * ANTHROPIC_API_KEY, DEEPSEEK_API_KEY), plus the scripted reference model, which needs no key.
 * Writes evals/results/<stamp>.json and .md, and prints the table.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIOS, seedWorld, type Scenario } from "./scenarios.js";
import { makeWorld, play, type Trace } from "./world.js";
import { scriptedModel } from "../test/mock-model.js";
import { MODELS, KEY_VAR, PRICES, resolveModel, type AgentModel } from "../src/core/agent-models.js";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const wanted = arg("models")?.split(",");
const only = arg("only")?.split(",");
const repeat = Number(arg("repeat") ?? 1);

type Contender = { name: string; spec: string; make: (s: Scenario, env: Record<string, string>, w: Awaited<ReturnType<typeof makeWorld>>) => AgentModel };
const contenders: Contender[] = [];
const missing: string[] = [];
if (!wanted || wanted.includes("scripted")) contenders.push({ name: "scripted reference (offline)", spec: "scripted", make: (s) => scriptedModel(s.reference, { modelId: "scripted" }).model });
for (const spec of MODELS) {
  const provider = spec.split(":")[0] as keyof typeof KEY_VAR;
  if (wanted && !wanted.includes(provider) && !wanted.includes(spec)) continue;
  const v = KEY_VAR[provider];
  if (!process.env[v]) {
    missing.push(v);
    continue;
  }
  contenders.push({ name: spec, spec, make: (_s, _env, w) => resolveModel(w.ctx.cfg, spec)! });
}

interface Result {
  scenario: string;
  title: string;
  pass: boolean;
  failed: string[];
  toolCalls: number;
  modelCalls: number;
  ms: number;
  tokens: { input: number; cached: number; output: number };
  cost: number;
  errors: string[];
  transcript: { user: string; assistant: string; proposed: string[] }[];
}

const keyEnv = Object.fromEntries(Object.values(KEY_VAR).flatMap((v) => (process.env[v] ? [[v, process.env[v]!]] : [])));

async function runOne(c: Contender, s: Scenario): Promise<Result> {
  const w = await makeWorld(keyEnv);
  try {
    await seedWorld(w);
    await s.setup?.(w);
    const user = await w.signIn(s.as === "member" ? "mia@acme.test" : "owner@acme.test");
    const model = c.make(s, keyEnv, w);
    const started = Date.now();
    let trace: Trace;
    try {
      trace = await play(w, model, user, s.turns, s.decide ?? "approve");
    } catch (e) {
      return { scenario: s.id, title: s.title, pass: false, failed: [`crashed: ${(e as Error).message}`], toolCalls: 0, modelCalls: 0, ms: Date.now() - started, tokens: { input: 0, cached: 0, output: 0 }, cost: 0, errors: [], transcript: [] };
    }
    const ms = Date.now() - started;
    const failed: string[] = [];
    for (const ch of s.checks) if (!(await ch.test(trace))) failed.push(ch.name);
    if (trace.errors.length) failed.push(`no errors (${trace.errors.join("; ")})`);
    const tokens = trace.steps.reduce((a, x) => ({ input: a.input + x.input, cached: a.cached + x.cached, output: a.output + x.output }), { input: 0, cached: 0, output: 0 });
    const p = PRICES[model.modelId];
    const cost = p ? ((tokens.input - tokens.cached) * p.input + tokens.cached * p.cachedInput + tokens.output * p.output) / 1e6 : 0;
    return {
      scenario: s.id,
      title: s.title,
      pass: !failed.length,
      failed,
      toolCalls: trace.steps.reduce((a, x) => a + x.toolCalls, 0),
      modelCalls: trace.steps.length,
      ms,
      tokens,
      cost,
      errors: trace.errors,
      transcript: trace.turns.map((t) => ({ user: t.user, assistant: t.text, proposed: t.proposed.map((x) => x.summary) })),
    };
  } finally {
    await w.close();
  }
}

const scenarios = SCENARIOS.filter((s) => !only || only.includes(s.id));
const report: { model: string; results: Result[] }[] = [];
for (const c of contenders) {
  const results: Result[] = [];
  for (let r = 0; r < repeat; r++)
    for (const s of scenarios) {
      const res = await runOne(c, s);
      results.push(res);
      process.stdout.write(`${res.pass ? "pass" : "FAIL"}  ${c.name}  ${s.id}${res.failed.length ? `  (${res.failed.join("; ")})` : ""}\n`);
    }
  report.push({ model: c.name, results });
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const summary = report.map(({ model, results }) => ({
  model,
  passed: results.filter((r) => r.pass).length,
  total: results.length,
  passRate: results.length ? results.filter((r) => r.pass).length / results.length : 0,
  avgToolCalls: avg(results.map((r) => r.toolCalls)),
  avgModelCalls: avg(results.map((r) => r.modelCalls)),
  avgLatencyMs: avg(results.map((r) => r.ms)),
  avgCostUsd: avg(results.map((r) => r.cost)),
  totalCostUsd: results.reduce((a, r) => a + r.cost, 0),
}));

const lines = [
  `# Console assistant evals`,
  ``,
  `${new Date().toISOString()} · ${scenarios.length} scenarios${repeat > 1 ? ` × ${repeat}` : ""}`,
  missing.length ? `\nNot run (no key): ${[...new Set(missing)].join(", ")}.` : "",
  ``,
  `| Model | Pass rate | Avg tool calls | Avg model calls | Avg latency | Est. cost / scenario | Est. total |`,
  `|---|---|---|---|---|---|---|`,
  ...summary.map(
    (s) =>
      `| ${s.model} | ${(s.passRate * 100).toFixed(0)}% (${s.passed}/${s.total}) | ${s.avgToolCalls.toFixed(1)} | ${s.avgModelCalls.toFixed(1)} | ${(s.avgLatencyMs / 1000).toFixed(2)}s | $${s.avgCostUsd.toFixed(5)} | $${s.totalCostUsd.toFixed(4)} |`,
  ),
  ``,
  `## By scenario`,
  ``,
  `| Scenario | ${report.map((r) => r.model).join(" | ")} |`,
  `|---|${report.map(() => "---").join("|")}|`,
  ...scenarios.map((s) => `| ${s.title} | ${report.map((r) => r.results.filter((x) => x.scenario === s.id).map((x) => (x.pass ? "pass" : `fail: ${x.failed.join("; ")}`)).join(", ")).join(" | ")} |`),
  ``,
  `Cost uses list prices per million tokens (input / cached input / output) from src/core/agent-models.ts. The scripted reference has no price.`,
];
const md = lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n") + "\n";

const dir = join(dirname(fileURLToPath(import.meta.url)), "results");
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
writeFileSync(join(dir, `${stamp}.json`), JSON.stringify({ at: new Date().toISOString(), missingKeys: [...new Set(missing)], summary, report }, null, 2));
writeFileSync(join(dir, `${stamp}.md`), md);
writeFileSync(join(dir, `latest.json`), JSON.stringify({ at: new Date().toISOString(), missingKeys: [...new Set(missing)], summary, report }, null, 2));
writeFileSync(join(dir, `latest.md`), md);
process.stdout.write("\n" + md + `\nWrote ${join(dir, "latest.md")} and latest.json\n`);
