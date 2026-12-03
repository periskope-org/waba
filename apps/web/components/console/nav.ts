import { Activity, Code, Home, Megaphone, ShieldOff, Users, Webhook } from "lucide-react";

export const NAV = [
  { href: "/app", label: "Home", icon: Home, exact: true },
  { href: "/app/logs", label: "Logs", icon: Activity },
  { href: "/app/broadcasts", label: "Broadcasts", icon: Megaphone },
  { href: "/app/webhooks", label: "Webhooks", icon: Webhook },
  { href: "/app/api", label: "API", icon: Code },
] as const;

export const NAV_SETTINGS = [
  { href: "/app/do-not-contact", label: "Do not contact", icon: ShieldOff },
  { href: "/app/team", label: "Team", icon: Users },
] as const;
