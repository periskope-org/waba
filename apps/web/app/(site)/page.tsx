import { LegacyPage } from "@/components/legacy/legacy-page";
import { homePage } from "@/lib/site/site";

export default function Home() {
  return <LegacyPage doc={homePage()} />;
}
