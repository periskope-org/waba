import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { API_ORIGIN } from "./config";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** GET a console API resource as the signed-in person (their session cookie is forwarded). */
export async function api<T>(path: string, opts: { next?: string } = {}): Promise<T> {
  const jar = await cookies();
  const r = await fetch(`${API_ORIGIN}/api/console${path}`, { headers: { cookie: jar.toString(), accept: "application/json" }, cache: "no-store" });
  if (r.status === 401) redirect(`/login${opts.next ? `?next=${encodeURIComponent(opts.next)}` : ""}`);
  if (r.status === 404) notFound();
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new ApiError(r.status, j?.error?.code ?? "error", j?.error?.message ?? `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

/** Public JSON from the API server (no session). */
export async function publicJson<T>(path: string, revalidate = 30): Promise<T> {
  const r = await fetch(`${API_ORIGIN}${path}`, { next: { revalidate } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

export async function publicText(path: string, revalidate = 300): Promise<string> {
  const r = await fetch(`${API_ORIGIN}${path}`, { headers: { accept: "text/markdown" }, next: { revalidate } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}
