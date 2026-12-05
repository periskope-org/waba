import { LegacyPage } from "@/components/legacy/legacy-page";
import { cookbookIndexDoc } from "@/lib/site/pages";

export const dynamic = "force-dynamic";

export default async function Page() {
  return <LegacyPage doc={await cookbookIndexDoc()} />;
}
