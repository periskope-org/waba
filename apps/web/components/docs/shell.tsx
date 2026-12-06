/**
 * The docs layout (after Linear's docs): sidebar on the left with the brand, a filter and the sections; a slim
 * top bar with breadcrumbs, Copy page, the theme and Open console; the page; "On this page" on the right.
 */
import {
  Activity,
  BookOpen,
  Bot,
  Braces,
  Building2,
  Ellipsis,
  FileText,
  Gauge,
  GitBranch,
  HeartPulse,
  History,
  House,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  MessageSquare,
  MessageSquareReply,
  Phone,
  RotateCcw,
  Rocket,
  ShieldCheck,
  Type,
  Users,
  Webhook,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { SidebarNav, ThemeSwitch } from "@/components/ds/interactive";
import { Crumbs, SidebarShell, type NavSection } from "@/components/ds/nav";
import { Button } from "@/components/ds/primitives";
import { toolAnchor, type Reference } from "@/lib/docs";
import { cn } from "@/lib/utils";
import { CopyPage, MobileNav, PageToc } from "./client";

const COOKBOOK_ICON: Record<string, React.ReactNode> = {
  campaigns: <Megaphone />,
  templates: <FileText />,
  formatting: <Type />,
  "number-health": <HeartPulse />,
  replies: <MessageSquareReply />,
  reengage: <RotateCcw />,
};
export const cookbookIcon = (name: string) => COOKBOOK_ICON[name] ?? <BookOpen />;

const GROUP_ICON: Record<string, React.ReactNode> = {
  "workspace-console-and-api-keys": <Building2 />,
  team: <Users />,
  "setup-and-onboarding": <Rocket />,
  "whatsapp-accounts-and-numbers": <Phone />,
  templates: <FileText />,
  "messages-and-media": <MessageSquare />,
  "contacts-consent-and-do-not-contact": <ShieldCheck />,
  broadcasts: <Megaphone />,
  quality: <Gauge />,
  "events-and-webhooks": <Webhook />,
};
export const groupIcon = (slug: string) => GROUP_ICON[slug] ?? <Ellipsis />;

function sections(ref: Reference, path: string): NavSection[] {
  return [
    {
      title: "Get started",
      items: [
        { href: "/docs", label: "Overview", icon: <House /> },
        { href: "/setup", label: "Set up with your AI", icon: <Bot /> },
      ],
    },
    {
      title: "Cookbook",
      items: [{ href: "/cookbook", label: "All cookbooks", icon: <BookOpen /> }, ...ref.cookbooks.map((c) => ({ href: `/cookbook/${c.name}`, label: c.label, icon: cookbookIcon(c.name) }))],
    },
    {
      title: "API reference",
      items: [
        { href: "/docs/api", label: "Introduction", icon: <Braces /> },
        ...ref.groups.map((g) => {
          const href = `/docs/api/${g.slug}`;
          return { href, label: g.name, icon: groupIcon(g.slug), children: path === href ? g.tools.map((t) => ({ href: `${href}#${toolAnchor(t.name)}`, label: t.name })) : undefined };
        }),
      ],
    },
  ];
}

const FOOTER = [
  { href: "/changelog", label: "Changelog", icon: <History /> },
  { href: "/status", label: "Status", icon: <Activity /> },
  { href: "/app", label: "Console", icon: <LayoutDashboard /> },
  { href: "https://github.com/periskope-org/waba", label: "GitHub", icon: <GitBranch /> },
  { href: "mailto:support@waba.cloud", label: "Support", icon: <LifeBuoy /> },
];

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-ui font-semibold tracking-[-0.01em] text-ink">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/mark.png" alt="" width={22} height={22} className="rounded-[6px]" />
      waba.cloud
      <span className="h-4 w-px bg-line-strong" />
      <span className="font-medium text-ink-2">Docs</span>
    </Link>
  );
}

export type DocsPageProps = {
  data: Reference;
  /** This page's path, for the sidebar. */
  path: string;
  /** Its markdown twin, for Copy page and Markdown. */
  mdPath: string;
  crumbs: { href?: string; label: string }[];
  toc?: { id: string; label: string; depth?: 1 | 2 }[];
  /** Wider content for pages with code beside text (API groups). */
  wide?: boolean;
  children: React.ReactNode;
};

export function DocsShell({ data, path, mdPath, crumbs, toc = [], wide, children }: DocsPageProps) {
  const nav = <SidebarShell brand={<Brand />} nav={<SidebarNav sections={sections(data, path)} current={path} />} footer={FOOTER} />;
  return (
    <div className="lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line lg:block">{nav}</aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-background/85 px-3 backdrop-blur-md sm:px-5">
          <MobileNav label="Docs navigation">{nav}</MobileNav>
          <div className="min-w-0 flex-1 truncate">
            <Crumbs items={crumbs} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="hidden sm:contents">
              <CopyPage mdPath={mdPath} />
            </span>
            <ThemeSwitch />
            <Button variant="secondary" size="sm" shape="pill" asChild className="ml-1">
              <Link href="/app">Open console</Link>
            </Button>
          </div>
        </header>
        <div className={cn("mx-auto flex gap-12 px-5 pt-10 pb-24 sm:px-8 lg:pt-14", wide ? "max-w-[1240px]" : "max-w-[1080px]")}>
          <main className={cn("min-w-0 flex-1", !wide && "max-w-[720px]")}>{children}</main>
          {toc.length > 0 && (
            <aside className={cn("sticky top-24 hidden max-h-[calc(100dvh-8rem)] w-52 shrink-0 self-start overflow-y-auto", wide ? "2xl:block" : "xl:block")}>
              <PageToc items={toc} />
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

/** Title, lead, and the Markdown link, at the top of every docs page. */
export function PageHeader({ title, lead, eyebrow, mdPath }: { title: string; lead?: React.ReactNode; eyebrow?: string; mdPath?: string }) {
  return (
    <div className="mb-10">
      {eyebrow && <p className="mb-2 text-eyebrow text-ink-3">{eyebrow}</p>}
      <h1 className="text-title-1 text-ink">{title}</h1>
      {lead && <p className="mt-3 text-lead text-ink-2">{lead}</p>}
      {mdPath && (
        <a href={mdPath} className="mt-4 inline-flex text-small text-ink-3 transition-colors hover:text-ink">
          View as Markdown
        </a>
      )}
    </div>
  );
}
