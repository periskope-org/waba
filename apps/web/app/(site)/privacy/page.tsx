import type { Metadata } from "next";
import { Prose } from "@/components/site/prose";
import { publicText } from "@/lib/api";

export const metadata: Metadata = { title: "Privacy" };
// Rendered on request (the API isn't reachable at build time); the fetch itself is cached.
export const dynamic = "force-dynamic";

export default async function Page() {
  return <Prose markdown={await publicText("/privacy.md")} />;
}
