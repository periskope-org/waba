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

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString("en");
export const dateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" }) : "—");
/** A 0–1 ratio as a percentage with one decimal. */
export const pct = (x: number | null | undefined) => `${Math.round((x ?? 0) * 1000) / 10}%`;
export const ms = (n: number | null | undefined) => (n == null ? "—" : `${num(n)} ms`);
