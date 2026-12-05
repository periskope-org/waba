import "server-only";
import { notFound } from "next/navigation";
import { API_ORIGIN } from "@/lib/config";
import { docPage } from "./site";

/** A plain article page (/privacy, /terms) from the API server's markdown. The docs live in app/(docs). */
export async function articleDoc(path: string, title: string) {
  const r = await fetch(`${API_ORIGIN}${path}.md`, { headers: { accept: "text/markdown" }, next: { revalidate: 300 } });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`${path}.md: ${r.status}`);
  return docPage(title, await r.text(), `${path}.md`);
}
