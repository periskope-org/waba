import { LegacyPage } from "@/components/legacy/legacy-page";
import { docsDoc } from "@/lib/site/pages";

// Rendered on request (the API isn't reachable at build time); the markdown fetch is cached.
export const dynamic = "force-dynamic";

export default async function Page() {
  return <LegacyPage doc={await docsDoc("/docs/api", "API reference · waba.cloud")} />;
}
