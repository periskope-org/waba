import type { Metadata } from "next";
import { DsRoot } from "@/components/ds/root";
import { SITE_URL } from "@/lib/config";
import "../globals.css";

/** The design system's own page (/design), on the system it shows. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Design system · waba.cloud", template: "%s · waba.cloud" },
  icons: { icon: "/favicon.ico" },
};

export default function DesignLayout({ children }: { children: React.ReactNode }) {
  return <DsRoot>{children}</DsRoot>;
}
