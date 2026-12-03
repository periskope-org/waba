"use client";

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
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { mutate } from "@/lib/mutate";
import type { Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Check, LogOut, Menu, Moon, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { useState } from "react";
import { toast } from "sonner";
import { activeSection, isActive, itemsOf, NAV, type NavSection } from "./nav";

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

/** A tooltip card: bold title and one line of description. No arrow, like the rest of the rail. */
function TipCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="right"
          sideOffset={10}
          className="z-50 max-w-64 rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:slide-in-from-left-1 data-closed:animate-out data-closed:fade-out-0"
        >
          <p className="text-sm font-semibold">{title}</p>
          {description && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{description}</p>}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </Tooltip>
  );
}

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

// ─────────────────────────── desktop: rail + section column ───────────────────────────

export function Rail({ me }: { me: Me }) {
  const path = usePathname();
  const current = activeSection(path);
  const userLabel = me.user.name ?? me.user.email;
  return (
    <nav aria-label="Console" className="sticky top-0 z-20 hidden h-svh w-12 shrink-0 flex-col items-center gap-1 border-r bg-sidebar py-2 md:flex">
      <DropdownMenu>
        <TipCard title={me.workspace.name} description={`${ROLE[me.user.role]} · switch workspace`}>
          <DropdownMenuTrigger
            className="mb-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Workspace: ${me.workspace.name}`}
          >
            <WorkspaceAvatar name={me.workspace.name} />
          </DropdownMenuTrigger>
        </TipCard>
        <DropdownMenuContent side="right" align="start" sideOffset={10} className="w-64">
          <WorkspaceMenuItems me={me} />
        </DropdownMenuContent>
      </DropdownMenu>

      {NAV.map((s) => {
        const active = s.key === current.key;
        return (
          <TipCard key={s.key} title={s.label} description={s.description}>
            <Link
              href={s.href}
              aria-label={s.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex size-9 items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-brand-soft text-brand-ink" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <s.icon className="size-5" strokeWidth={1.75} />
            </Link>
          </TipCard>
        );
      })}

      <div className="mt-auto flex flex-col items-center gap-1">
        <TipCard title="Theme" description="Switch between light and dark.">
          <ThemeButton className="size-9 text-muted-foreground [&_svg:not([class*='size-'])]:size-5" />
        </TipCard>
        <DropdownMenu>
          <TipCard title={userLabel} description={me.user.name ? me.user.email : "Account and sign out"}>
            <DropdownMenuTrigger className="mt-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Your account">
              <Avatar className="size-8">
                <AvatarFallback className="text-xs">{initials(userLabel)}</AvatarFallback>
              </Avatar>
            </DropdownMenuTrigger>
          </TipCard>
          <DropdownMenuContent side="right" align="end" sideOffset={10} className="w-60">
            <UserMenuItems me={me} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}

function SectionLinks({ section, path, onNavigate }: { section: NavSection; path: string; onNavigate?: () => void }) {
  return (
    <div className="space-y-5">
      {section.groups!.map((g) => (
        <div key={g.label} className="space-y-1">
          <p className="flex items-center gap-2 px-2 text-xs font-medium text-muted-foreground">
            <g.icon className="size-3.5" />
            {g.label}
          </p>
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const active = isActive(path, i);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-8 items-center rounded-md pr-2 pl-7.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "bg-brand-soft font-medium text-brand-ink" : "text-foreground/80 hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The second column, for sections with more than one page (Insights, Connectors, Settings). */
export function SectionNav() {
  const path = usePathname();
  const s = activeSection(path);
  if (!s.groups) return null;
  return (
    <aside aria-label={s.label} className="sticky top-0 z-10 hidden h-svh w-52 shrink-0 flex-col border-r bg-sidebar md:flex">
      <div className="flex h-14 shrink-0 items-center px-4">
        <h2 className="text-sm font-semibold">{s.label}</h2>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <SectionLinks section={s} path={path} />
      </div>
    </aside>
  );
}

// ─────────────────────────── mobile: top bar + sheet ───────────────────────────

export function MobileBar({ me }: { me: Me }) {
  const path = usePathname();
  const s = activeSection(path);
  const [open, setOpen] = useState(false);
  const page = itemsOf(s).find((i) => isActive(path, i));
  const userLabel = me.user.name ?? me.user.email;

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
            <SheetHeader className="border-b p-3 pr-12">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">Console navigation</SheetDescription>
              <DropdownMenu>
                <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-lg p-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                  <WorkspaceAvatar name={me.workspace.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{me.workspace.name}</span>
                    <span className="block text-xs text-muted-foreground">{ROLE[me.user.role]}</span>
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <WorkspaceMenuItems me={me} />
                </DropdownMenuContent>
              </DropdownMenu>
            </SheetHeader>
            <nav aria-label="Console" className="flex-1 space-y-1 overflow-y-auto p-2">
              {NAV.map((x) => {
                const active = x.key === s.key;
                return (
                  <div key={x.key}>
                    <Link
                      href={x.href}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "flex h-9 items-center gap-3 rounded-md px-2 text-sm",
                        active && !x.groups ? "bg-brand-soft font-medium text-brand-ink" : active ? "font-medium" : "text-foreground/80 hover:bg-accent",
                      )}
                    >
                      <x.icon className={cn("size-4.5", active ? "text-brand-ink" : "text-muted-foreground")} strokeWidth={1.75} />
                      {x.label}
                    </Link>
                    {x.groups && (
                      <ul className="mb-1 space-y-0.5">
                        {itemsOf(x).map((i) => {
                          const on = isActive(path, i);
                          return (
                            <li key={i.href}>
                              <Link
                                href={i.href}
                                onClick={() => setOpen(false)}
                                className={cn(
                                  "flex h-8 items-center rounded-md pr-2 pl-9.5 text-sm",
                                  on ? "bg-brand-soft font-medium text-brand-ink" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                                )}
                              >
                                {i.label}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </nav>
            <div className="flex items-center justify-between gap-2 border-t p-3">
              <DropdownMenu>
                <DropdownMenuTrigger className="flex min-w-0 items-center gap-2 rounded-lg p-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="size-7">
                    <AvatarFallback className="text-xs">{initials(userLabel)}</AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm">{me.user.email}</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-60">
                  <UserMenuItems me={me} />
                </DropdownMenuContent>
              </DropdownMenu>
              <ThemeButton />
            </div>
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
