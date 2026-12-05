"use client";

/**
 * Code: a block with a header (label or language tabs, copy) and line numbers, and inline code. The highlighter
 * is deliberately small: keywords, strings, numbers, comments and JSON keys, in four quiet colours.
 */
import { Check, Copy } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

const KEYWORDS = /\b(import|from|const|let|await|async|new|return|export|function|if|else|true|false|null|curl|POST|GET)\b/;
const TOKEN = /("(?:[^"\\]|\\.)*"(?=\s*:))|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|((?:^|(?<=\s))\/\/.*$|^\s*#.*$)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]+\b)/gm;

function highlight(line: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    const i = m.index!;
    if (i > last) out.push(line.slice(last, i));
    const [t, key, str, comment, num, word] = m;
    const cls = key ? "text-[var(--ds-code-key)]" : str ? "text-[var(--ds-code-string)]" : comment ? "text-ink-4 italic" : num ? "text-[var(--ds-code-number)]" : word && KEYWORDS.test(word) ? "text-[var(--ds-code-keyword)]" : null;
    out.push(cls ? <span key={i} className={cls}>{t}</span> : t);
    last = i + t.length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

/** Copy with a short hold on the check mark (the "hitstop": the moment of success is felt before it resets). */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {}
      }}
      className={cn("inline-flex size-7 items-center justify-center rounded-[7px] text-ink-3 transition-colors duration-120 ease-snappy hover:bg-surface-3 hover:text-ink active:scale-[0.94]", className)}
    >
      <span className="relative size-3.5">
        <Copy className={cn("absolute inset-0 size-3.5 transition-[opacity,transform] duration-150 ease-snappy", done ? "scale-75 opacity-0" : "scale-100 opacity-100")} />
        <Check className={cn("absolute inset-0 size-3.5 text-ok transition-[opacity,transform] duration-150 ease-snappy", done ? "scale-100 opacity-100" : "scale-75 opacity-0")} />
      </span>
    </button>
  );
}

export type CodeTab = { label: string; code: string };

export function CodeBlock({ tabs, title, numbered = true, className, maxHeight }: { tabs: CodeTab[]; title?: string; numbered?: boolean; className?: string; maxHeight?: number }) {
  const [i, setI] = React.useState(0);
  const code = tabs[i]!.code;
  const lines = code.split("\n");
  return (
    <div className={cn("min-w-0 overflow-hidden rounded-card border border-line bg-surface", className)}>
      <div className="flex h-10 items-center gap-1 border-b border-line pr-1.5 pl-3">
        {title && <span className="mr-2 text-small text-ink-2">{title}</span>}
        {tabs.length > 1 ? (
          <div className="flex gap-0.5" role="tablist">
            {tabs.map((t, j) => (
              <button
                key={t.label}
                role="tab"
                aria-selected={j === i}
                onClick={() => setI(j)}
                className={cn("h-7 rounded-[7px] px-2 text-small transition-colors duration-120 ease-snappy", j === i ? "bg-surface-3 text-ink" : "text-ink-3 hover:text-ink")}
              >
                {t.label}
              </button>
            ))}
          </div>
        ) : (
          !title && <span className="text-small text-ink-3">{tabs[0]!.label}</span>
        )}
        <CopyButton text={code} className="ml-auto" />
      </div>
      <pre className="overflow-auto py-3 font-mono text-code" style={maxHeight ? { maxHeight } : undefined}>
        <code className="grid">
          {lines.map((l, n) => (
            <span key={n} className="flex pr-4">
              {numbered && <span className="w-10 shrink-0 pr-3 text-right text-ink-4 select-none tabular-nums">{n + 1}</span>}
              <span className={cn("whitespace-pre text-ink-2", !numbered && "pl-4")}>{highlight(l)}</span>
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
