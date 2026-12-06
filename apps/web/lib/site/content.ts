import "server-only";
import { API_ORIGIN } from "@/lib/config";

/**
 * The blog and changelog. The files live in apps/web/content (format: content/README.md); the API server reads
 * and checks them, and serves them here as JSON and to agents as markdown and Atom feeds.
 */
export type Post = { slug: string; title: string; date: string; summary: string; author: string; tags: string[]; body: string };
export type ChangeType = "added" | "changed" | "fixed" | "deprecated";
export type ChangelogEntry = {
  slug: string;
  title: string;
  date: string;
  type: ChangeType;
  tools: string[];
  /** Each tool's place in the API reference. */
  tool_links: { name: string; href: string }[];
  links: { title: string; url: string }[];
  body: string;
};

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${API_ORIGIN}${path}`, { next: { revalidate: 300 } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

/** Newest first. */
export const posts = async () => (await get<{ posts: Post[] }>("/blog.json")).posts;
/** Newest first. */
export const changelog = async () => (await get<{ entries: ChangelogEntry[] }>("/changelog.json")).entries;
