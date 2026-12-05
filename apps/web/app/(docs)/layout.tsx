import type { Metadata } from "next";
import { DsRoot } from "@/components/ds/root";
import { SITE_URL } from "@/lib/config";
import "../globals.css";

/** The docs (/docs, /docs/api, /setup, /cookbook), on the design system. Content comes from the API server. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Docs · waba.cloud", template: "%s · waba.cloud docs" },
  description: "Send and receive WhatsApp messages from your AI agent or your code: the waba.cloud API, MCP connector and cookbooks.",
  icons: { icon: "/favicon.ico", apple: "/apple-touch-icon.png" },
  openGraph: { siteName: "waba.cloud", images: ["/brand/logo-color-512.png"] },
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <DsRoot>{children}</DsRoot>;
}
