import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Renders server-owned markdown (privacy, terms) with the site's type scale. */
export function Prose({ markdown }: { markdown: string }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 [&_a]:underline [&_a]:underline-offset-4 [&_h1]:mb-6 [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:my-1 [&_p]:my-4 [&_p]:leading-7 [&_p]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:text-muted-foreground">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
    </div>
  );
}
