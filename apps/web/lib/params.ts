export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** One non-empty string from a search param, or undefined. */
export const one = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Builds an API path with a query string, leaving out empty values. */
export function withQuery(path: string, params: Record<string, string | number | null | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
