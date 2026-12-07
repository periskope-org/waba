import "server-only";
import { notFound } from "next/navigation";
import { API_ORIGIN } from "@/lib/config";

/**
 * Docs content from the API server, which owns it so agents read the same text: markdown pages, and
 * /docs/reference.json for the sidebar, the cookbook index and the API pages.
 */
export type Param = { name: string; type: string; required: boolean; description: string };
export type Tool = {
  name: string;
  title: string;
  description: string;
  path: string;
  scope: string | null;
  read_only: boolean;
  destructive: boolean;
  idempotent: boolean;
  params: Param[];
  example: string;
};
export type Group = { name: string; slug: string; tools: Tool[] };
export type Cookbook = { name: string; title: string; label: string; topic: string; summary: string };
export type Reference = { groups: Group[]; events: { type: string; when: string }[]; cookbooks: Cookbook[] };

/** A page's markdown, or a 404 if the server has none. */
export async function markdown(path: string): Promise<string> {
  const r = await fetch(`${API_ORIGIN}${path}.md`, { headers: { accept: "text/markdown" }, next: { revalidate: 300 } });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`${path}.md: ${r.status}`);
  return r.text();
}

export async function reference(): Promise<Reference> {
  const r = await fetch(`${API_ORIGIN}/docs/reference.json`, { next: { revalidate: 300 } });
  if (!r.ok) throw new Error(`/docs/reference.json: ${r.status}`);
  return r.json();
}

/** The public API origin, as the server writes it in its examples (https://waba.cloud in production; https://mcp.waba.cloud also works). */
export const apiBase = (ref: Reference) => /curl (\S+)\/v1\//.exec(ref.groups[0]?.tools[0]?.example ?? "")?.[1] ?? "https://waba.cloud";

/** Anchor for a tool on its group page, matching the server's markdown anchors (message_send → message-send). */
export const toolAnchor = (name: string) => name.replace(/_/g, "-");
