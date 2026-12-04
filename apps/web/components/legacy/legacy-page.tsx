/**
 * Renders a document from the ported site builders (lib/site). Its <body> (markup, <style> and <script>
 * included) is emitted as-is, so the page looks and behaves exactly as it did when the server rendered
 * it; the browser runs the inline scripts while parsing, and React never re-renders that HTML.
 * <title>, the description and alternate links are lifted into <head>.
 */
const attr = (tag: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function LegacyPage({ doc }: { doc: string }) {
  const head = /<head>([\s\S]*?)<\/head>/.exec(doc)?.[1] ?? "";
  const body = /<body>([\s\S]*)<\/body>/.exec(doc)?.[1] ?? "";
  const title = /<title>([\s\S]*?)<\/title>/.exec(head)?.[1];
  const description = /<meta name="description" content="([^"]*)">/.exec(head)?.[1];
  const links = [...head.matchAll(/<link rel="(alternate|preload)"[^>]*>/g)].map((m) => m[0]);
  const refresh = /<meta http-equiv="refresh" content="([^"]*)">/.exec(head)?.[1];
  // Styles from <head> go first in the body, so they apply before the markup paints.
  const styles = [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("");
  return (
    <>
      {title && <title>{unesc(title)}</title>}
      {description && <meta name="description" content={unesc(description)} />}
      {refresh && <meta httpEquiv="refresh" content={refresh} />}
      {links.map((l) => {
        const rel = attr(l, "rel")!;
        return rel === "preload" ? (
          <link key={l} rel="preload" href={attr(l, "href")} as={attr(l, "as") as "fetch"} crossOrigin="anonymous" />
        ) : (
          <link key={l} rel="alternate" type={attr(l, "type")} href={attr(l, "href")} />
        );
      })}
      {/* The page's own scripts change this HTML as it loads (theme, counters, status), so React's check
          against the server HTML is skipped here; React never re-renders it. */}
      <div style={{ display: "contents" }} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: styles + body }} />
    </>
  );
}
