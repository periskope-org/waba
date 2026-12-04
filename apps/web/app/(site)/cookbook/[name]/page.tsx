import { notFound } from "next/navigation";
import { LegacyPage } from "@/components/legacy/legacy-page";
import { docsDoc } from "@/lib/site/pages";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!/^[a-z0-9-]+$/.test(name)) notFound();
  return <LegacyPage doc={await docsDoc(`/cookbook/${name}`)} />;
}
