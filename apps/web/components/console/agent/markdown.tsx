"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Markdown for assistant replies: plain prose like a chat app, quiet tables, links open in a new tab. */
const components: Components = {
  p: (p) => <p className="[&:not(:first-child)]:mt-3" {...p} />,
  ul: (p) => <ul className="mt-3 list-disc space-y-1.5 pl-5 marker:text-muted-foreground" {...p} />,
  ol: (p) => <ol className="mt-3 list-decimal space-y-1.5 pl-5 marker:text-muted-foreground" {...p} />,
  li: (p) => <li className="pl-0.5" {...p} />,
  a: ({ href, ...p }) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-info-foreground underline-offset-2 hover:underline" {...p} />,
  strong: (p) => <strong className="font-semibold" {...p} />,
  code: (p) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8em]" {...p} />,
  pre: (p) => <pre className="mt-2 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs [&_code]:bg-transparent [&_code]:p-0" {...p} />,
  h1: (p) => <p className="mt-4 font-semibold first:mt-0" {...p} />,
  h2: (p) => <p className="mt-4 font-semibold first:mt-0" {...p} />,
  h3: (p) => <p className="mt-4 font-semibold first:mt-0" {...p} />,
  table: (p) => (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-[13px]" {...p} />
    </div>
  ),
  th: (p) => <th className="border-b border-foreground/15 py-2 pr-3 text-left font-semibold" {...p} />,
  td: (p) => <td className="border-b py-2 pr-3 align-top" {...p} />,
  blockquote: (p) => <blockquote className="mt-2 border-l-2 pl-3 text-muted-foreground" {...p} />,
};

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
      {text}
    </ReactMarkdown>
  );
}
