/**
 * Our docs markdown (from the API server) as design-system components: headings with anchors, prose, lists,
 * tables, code blocks and callouts. It handles the small subset we write, not all of CommonMark.
 */
import Link from "next/link";
import * as React from "react";
import { Callout } from "@/components/ds/cards";
import { CodeBlock } from "@/components/ds/code";

export const slug = (s: string) => s.toLowerCase().replace(/[`*]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const SITE = /^https?:\/\/(?:localhost:3000|waba\.cloud)(\/.*)?$/;

/** Inline markdown: `code`, **bold**, [links](…). Links to our own site stay in the app. */
export function Inline({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index!;
    if (i > last) out.push(text.slice(last, i));
    if (m[1] !== undefined) out.push(<code key={i} className="rounded-tag bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em] text-ink">{m[1]}</code>);
    else if (m[5] !== undefined) out.push(<em key={i} className="italic"><Inline text={m[5]} /></em>);
    else if (m[2] !== undefined) out.push(<strong key={i} className="font-semibold text-ink"><Inline text={m[2]} /></strong>);
    else {
      const href = m[4]!.replace(/\.md(#|$)/, "$1");
      const local = SITE.exec(href)?.[1] ?? (href.startsWith("/") || href.startsWith("#") ? href : null);
      const cls = "font-medium text-ink underline decoration-line-strong underline-offset-[3px] transition-colors hover:decoration-ink";
      out.push(
        local !== null ? (
          <Link key={i} href={local || "/"} className={cls}>
            <Inline text={m[3]!} />
          </Link>
        ) : (
          <a key={i} href={href} className={cls} target={href.startsWith("http") ? "_blank" : undefined} rel="noopener">
            <Inline text={m[3]!} />
          </a>
        ),
      );
    }
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

const label = (code: string) => (/^curl /.test(code) ? "cURL" : /^[A-Z][\w-]+: /.test(code) ? "Header" : /^\s*[{[]/.test(code) ? "JSON" : "Example");

export type Heading = { id: string; label: string; depth: 1 | 2 };

/** Headings (## and ###) of a markdown body, for "On this page". */
export function headings(md: string): Heading[] {
  return [...md.matchAll(/^(##|###) (.+)$/gm)].map((m) => ({ id: slug(m[2]!), label: m[2]!.replace(/[`*]/g, ""), depth: m[1] === "##" ? 1 : 2 }));
}

/** Splits "# Title\n\nLead\n\nrest" so the title and lead go in the page header. */
export function splitTitle(md: string) {
  const m = /^# (.+)\n+((?:(?!#|```|- |\d+\. |\||> ).+\n?)+)?/.exec(md.trimStart());
  if (!m) return { title: "", lead: "", body: md };
  return { title: m[1]!, lead: (m[2] ?? "").trim().replace(/\n/g, " "), body: md.trimStart().slice(m[0].length) };
}

export function Markdown({ md }: { md: string }) {
  const lines = md.split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) buf.push(lines[i++]!);
      i++;
      const code = buf.join("\n");
      out.push(<CodeBlock key={k++} tabs={[{ label: label(code), code }]} numbered={buf.length > 3} className="my-5" />);
      continue;
    }
    const h = /^(#{2,3}) (.*)$/.exec(line);
    if (h) {
      const id = slug(h[2]!);
      const H = h[1] === "##" ? "h2" : "h3";
      out.push(
        <H key={k++} id={id} className={H === "h2" ? "group mt-12 mb-3 scroll-mt-20 text-title-3 text-ink first:mt-0" : "group mt-8 mb-2 scroll-mt-20 text-title-4 text-ink"}>
          <a href={`#${id}`} className="relative">
            <Inline text={h[2]!} />
            <span className="absolute top-0 -left-5 text-ink-4 opacity-0 transition-opacity duration-150 group-hover:opacity-100">#</span>
          </a>
        </H>,
      );
      i++;
      continue;
    }
    if (line.startsWith("> ")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i]!.startsWith("> ")) buf.push(lines[i++]!.slice(2));
      out.push(
        <div key={k++} className="my-5">
          <Callout kind={/warn|careful|never|don't/i.test(buf[0] ?? "") ? "warning" : "note"}>
            <Inline text={buf.join(" ")} />
          </Callout>
        </div>,
      );
      continue;
    }
    if (line.startsWith("|") && /^\|[\s:|-]+\|$/.test(lines[i + 1] ?? "")) {
      const cells = (l: string) => l.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) rows.push(cells(lines[i++]!));
      out.push(
        <div key={k++} className="my-5 overflow-x-auto rounded-card border border-line">
          <table className="w-full border-collapse text-ui">
            <thead>
              <tr className="bg-surface">
                {head.map((c, j) => (
                  <th key={j} className="border-b border-line px-4 py-2.5 text-left font-medium text-ink">
                    <Inline text={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n} className="border-b border-line last:border-0">
                  {r.map((c, j) => (
                    <td key={j} className="px-4 py-2.5 align-top text-ink-2">
                      <Inline text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const li = /^(\d+\.|-) (.*)$/.exec(line);
    if (li) {
      const ordered = li[1] !== "-";
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(\d+\.|-) (.*)$/.exec(lines[i]!);
        if (!m || (m[1] !== "-") !== ordered) break;
        items.push(m[2]!);
        i++;
      }
      const L = ordered ? "ol" : "ul";
      out.push(
        <L key={k++} className={ordered ? "my-4 list-decimal space-y-2 pl-6 marker:text-ink-3" : "my-4 list-disc space-y-2 pl-5 marker:text-ink-4"}>
          {items.map((t, n) => (
            <li key={n} className="pl-1 text-body text-ink-2">
              <Inline text={t} />
            </li>
          ))}
        </L>,
      );
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,3} |```|\d+\. |- |> |\|)/.test(lines[i]!)) para.push(lines[i++]!);
    out.push(
      <p key={k++} className="my-4 text-body text-ink-2">
        <Inline text={para.join(" ")} />
      </p>,
    );
  }
  return <>{out}</>;
}
