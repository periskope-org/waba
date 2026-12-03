"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Compact markdown for assistant replies: small type, tight spacing, links open in a new tab. */
const components: Components = {
  p: (p) => <p className="leading-relaxed [&:not(:first-child)]:mt-2" {...p} />,
  ul: (p) => <ul className="mt-2 list-disc space-y-1 pl-5" {...p} />,
  ol: (p) => <ol className="mt-2 list-decimal space-y-1 pl-5" {...p} />,
  li: (p) => <li className="leading-relaxed" {...p} />,
  a: ({ href, ...p }) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2" {...p} />,
  strong: (p) => <strong className="font-medium" {...p} />,
  code: (p) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8em]" {...p} />,
  pre: (p) => <pre className="mt-2 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs [&_code]:bg-transparent [&_code]:p-0" {...p} />,
  h1: (p) => <p className="mt-3 font-medium first:mt-0" {...p} />,
  h2: (p) => <p className="mt-3 font-medium first:mt-0" {...p} />,
  h3: (p) => <p className="mt-3 font-medium first:mt-0" {...p} />,
  table: (p) => (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full border-collapse text-xs" {...p} />
    </div>
  ),
  th: (p) => <th className="border-b px-2 py-1 text-left font-medium" {...p} />,
  td: (p) => <td className="border-b px-2 py-1 align-top" {...p} />,
  blockquote: (p) => <blockquote className="mt-2 border-l-2 pl-3 text-muted-foreground" {...p} />,
};

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
      {text}
    </ReactMarkdown>
  );
}
