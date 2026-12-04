"use client";

/**
 * The console assistant's API (/api/console/agent). Turns stream as NDJSON, one event per line; the
 * reader hands each event over as it arrives. Same conventions as lib/mutate.ts: same-origin JSON,
 * 401 goes to sign-in, errors throw with the server's message.
 */

export type AgentItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; id: string; name: string; label: string; ok: boolean; link?: { label: string; url: string } }
  | { kind: "action"; id: string; name: string; input: unknown; summary: string; status: "pending" | "running" | "done" | "failed" | "declined"; error?: string }
  | { kind: "notice"; text: string };

export type AgentEvent =
  | { type: "thread"; id: string; title: string }
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; label: string; ok: boolean; link?: { label: string; url: string } }
  | { type: "pending_action"; id: string; name: string; input: unknown; summary: string }
  | { type: "action_result"; id: string; status: "done" | "failed" | "declined"; error?: string }
  | { type: "error"; code: string; message: string }
  | { type: "done"; changed: boolean };

export interface ThreadInfo {
  id: string;
  title: string;
  full?: boolean;
}
export interface ThreadView {
  thread: ThreadInfo;
  items: AgentItem[];
}

export class AgentError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const BASE = "/api/console/agent";

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
  const r = await fetch(BASE + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: method === "POST" ? { "content-type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
  if (r.status === 401) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new AgentError(j?.error?.code ?? "error", j?.error?.message ?? "Something went wrong. Try again.", r.status);
  }
  return r;
}

export const listThreads = async () => (await (await call("GET", "/threads")).json()) as { threads: (ThreadInfo & { updated_at: string })[]; model: string };
export const createThread = async () => (await (await call("POST", "/threads")).json()) as ThreadView;
export const getThread = async (id: string) => (await (await call("GET", `/threads/${encodeURIComponent(id)}`)).json()) as ThreadView;

/** Run one turn and hand each event to `on` as it streams in. */
export async function streamTurn(path: string, body: unknown, on: (e: AgentEvent) => void, signal?: AbortSignal) {
  const r = await fetch(BASE + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (r.status === 401) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({}));
    throw new AgentError(j?.error?.code ?? "error", j?.error?.message ?? "Something went wrong. Try again.", r.status);
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) on(JSON.parse(line) as AgentEvent);
    }
  }
  if (buf.trim()) on(JSON.parse(buf) as AgentEvent);
}
