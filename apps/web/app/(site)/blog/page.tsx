import { LegacyPage } from "@/components/legacy/legacy-page";
import { blogIndexPage } from "@/lib/site/blog";
import { posts } from "@/lib/site/content";

// Rendered on request (the API isn't reachable at build time); the fetch is cached.
export const dynamic = "force-dynamic";

export default async function Blog() {
  return <LegacyPage doc={blogIndexPage(await posts())} />;
}
