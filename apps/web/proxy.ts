import { type NextRequest, NextResponse } from "next/server";

/** Public pages that have a markdown version on the API server. */
const mdPath = (p: string) => {
  if (p === "/") return "/index.md";
  if (["/privacy", "/terms", "/status", "/docs", "/docs/api", "/setup", "/cookbook", "/blog", "/changelog"].includes(p) || /^\/(cookbook|blog)\/[a-z0-9-]+$/.test(p)) return `${p}.md`;
  return null;
};

export function proxy(req: NextRequest) {
  const { pathname, search, searchParams } = req.nextUrl;
  // Console pages: pass the path on so a signed-out visit returns here after sign-in.
  if (pathname.startsWith("/app")) {
    const h = new Headers(req.headers);
    h.set("x-pathname", pathname + search);
    return NextResponse.next({ request: { headers: h } });
  }
  // Agents that ask for markdown (Accept: text/markdown, or ?format=md) get the page's markdown.
  const md = mdPath(pathname);
  const accept = req.headers.get("accept") ?? "";
  if (md && (searchParams.get("format") === "md" || (accept.includes("text/markdown") && !accept.includes("text/html")))) {
    return NextResponse.rewrite(new URL(md, req.url));
  }
  const res = NextResponse.next();
  if (md) {
    res.headers.set("vary", "Accept");
    res.headers.set("link", `<${md}>; rel="alternate"; type="text/markdown"`);
  }
  return res;
}

export const config = { matcher: ["/", "/privacy", "/terms", "/status", "/docs", "/docs/api", "/setup", "/cookbook", "/cookbook/:name", "/blog", "/blog/:slug", "/changelog", "/app", "/app/:path*"] };
