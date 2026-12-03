"use client";

/** Calls a console API action from the browser. Throws with the server's message on failure. */
export async function mutate<T = unknown>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/console${path}`, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  if (!r.ok) throw new Error(j?.error?.message ?? "Something went wrong. Try again.");
  return j as T;
}
