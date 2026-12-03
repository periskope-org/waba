import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { COMPANY, DOCS_URL, REPO_URL, SUPPORT_EMAIL } from "@/lib/config";

const COLS = [
  { title: "Product", links: [["Features", "/#features"], ["Pricing", "/#pricing"], ["Status", "/status"]] },
  { title: "Developers", links: [["Docs", DOCS_URL], ["API reference", `${DOCS_URL}/api`], ["GitHub", REPO_URL]] },
  { title: "Company", links: [["Contact", `mailto:${SUPPORT_EMAIL}`], ["Privacy", "/privacy"], ["Terms", "/terms"]] },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1fr_auto_auto_auto] md:gap-16">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted-foreground">The WhatsApp Business API, run by your AI agent.</p>
        </div>
        {COLS.map((c) => (
          <div key={c.title} className="space-y-3 text-sm">
            <p className="font-medium">{c.title}</p>
            <ul className="space-y-2">
              {c.links.map(([label, href]) => (
                <li key={label}>
                  <Link href={href} className="text-muted-foreground transition-colors hover:text-foreground">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto max-w-6xl px-4 pb-10 text-xs text-muted-foreground sm:px-6">
        © {new Date().getFullYear()} {COMPANY} Open source under the AGPL-3.0.
      </div>
    </footer>
  );
}
