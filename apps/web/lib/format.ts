const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Compact relative time for table cells: "just now", "5m ago", "5h ago", "yesterday", "3d ago", then the date
 * ("12 Mar", or "12 Mar 2025" in another year). Pair it with the full date in a tooltip (`<When>`).
 */
export function shortAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const d = new Date(iso);
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const days = Math.round(s / 86400);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("en", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString("en");
export const dateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" }) : "—");
/** A 0–1 ratio as a percentage with one decimal. */
export const pct = (x: number | null | undefined) => `${Math.round((x ?? 0) * 1000) / 10}%`;
export const ms = (n: number | null | undefined) => (n == null ? "—" : `${num(n)} ms`);
