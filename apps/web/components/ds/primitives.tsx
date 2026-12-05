/**
 * The design system's small parts (DESIGN-SYSTEM.md › Components): buttons, badges, status, keys, inputs,
 * icon tiles. Use them inside a `.ds` root. Every size, colour and motion value comes from the tokens.
 */
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Buttons. `primary` (ink) is the default action; `brand` (green) is reserved for the one conversion action on
 * a marketing page; `secondary` sits beside primary; `ghost` for toolbars; `danger` only inside a confirm.
 * Press feedback is a 0.97 scale in 120ms; colour changes in 120ms; no other motion.
 */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium select-none outline-none transition-[background-color,color,border-color,transform,box-shadow] duration-120 ease-snappy active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-brand-ink/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-ink text-background hover:bg-ink/85",
        brand: "bg-brand-ink text-white hover:bg-brand-ink/90 dark:text-[#04140a]",
        secondary: "border border-line-strong bg-background text-ink hover:border-ink-4/60 hover:bg-surface-2",
        ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
        danger: "bg-bad text-white hover:bg-bad/90",
        link: "h-auto px-0 text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink active:scale-100",
      },
      size: {
        sm: "h-7 px-2.5 text-small",
        md: "h-8 px-3 text-ui",
        lg: "h-10 px-4 text-ui",
        icon: "size-8",
        "icon-sm": "size-7",
      },
      shape: { default: "", pill: "rounded-full" },
    },
    defaultVariants: { variant: "primary", size: "md", shape: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  shape,
  asChild,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="ds-button" className={cn(buttonVariants({ variant, size, shape }), className)} {...props} />;
}

/** A neutral label: a tool scope, a topic, a plan. Never coloured; status has StatusBadge. */
export function Badge({ className, variant = "soft", ...props }: React.ComponentProps<"span"> & { variant?: "soft" | "outline" | "mono" }) {
  return (
    <span
      className={cn(
        "inline-flex h-5.5 items-center gap-1 rounded-tag px-1.5 text-caption font-medium whitespace-nowrap",
        variant === "soft" && "bg-surface-2 text-ink-2",
        variant === "outline" && "border border-line-strong text-ink-2",
        variant === "mono" && "bg-surface-2 font-mono text-[11.5px] text-ink-2",
        className,
      )}
      {...props}
    />
  );
}

export type Status = "ok" | "warn" | "bad" | "info" | "neutral" | "live";

const DOT: Record<Status, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-bad",
  info: "bg-info",
  neutral: "bg-ink-4",
  live: "bg-brand-ink text-brand-ink animate-live",
};

/** Status is a dot plus one word. `pill` tints the background for lists that need it to stand out. */
export function StatusBadge({ status, children, pill, className }: { status: Status; children: React.ReactNode; pill?: boolean; className?: string }) {
  const tint = { ok: "bg-ok-tint text-ok", warn: "bg-warn-tint text-warn", bad: "bg-bad-tint text-bad", info: "bg-info-tint text-info", neutral: "bg-surface-2 text-ink-2", live: "bg-brand-tint text-brand-ink" }[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-small font-medium whitespace-nowrap", pill ? cn("h-6 rounded-full px-2.5", tint) : "text-ink-2", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[status])} />
      {children}
    </span>
  );
}

/** A keyboard key, for shortcuts in text and menus. */
export function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line-strong bg-background px-1 font-sans text-[11px] font-medium text-ink-2 shadow-[0_1px_0_var(--ds-line-strong)]", className)} {...props} />;
}

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-8 w-full rounded-control border border-line-strong bg-background px-2.5 text-ui text-ink outline-none transition-[border-color,box-shadow] duration-120 ease-snappy placeholder:text-ink-4 hover:border-ink-4/60 focus:border-brand-ink focus:ring-3 focus:ring-brand-ink/15 aria-invalid:border-bad aria-invalid:ring-bad/15",
        className,
      )}
      {...props}
    />
  );
}

/** An icon on a quiet square, the start of a card or a list row. `brand` only for brand moments. */
export function IconTile({ children, tone = "neutral", size = "md", className }: { children: React.ReactNode; tone?: "neutral" | "brand" | "ink"; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center border [&_svg]:shrink-0",
        size === "sm" && "size-7 rounded-[7px] [&_svg]:size-3.5",
        size === "md" && "size-9 rounded-control [&_svg]:size-4",
        size === "lg" && "size-11 rounded-card [&_svg]:size-5",
        tone === "neutral" && "border-line bg-surface-2 text-ink-2",
        tone === "brand" && "border-transparent bg-brand-tint text-brand-ink",
        tone === "ink" && "border-transparent bg-ink text-background",
        className,
      )}
    >
      {children}
    </span>
  );
}
