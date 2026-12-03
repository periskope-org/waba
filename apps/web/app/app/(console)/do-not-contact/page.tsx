import { redirect } from "next/navigation";

/** Renamed to Blocklist. Old links keep working, filters included. */
export default async function DoNotContactRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v ? [v] : []) q.append(k, x);
  redirect(q.size ? `/app/blocklist?${q}` : "/app/blocklist");
}
