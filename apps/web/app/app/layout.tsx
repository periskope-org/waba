import type { Metadata } from "next";
import { Geist_Mono, Inter, Newsreader } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SITE_URL } from "@/lib/config";
import "../globals.css";

// The console uses Inter for the interface and Newsreader for page titles, like Perisclaw.
const sans = Inter({ variable: "--font-inter", subsets: ["latin"] });
const serif = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], weight: ["400", "500"], style: ["normal", "italic"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const description = "All the tools for your agent to run WhatsApp Business APIs. Fully free to use (you pay Meta directly, with no markup).";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "waba.cloud · WhatsApp Cloud API for developers", template: "%s · waba.cloud" },
  description,
  openGraph: { title: "waba.cloud", description, url: SITE_URL, siteName: "waba.cloud", images: ["/brand/logo-color-512.png"] },
  icons: { icon: "/favicon.ico", apple: "/brand/apple-touch-icon.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${sans.variable} ${serif.variable} ${mono.variable} console bg-canvas font-sans text-foreground antialiased`}>
        <ThemeProvider>
          <TooltipProvider>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
