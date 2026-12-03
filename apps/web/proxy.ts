import { type NextRequest, NextResponse } from "next/server";

/** Agents that ask for markdown get the server's markdown version of public pages. */
const MD: Record<string, string> = { "/": "/index.md", "/privacy": "/privacy.md", "/terms": "/terms.md", "/status": "/status.md" };

export function proxy(req: NextRequest) {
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

export const config = { matcher: ["/", "/privacy", "/terms", "/status"] };
