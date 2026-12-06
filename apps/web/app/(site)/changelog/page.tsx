import { LegacyPage } from "@/components/legacy/legacy-page";
import { changelogPage } from "@/lib/site/blog";
import { changelog } from "@/lib/site/content";

export const dynamic = "force-dynamic";

export default async function Changelog() {
  return <LegacyPage doc={changelogPage(await changelog())} />;
}
