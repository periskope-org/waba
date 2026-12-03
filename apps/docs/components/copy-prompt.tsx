'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Exact text a reader can paste: a prompt for their AI, a URL or a command. */
export function CopyPrompt({ label = 'Try this', text, code = false }: { label?: string; text: string; code?: boolean }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <figure className="docs-copy not-prose">
      <figcaption>
        <span>{label}</span>
        <button type="button" onClick={copy} aria-label={copied ? 'Copied' : `Copy: ${label}`} aria-live="polite" data-copied={copied ? '' : undefined}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </figcaption>
      <p className={code ? 'docs-copy-code' : undefined}>{text}</p>
    </figure>
  );
}
