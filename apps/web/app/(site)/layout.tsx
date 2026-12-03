import type { Metadata } from "next";
import { SITE_URL } from "@/lib/config";

/**
 * Root layout for the public site (home, docs, status, sign-in). It carries the original site's <head>
 * (theme before first paint, favicons, Geist from Google Fonts) and none of the console's styles:
 * each page brings its own CSS through <LegacyPage>.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  openGraph: { siteName: "waba.cloud", images: ["/brand/logo-color-512.png"] },
};

const THEME_HEAD = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_HEAD }} />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fff" />
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
