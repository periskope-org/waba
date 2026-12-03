import Image from 'next/image';

import { REPO_URL } from '@/lib/source';

export function BrandMark() {
  return (
    <span className="docs-brand">
      <Image src="/docs/brand/mark.png" width={24} height={24} alt="" priority />
      waba.cloud
      <span className="docs-brand-label">Docs</span>
    </span>
  );
}

export function DocsSiteFooter() {
  return (
    <footer className="docs-site-footer">
      <nav aria-label="Legal and support">
        <a href="https://waba.cloud/privacy">Privacy</a>
        <a href="https://waba.cloud/terms">Terms</a>
        <a href="https://waba.cloud/status">Status</a>
        <a href="mailto:support@waba.cloud">Support</a>
        <a href={REPO_URL}>GitHub</a>
      </nav>
      <p>© {new Date().getFullYear()} Hashlabs Holdings Inc. Not affiliated with Meta.</p>
    </footer>
  );
}
