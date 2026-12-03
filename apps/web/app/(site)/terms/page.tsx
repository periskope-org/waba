import type { Metadata } from "next";
import { Prose } from "@/components/site/prose";
import { publicText } from "@/lib/api";

export const metadata: Metadata = { title: "Terms" };
export const revalidate = 300;

export default async function Page() {
  return <Prose markdown={await publicText("/terms.md")} />;
}
