/**
 * Navigation parts (DESIGN-SYSTEM.md › Navigation): the sidebar, top tabs, "On this page", breadcrumbs.
 * The current item is shown by ink and a filled surface, never by colour.
 */
import Link from "next/link";
import * as React from "react";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string; icon?: React.ReactNode; children?: NavItem[] };
export type NavSection = { title?: string; items: NavItem[] };

export function SideNav({ sections, current, className }: { sections: NavSection[]; current: string; className?: string }) {
  return (
    <nav className={cn("space-y-6 text-ui", className)}>
      {sections.map((s, i) => (
        <div key={s.title ?? i}>
          {s.title && <p className="mb-1.5 px-2 text-caption font-medium text-ink-3">{s.title}</p>}
          <ul className="space-y-0.5">
            {s.items.map((it) => (
              <SideNavItem key={it.href} item={it} current={current} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SideNavItem({ item, current }: { item: NavItem; current: string }) {
  const on = item.href === current;
  const open = on || item.children?.some((c) => c.href === current);
  return (
    <li>
      <Link
        href={item.href}
        aria-current={on ? "page" : undefined}
        className={cn(
          "flex h-7 items-center gap-2.5 rounded-[7px] px-2 transition-colors duration-120 ease-snappy [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:transition-colors",
          on ? "bg-surface-3 font-medium text-ink [&_svg]:text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink [&_svg]:text-ink-3 hover:[&_svg]:text-ink-2",
        )}
      >
        {item.icon}
        <span className="truncate">{item.label}</span>
      </Link>
      {open && item.children && (
        <ul className="my-1 ml-[15px] space-y-0.5 border-l border-line pl-2.5">
          {item.children.map((c) => (
            <li key={c.href}>
              <Link href={c.href} className={cn("block rounded-[6px] px-2 py-1 text-small transition-colors duration-120", c.href === current ? "font-medium text-ink" : "text-ink-3 hover:text-ink")}>
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Section tabs under the top bar (OpenAI's Overview · Models · …): ink underline on the current one. */
export function TopTabs({ items, current }: { items: { href: string; label: string }[]; current: string }) {
  return (
    <div className="flex gap-6 overflow-x-auto border-b border-line text-ui [scrollbar-width:none]">
      {items.map((t) => (
        <Link key={t.href} href={t.href} className={cn("relative py-3 whitespace-nowrap transition-colors duration-120", t.href === current ? "text-ink" : "text-ink-3 hover:text-ink")}>
          {t.label}
          {t.href === current && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-ink" />}
        </Link>
      ))}
    </div>
  );
}

export function Toc({ items, current }: { items: { id: string; label: string; depth?: 1 | 2 }[]; current?: string }) {
  return (
    <nav className="text-small">
      <p className="mb-2 font-medium text-ink">On this page</p>
      <ul className="border-l border-line">
        {items.map((t) => (
          <li key={t.id}>
            <a href={`#${t.id}`} className={cn("-ml-px block border-l py-1 transition-colors duration-120", t.depth === 2 ? "pl-6" : "pl-3", t.id === current ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink")}>
              {t.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Crumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav className="flex min-w-0 items-center gap-1.5 overflow-hidden text-small whitespace-nowrap text-ink-3">
      {items.map((c, i) => (
        <React.Fragment key={c.label}>
          {i > 0 && <span className="text-ink-4">/</span>}
          {c.href ? (
            <Link href={c.href} className="shrink-0 hover:text-ink max-sm:[&:not(:last-of-type)]:hidden">
              {c.label}
            </Link>
          ) : (
            <span className="truncate text-ink">{c.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

/**
 * The left column (Linear docs): brand row on top, the nav in a scrolling middle that fades at its edges, and a
 * few links pinned at the bottom. `nav` is usually a SidebarNav (filterable, follows the page).
 */
export function SidebarShell({ brand, nav, footer, className }: { brand: React.ReactNode; nav: React.ReactNode; footer?: { href: string; label: string; icon: React.ReactNode }[]; className?: string }) {
  return (
    <div className={cn("flex h-full flex-col", className)}>
      <div className="flex h-14 shrink-0 items-center px-4">{brand}</div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6 [mask-image:linear-gradient(to_bottom,transparent,black_12px,black_calc(100%-24px),transparent)]">{nav}</div>
      {footer && (
        <ul className="shrink-0 space-y-0.5 border-t border-line p-2 text-ui">
          {footer.map((f) => (
            <li key={f.href}>
              <a href={f.href} className="flex h-7 items-center gap-2.5 rounded-[7px] px-2 text-ink-2 transition-colors duration-120 hover:bg-surface-2 hover:text-ink [&_svg]:size-4 [&_svg]:text-ink-3">
                {f.icon}
                {f.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
