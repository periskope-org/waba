"use client";

import { Mark } from "@/components/brand/logo";
import { AgentToggle } from "@/components/console/agent/agent-panel";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { mutate } from "@/lib/mutate";
import type { Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Check, ChevronDown, LogOut, Menu, Moon, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { activeSection, isActive, itemsOf, NAV, type NavItem } from "./nav";

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;
const ROLE_LINE = { owner: "You own this workspace", admin: "You’re an admin", member: "You’re a member" } as const;

const initials = (s: string) =>
  s
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "W";

// ─────────────────────────── shared pieces ───────────────────────────

function useWorkspaceActions() {
  const router = useRouter();
  const switchTo = async (id: string) => {
    try {
      await mutate("POST", "/switch", { workspace_id: id });
      router.push("/app");
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const logout = async () => {
    await mutate("POST", "/logout").catch(() => {});
    location.assign("/");
  };
  return { switchTo, logout };
}

function WorkspaceAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground", className)}>
      {initials(name)}
    </span>
  );
}

function WorkspaceMenuItems({ me }: { me: Me }) {
  const { switchTo } = useWorkspaceActions();
  return (
    <>
      <DropdownMenuLabel className="space-y-0.5">
        <p className="truncate text-sm font-medium text-foreground">{me.workspace.name}</p>
        <p className="text-xs font-normal text-muted-foreground">{ROLE_LINE[me.user.role]}</p>
      </DropdownMenuLabel>
      {/* One workspace per person; the list only appears for someone invited into a second one. */}
      {me.workspaces.length > 1 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Switch workspace</DropdownMenuLabel>
          {me.workspaces.map((w) => (
            <DropdownMenuItem key={w.id} onSelect={() => w.id !== me.workspace.id && switchTo(w.id)}>
              <WorkspaceAvatar name={w.name} className="size-5 rounded text-[10px]" />
              <span className="flex-1 truncate">{w.name}</span>
              <span className="text-xs text-muted-foreground">{ROLE[w.role]}</span>
              {w.id === me.workspace.id && <Check className="size-4" />}
            </DropdownMenuItem>
          ))}
        </>
      )}
    </>
  );
}

function UserMenuItems({ me }: { me: Me }) {
  const { logout } = useWorkspaceActions();
  return (
    <>
      <DropdownMenuLabel className="space-y-0.5">
        {me.user.name && <p className="truncate text-sm font-medium text-foreground">{me.user.name}</p>}
        <p className="truncate text-xs font-normal text-muted-foreground">{me.user.email}</p>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <Link href="/app/account">
          <User />
          Account
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={logout}>
        <LogOut />
        Sign out
      </DropdownMenuItem>
    </>
  );
}

/** Sun in dark mode, moon in light. Both render and CSS picks, so server and client markup match. */
function ThemeButton({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size={withLabel ? "sm" : "icon"}
      className={className}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label="Toggle dark mode"
    >
      <Sun className="hidden dark:block" />
      <Moon className="dark:hidden" />
      {withLabel && (
        <>
          <span className="hidden dark:inline">Light mode</span>
          <span className="dark:hidden">Dark mode</span>
        </>
      )}
    </Button>
  );
}

// ─────────────────────────── the sidebar: always open, sections with their pages below ───────────────────────────

