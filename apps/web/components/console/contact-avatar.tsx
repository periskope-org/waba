import { User, Users } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Tints for contact avatars, defined in globals.css for light and dark. Listed in full so Tailwind sees each
 * class. Every pair keeps at least 5:1 contrast.
 */
const TONES = [
  "bg-(--avatar-0-bg) text-(--avatar-0-fg)",
  "bg-(--avatar-1-bg) text-(--avatar-1-fg)",
  "bg-(--avatar-2-bg) text-(--avatar-2-fg)",
  "bg-(--avatar-3-bg) text-(--avatar-3-fg)",
  "bg-(--avatar-4-bg) text-(--avatar-4-fg)",
  "bg-(--avatar-5-bg) text-(--avatar-5-fg)",
  "bg-(--avatar-6-bg) text-(--avatar-6-fg)",
  "bg-(--avatar-7-bg) text-(--avatar-7-fg)",
] as const;

/** FNV-1a: a small, stable string hash, so a contact keeps its colour on every page and every visit. */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The tint classes for a seed (the contact's number, or its id when there's no number). */
export const avatarTone = (seed: string) => TONES[hash(seed) % TONES.length]!;

/** Up to two initials from a name; empty when the name has no letters or digits to use. */
export const initials = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .map((w) => w.match(/[\p{L}\p{N}]/u)?.[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

/**
 * A contact's round avatar: initials (or a person icon when there's no name) on a tint picked from `seed`.
 * Use it wherever a contact appears, so the same person has the same colour everywhere.
 */
export function ContactAvatar({
  seed,
  name,
  group = false,
  className,
}: {
  seed: string;
  name?: string | null;
  group?: boolean;
  className?: string;
}) {
  const text = group ? "" : initials(name);
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide select-none",
        avatarTone(seed),
        className,
      )}
    >
      {group ? <Users className="size-3.5" /> : text || <User className="size-3.5" />}
    </span>
  );
}
