import type { MetadataRoute } from 'next';

import { SITE_URL, source } from '@/lib/source';

export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages().map((page) => ({ url: new URL(page.url, SITE_URL).toString() }));
}
