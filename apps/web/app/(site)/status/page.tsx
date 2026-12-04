import { LegacyPage } from "@/components/legacy/legacy-page";
import { API_ORIGIN } from "@/lib/config";
import { statusPage, type StatusSummary } from "@/lib/site/status";

export const dynamic = "force-dynamic";

export default async function Status() {
  const r = await fetch(`${API_ORIGIN}/status.json`, { next: { revalidate: 30 } });
  if (!r.ok) throw new Error(`/status.json: ${r.status}`);
  return <LegacyPage doc={statusPage((await r.json()) as StatusSummary)} />;
}
