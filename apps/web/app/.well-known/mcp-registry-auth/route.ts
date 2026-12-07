// Proves to the official MCP Registry (registry.modelcontextprotocol.io) that we own waba.cloud,
// so the server can be published as cloud.waba/whatsapp. Public key only; the private key is in
// Secret Manager (mcp-registry-key). See docs/listing.md.
export const dynamic = "force-static";

export function GET() {
  return new Response("v=MCPv1; k=ed25519; p=m+oIQBw25rltNIcufST9SG0cLBOP5H1kEMavIb5pb9w=", {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
