import { MarkdownPage } from "@/components/docs/markdown-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up with your AI" };

export default function SetupPage() {
  return <MarkdownPage path="/setup" crumbs={[{ href: "/docs", label: "Docs" }, { label: "Get started" }]} eyebrow="Get started" />;
}
