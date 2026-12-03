import { type NextRequest, NextResponse } from "next/server";

/** Agents that ask for markdown get the server's markdown version of public pages. */
const MD: Record<string, string> = { "/": "/index.md", "/privacy": "/privacy.md", "/terms": "/terms.md", "/status": "/status.md" };

export function proxy(req: NextRequest) {
  // Console pages: pass the path on so a signed-out visit returns here after sign-in.
  if (req.nextUrl.pathname.startsWith("/app")) {
    const h = new Headers(req.headers);
    h.set("x-pathname", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.next({ request: { headers: h } });
  }
  const md = MD[req.nextUrl.pathname];
  const accept = req.headers.get("accept") ?? "";
  if (md && accept.includes("text/markdown") && !accept.includes("text/html")) {
    return NextResponse.rewrite(new URL(md, req.url));
  }
  const res = NextResponse.next();
  if (md) {
    res.headers.set("vary", "Accept");
    res.headers.set("link", `<${md}>; rel="alternate"; type="text/markdown"`);
  }
  return res;
}

export const config = { matcher: ["/", "/privacy", "/terms", "/status", "/app", "/app/:path*"] };
