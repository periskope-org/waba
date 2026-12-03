import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SITE_URL } from "@/lib/config";
import "../globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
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
      <body className={`${sans.variable} ${mono.variable} font-sans antialiased`}>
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
