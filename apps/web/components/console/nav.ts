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
export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  /** What "Set up with your AI" asks the person's AI app to help with on this page; finishes "help me …". */
  task: string;
  exact?: boolean;
  also?: string[];
};
export type NavGroup = { label: string; icon: LucideIcon; items: NavItem[] };
/** One icon in the rail. A section with groups gets a second column listing its pages. */
export type NavSection = { key: string; label: string; icon: LucideIcon; description: string; href: string; groups?: NavGroup[] } & Partial<
  Pick<NavItem, "exact" | "also" | "task">
>;

export const NAV: NavSection[] = [
  { key: "home", label: "Home", icon: Home, href: "/app", exact: true, task: "set up WhatsApp and check how my numbers are doing", description: "Your numbers, today's traffic and anything that needs a look." },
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
          { href: "/app/chats", label: "Chats", task: "go through my WhatsApp chats and reply to the people waiting on us", icon: MessagesSquare, description: "Every conversation, newest first, with its last message and 24-hour window." },
          { href: "/app/broadcasts", label: "Broadcasts", task: "plan a WhatsApp broadcast and send it safely", icon: Megaphone, description: "One template to many people, sent safely by the server." },
          { href: "/app/templates", label: "Templates", task: "write a WhatsApp message template and get it approved by Meta", icon: FileText, description: "Every message template on your WhatsApp accounts, with its review status." },
          {
            href: "/app/blocklist",
            label: "Blocklist",
            task: "manage the people my numbers won't message: opt-outs, blocks and imports",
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
          { href: "/app/analytics", label: "Analytics", task: "understand how my WhatsApp messages are doing: delivery, reads, replies and opt-outs", icon: BarChart3, description: "Delivery, reads, replies and opt-outs over time." },
          { href: "/app/logs", label: "Logs", task: "find out what happened to my recent messages, webhook deliveries and API requests", icon: ScrollText, description: "Messages, webhook deliveries, activity and API requests." },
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
          { href: "/app/api", label: "API", task: "call the waba.cloud HTTP API from my code with an API key", icon: KeyRound, description: "API keys for servers and scripts." },
          { href: "/app/mcp", label: "MCP", task: "connect my other AI apps to waba.cloud", icon: Sparkles, description: "Add waba.cloud to Claude, ChatGPT, Cursor and other AI apps." },
          { href: "/app/webhooks", label: "Webhooks", task: "add a webhook endpoint and verify its signatures", icon: Webhook, description: "WhatsApp events delivered to your server." },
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
          { href: "/app/numbers", label: "Numbers", task: "connect a WhatsApp number and keep it in good standing", icon: Phone, description: "Each number's quality, limit and status." },
          { href: "/app/team", label: "Team", task: "invite my teammates and choose their roles", icon: Users, description: "Who's in this workspace and what they can do." },
          { href: "/app/account", label: "Account", task: "manage my waba.cloud account", icon: User, description: "Your name, email and signed-in devices." },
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

/** The page a path belongs to: its nav item, or the section itself for Home. */
export function pageFor(path: string): { label: string; task?: string } {
  const s = activeSection(path);
  return itemsOf(s).find((i) => matches(path, i)) ?? s;
}
