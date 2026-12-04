import {
  BarChart3,
  Cable,
  ChartLine,
  FileText,
  Home,
  KeyRound,
  Megaphone,
  MessagesSquare,
  Phone,
  Plug,
  ScrollText,
  Settings,
  ShieldOff,
  Sparkles,
  User,
  Users,
  Webhook,
  type LucideIcon,
} from "lucide-react";

/** A page in the console. `also` lists other path prefixes that belong to it (detail pages). */
export type NavItem = { href: string; label: string; icon: LucideIcon; description: string; exact?: boolean; also?: string[] };
export type NavGroup = { label: string; icon: LucideIcon; items: NavItem[] };
/** One icon in the rail. A section with groups gets a second column listing its pages. */
export type NavSection = { key: string; label: string; icon: LucideIcon; description: string; href: string; groups?: NavGroup[] } & Partial<
  Pick<NavItem, "exact" | "also">
>;

export const NAV: NavSection[] = [
  { key: "home", label: "Home", icon: Home, href: "/app", exact: true, description: "Your numbers, today's traffic and anything that needs a look." },
  {
    key: "messaging",
    label: "Messaging",
    icon: MessagesSquare,
    href: "/app/chats",
    description: "Your conversations, broadcasts, templates and the people you won't message.",
    groups: [
      {
        label: "Messaging",
        icon: MessagesSquare,
        items: [
          { href: "/app/chats", label: "Chats", icon: MessagesSquare, description: "Every conversation, newest first, with its last message and 24-hour window." },
          { href: "/app/broadcasts", label: "Broadcasts", icon: Megaphone, description: "One template to many people, sent safely by the server." },
          { href: "/app/templates", label: "Templates", icon: FileText, description: "Every message template on your WhatsApp accounts, with its review status." },
          {
            href: "/app/blocklist",
            label: "Blocklist",
            icon: ShieldOff,
            description: "People your numbers won't message: opt-outs, blocks and imports.",
            also: ["/app/do-not-contact"],
          },
        ],
      },
    ],
  },
  {
    key: "insights",
    label: "Insights",
    icon: ChartLine,
    href: "/app/analytics",
    description: "How messages land and everything that happened.",
    groups: [
      {
        label: "Insights",
        icon: BarChart3,
        items: [
          { href: "/app/analytics", label: "Analytics", icon: BarChart3, description: "Delivery, reads, replies and opt-outs over time." },
          { href: "/app/logs", label: "Logs", icon: ScrollText, description: "Messages, webhook deliveries, activity and API requests." },
        ],
      },
    ],
  },
  {
    key: "connectors",
    label: "Connectors",
    icon: Plug,
    href: "/app/mcp",
    description: "Connect AI apps over MCP, call the API with a key, or get events by webhook.",
    groups: [
      {
        label: "Connect",
        icon: Cable,
        items: [
          { href: "/app/api", label: "API", icon: KeyRound, description: "API keys for servers and scripts." },
          { href: "/app/mcp", label: "MCP", icon: Sparkles, description: "Add waba.cloud to Claude, ChatGPT, Cursor and other AI apps." },
          { href: "/app/webhooks", label: "Webhooks", icon: Webhook, description: "WhatsApp events delivered to your server." },
        ],
      },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    href: "/app/numbers",
    description: "Your WhatsApp numbers, your team and your account.",
    groups: [
      {
        label: "Settings",
        icon: Settings,
        items: [
          { href: "/app/numbers", label: "Numbers", icon: Phone, description: "Each number's quality, limit and status." },
          { href: "/app/team", label: "Team", icon: Users, description: "Who's in this workspace and what they can do." },
          { href: "/app/account", label: "Account", icon: User, description: "Your name, email and signed-in devices." },
        ],
      },
    ],
  },
];

const matches = (path: string, n: { href: string; exact?: boolean; also?: string[] }) =>
  path === n.href || (!n.exact && path.startsWith(`${n.href}/`)) || (n.also ?? []).some((p) => path === p || path.startsWith(`${p}/`));

export const itemsOf = (s: NavSection) => s.groups?.flatMap((g) => g.items) ?? [];

/** The rail section a path belongs to (Home when nothing matches). */
export function activeSection(path: string): NavSection {
  return NAV.find((s) => (s.groups ? itemsOf(s).some((i) => matches(path, i)) : matches(path, s))) ?? NAV[0]!;
}

export function isActive(path: string, item: NavItem) {
  return matches(path, item);
}
