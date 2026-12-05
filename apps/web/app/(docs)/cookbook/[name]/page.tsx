import { notFound } from "next/navigation";
import { MarkdownPage } from "@/components/docs/markdown-page";

export const dynamic = "force-dynamic";

export default async function CookbookPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!/^[a-z0-9-]+$/.test(name)) notFound();
  return <MarkdownPage path={`/cookbook/${name}`} crumbs={[{ href: "/docs", label: "Docs" }, { href: "/cookbook", label: "Cookbook" }]} eyebrow="Cookbook" />;
}
