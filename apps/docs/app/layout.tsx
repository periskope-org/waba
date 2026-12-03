import { RootProvider } from 'fumadocs-ui/provider/next';
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';

import { SITE_URL } from '@/lib/source';

import './global.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'waba.cloud Docs', template: '%s · waba.cloud Docs' },
  description: 'Connect WhatsApp to your AI agent or your code with the free, open-source WhatsApp Cloud API over MCP and HTTP.',
  openGraph: {
    title: 'waba.cloud Docs',
    description: 'The WhatsApp Cloud API for developers and their AI agents, over MCP or HTTP.',
    images: ['/docs/brand/logo-color-512.png'],
    type: 'website',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body className={geist.className}>
        <RootProvider theme={{ enableSystem: true }}>{children}</RootProvider>
      </body>
    </html>
  );
}
