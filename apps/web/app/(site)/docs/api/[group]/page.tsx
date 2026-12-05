import { notFound } from "next/navigation";
import { LegacyPage } from "@/components/legacy/legacy-page";
import { apiGroupDoc } from "@/lib/site/pages";

export const dynamic = "force-dynamic";

/** One group of API tools (e.g. /docs/api/messages-and-media). */
export default async function Page({ params }: { params: Promise<{ group: string }> }) {
  const { group } = await params;
  if (!/^[a-z0-9-]+$/.test(group)) notFound();
  return <LegacyPage doc={await apiGroupDoc(group)} />;
}