/** Home, Broadcasts and Templates at the top; then Insights, Connectors and Settings as headings with their pages under them. */
function NavLinks({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const link = (i: { href: string; label: string; icon: NavItem["icon"]; exact?: boolean; also?: string[] }) => {
    const active = isActive(path, i as NavItem);
    return (
      <li key={i.href}>
        <Link
          href={i.href}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active
              ? "bg-background text-foreground shadow-card"
              : "text-secondary-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.05]",
          )}
        >
          <i.icon className={cn("size-[17px] shrink-0", active ? "text-brand-ink" : "text-subtle")} strokeWidth={1.75} />
          {i.label}
        </Link>
      </li>
    );
  };
  return (
    <div className="space-y-5">
      <ul className="space-y-0.5">{NAV.filter((s) => !s.groups).map(link)}</ul>
      {NAV.filter((s) => s.groups).map((s) => (
        <div key={s.key} className="space-y-1">
          <p className="px-2.5 pb-0.5 text-[11px] font-semibold tracking-[0.08em] text-subtle uppercase">{s.label}</p>
          <ul className="space-y-0.5">{itemsOf(s).map(link)}</ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Top left: the logo and the workspace's name, or "waba.cloud" while it still has the automatic name from a
 * personal email signup (gmail.com and the like). One workspace per person, so it's a label, not a menu; the
 * menu only appears for someone who also belongs to another workspace.
 */
function WorkspaceSwitcher({ me }: { me: Me }) {
  const label = me.workspace.personal ? "waba.cloud" : me.workspace.name;
  const name = <span className="min-w-0 truncate text-[15px] font-semibold tracking-tight">{label}</span>;
  if (me.workspaces.length <= 1)
    return (
      <Link href="/app" className="flex max-w-full items-center gap-2 rounded-lg p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring" title={label}>
        <Mark className="size-7" />
        {name}
      </Link>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={label}
        className="flex max-w-full items-center gap-2 rounded-lg p-1.5 text-left outline-none hover:bg-black/[0.04] dark:hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Mark className="size-7" />
        {name}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <WorkspaceMenuItems me={me} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserFooter({ me }: { me: Me }) {
  const userLabel = me.user.name ?? me.user.email;
  return (
    <div className="flex items-center gap-1 p-2">
      <DropdownMenu>
        <DropdownMenuTrigger className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar className="size-7">
            <AvatarFallback className="text-xs">{initials(userLabel)}</AvatarFallback>
          </Avatar>
          <span className="truncate text-sm">{userLabel}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          <UserMenuItems me={me} />
        </DropdownMenuContent>
      </DropdownMenu>
      <ThemeButton className="text-muted-foreground" />
    </div>
  );
}

export function Sidebar({ me }: { me: Me }) {
  const path = usePathname();
  return (
    <aside aria-label="Console" className="sticky top-0 z-20 hidden h-svh w-60 shrink-0 flex-col md:flex">
      <div className="p-2">
        <WorkspaceSwitcher me={me} />
      </div>
      <nav aria-label="Console" className="flex-1 overflow-y-auto px-2 pt-2 pb-4">
        <NavLinks path={path} />
      </nav>
      <UserFooter me={me} />
    </aside>
  );
}

// ─────────────────────────── mobile: top bar + sheet ───────────────────────────

export function MobileBar({ me }: { me: Me }) {
  const path = usePathname();
  const s = activeSection(path);
  const [open, setOpen] = useState(false);
  const page = itemsOf(s).find((i) => isActive(path, i));

  return (
    <div className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80 md:hidden">
      <div className="flex h-14 items-center gap-2 px-4">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="-ml-2" aria-label="Open menu">
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 gap-0 p-0">
            <SheetHeader className="border-b p-2 pr-12">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">Console navigation</SheetDescription>
              <WorkspaceSwitcher me={me} />
            </SheetHeader>
            <nav aria-label="Console" className="flex-1 overflow-y-auto p-2">
              <NavLinks path={path} onNavigate={() => setOpen(false)} />
            </nav>
            <UserFooter me={me} />
          </SheetContent>
        </Sheet>
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          {s.label}
          {page && <span className="text-muted-foreground"> / {page.label}</span>}
        </p>
        <AgentToggle />
      </div>
      {s.groups && (
        <nav aria-label={s.label} className="flex gap-1 overflow-x-auto px-4 pb-2">
          {itemsOf(s).map((i) => {
            const on = isActive(path, i);
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1 text-sm",
                  on ? "bg-brand-soft font-medium text-brand-ink" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {i.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
