import { DocsLayout } from 'fumadocs-ui/layouts/docs';

import { BrandMark } from '@/components/brand';
import { CONSOLE_URL, REPO_URL, source } from '@/lib/source';

export default function DocumentationLayout({ children }: { children: React.ReactNode }) {
  return (
    <DocsLayout
      tree={source.getPageTree()}
      nav={{ title: <BrandMark />, url: '/' }}
      githubUrl={REPO_URL}
      links={[{ text: 'Console', url: CONSOLE_URL, external: true }]}
      sidebar={{ defaultOpenLevel: 0, collapsible: false }}
    >
      {children}
    </DocsLayout>
  );
}
