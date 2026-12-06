import { notFound } from "next/navigation";
import { LegacyPage } from "@/components/legacy/legacy-page";
import { blogPostPage } from "@/lib/site/blog";
import { posts } from "@/lib/site/content";

export const dynamic = "force-dynamic";

export default async function BlogPost({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = (await posts()).find((p) => p.slug === slug);
  if (!post) notFound();
  return <LegacyPage doc={blogPostPage(post)} />;
}
