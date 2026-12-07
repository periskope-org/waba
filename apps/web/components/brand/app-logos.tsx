/** AI app logos (static SVG markup), shown next to "Open in …" buttons. */
import { LOGOS } from "@/lib/site/logos";

export type AppLogo = keyof typeof LOGOS;

export function AppLogo({ name, className = "size-4" }: { name: AppLogo; className?: string }) {
  return <span className={`inline-flex shrink-0 [&>svg]:size-full ${className}`} dangerouslySetInnerHTML={{ __html: LOGOS[name] }} />;
}
