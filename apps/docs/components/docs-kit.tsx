import { ArrowRight, Check, ChevronDown, FileText, Info, Lightbulb, CircleCheck, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

const noticeIcons = {
  note: FileText,
  info: Info,
  tip: Lightbulb,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: ShieldAlert,
} satisfies Record<string, LucideIcon>;

const noticeLabels: Record<keyof typeof noticeIcons, string> = {
  note: 'Note',
  info: 'Information',
  tip: 'Tip',
  success: 'Success',
  warning: 'Warning',
  danger: 'Danger',
};

/** Context, a fact, a shortcut, a completed state, or a material risk. Same shell for every meaning. */
export function DocNotice({ children, title, type = 'note' }: { children: ReactNode; title?: string; type?: keyof typeof noticeIcons }) {
  const Icon = noticeIcons[type];
  return (
    <aside aria-label={title ? `${noticeLabels[type]}: ${title}` : noticeLabels[type]} className={`docs-notice docs-notice-${type} not-prose`}>
      <span className="docs-notice-icon" aria-hidden="true">
        <Icon />
      </span>
      <div className="docs-notice-copy">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </aside>
  );
}

/** Three to five required actions, in order. */
export function DocSteps({ children }: { children: ReactNode }) {
  return <ol className="docs-steps not-prose">{children}</ol>;
}

export function DocStep({ children, number, title }: { children: ReactNode; number: number; title: string }) {
  return (
    <li className="docs-step">
      <span className="docs-step-number" aria-hidden="true">
        {number}
      </span>
      <p className="docs-step-title">{title}</p>
      <div className="docs-step-body">{children}</div>
    </li>
  );
}

/** A visible success condition inside a step. */
export function DocCheck({ children }: { children: ReactNode }) {
  return (
    // A span (styled as a block) so it stays valid HTML when MDX puts it inside a paragraph.
    <span className="docs-check">
      <Check aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/** Two or three destinations to choose between. Never for ordinary prose. */
export function DocCardGrid({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 }) {
  return (
    <div className="docs-card-grid not-prose" style={{ '--docs-card-columns': columns } as CSSProperties}>
      {children}
    </div>
  );
}

export function DocCard({ children, href, title, action = 'Open guide' }: { children: ReactNode; href: string; title: string; action?: string }) {
  return (
    <Link className="docs-card" href={href}>
      <strong>{title}</strong>
      <span>{children}</span>
      <span className="docs-card-action">
        {action} <ArrowRight aria-hidden="true" />
      </span>
    </Link>
  );
}

/** Optional question-and-answer detail. Place a Markdown heading before it on long pages. */
export function FaqGroup({ children }: { children: ReactNode }) {
  return <div className="docs-faq not-prose">{children}</div>;
}

export function FaqItem({ children, question }: { children: ReactNode; question: string }) {
  return (
    <details>
      <summary>
        {question}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="docs-faq-answer">{children}</div>
    </details>
  );
}
