import { LegacyPage } from "@/components/legacy/legacy-page";
import { articleDoc } from "@/lib/site/pages";

// Rendered on request (the API isn't reachable at build time); the markdown fetch is cached.
export const dynamic = "force-dynamic";

export default async function Page() {
  return <LegacyPage doc={await articleDoc("/privacy", "Privacy · waba.cloud")} />;
}
