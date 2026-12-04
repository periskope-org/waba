import "server-only";
import { notFound } from "next/navigation";
import { API_ORIGIN } from "@/lib/config";
import { docPage, docsPage, docsSidebar } from "./site";

/** Markdown from the API server, which owns the content (agents read the same text). */
async function md(path: string): Promise<string | null> {
  const r = await fetch(`${API_ORIGIN}${path}`, { headers: { accept: "text/markdown" }, next: { revalidate: 300 } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}

/** Tool groups in the API reference: its second-level headings after "Tools". */
async function apiGroups() {
  const ref = (await md("/docs/api.md")) ?? "";
  const h2 = [...ref.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
  return h2.slice(h2.indexOf("Tools") + 1);
}

/** A docs page (sidebar layout): /docs, /docs/api, /setup, /cookbook, /cookbook/<name>. */
export async function docsDoc(path: string, title?: string) {
  const mdPath = `${path}.md`;
  const [body, groups] = await Promise.all([md(mdPath), apiGroups()]);
  if (body === null) notFound();
  const t = title ?? `${/^# (.+)$/m.exec(body)?.[1] ?? "Docs"} · waba.cloud`;
  return docsPage(t, body, mdPath, path, docsSidebar(groups));
}

/** A plain article page: /privacy, /terms. */
export async function articleDoc(path: string, title: string) {
  const body = await md(`${path}.md`);
  if (body === null) notFound();
  return docPage(title, body, `${path}.md`);
}
