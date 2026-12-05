import "server-only";
import { notFound } from "next/navigation";
import { API_ORIGIN } from "@/lib/config";
import { apiGroup, apiIntro, cookbookIndex, markdownPage, type Reference } from "./docs";
import { docPage } from "./site";

/** Markdown from the API server, which owns the content (agents read the same text). */
async function md(path: string): Promise<string | null> {
  const r = await fetch(`${API_ORIGIN}${path}`, { headers: { accept: "text/markdown" }, next: { revalidate: 300 } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}

/** The API reference and cookbook list as data: the sidebar, the cookbook index and the API pages. */
async function reference(): Promise<Reference> {
  const r = await fetch(`${API_ORIGIN}/docs/reference.json`, { next: { revalidate: 300 } });
  if (!r.ok) throw new Error(`/docs/reference.json: ${r.status}`);
  return r.json();
}

const CRUMBS: Record<string, string[]> = { "/docs": ["Docs"], "/setup": ["Docs", "Get started"] };

/** A markdown page in the docs layout: /docs, /setup, /cookbook/<name>. */
export async function docsDoc(path: string, title?: string) {
  const [body, ref] = await Promise.all([md(`${path}.md`), reference()]);
  if (body === null) notFound();
  const crumbs = CRUMBS[path] ?? ["Docs", "Cookbook"];
  return markdownPage(ref, { md: body, path, mdPath: `${path}.md`, crumbs, title });
}

export async function cookbookIndexDoc() {
  const [body, ref] = await Promise.all([md("/cookbook.md"), reference()]);
  return cookbookIndex(ref, body ?? "# Cookbook\n");
}

export async function apiIntroDoc() {
  const [body, ref] = await Promise.all([md("/docs/api.md"), reference()]);
  return apiIntro(ref, body ?? "# API reference\n");
}

export async function apiGroupDoc(slug: string) {
  const ref = await reference();
  const g = ref.groups.find((x) => x.slug === slug);
  if (!g) notFound();
  return apiGroup(ref, g);
}

/** A plain article page: /privacy, /terms. */
export async function articleDoc(path: string, title: string) {
  const body = await md(`${path}.md`);
  if (body === null) notFound();
  return docPage(title, body, `${path}.md`);
}
