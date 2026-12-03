import { AppLogo } from "@/components/brand/app-logos";
import { Mark } from "@/components/brand/logo";
import { Marquee } from "@/components/ui/marquee";
import { UptimeBars } from "./uptime-bars";

const fade = "[mask-image:linear-gradient(to_bottom,black_40%,transparent_95%)]";

export function AgentsVisual() {
  const apps = ["claude", "openai", "grok", "codex"] as const;
  return (
    <div className={`absolute inset-x-0 top-0 flex h-56 items-center justify-center gap-10 ${fade}`}>
      <div className="grid grid-cols-2 gap-3">
        {apps.map((a) => (
          <span key={a} className="flex size-10 items-center justify-center rounded-full border bg-background shadow-sm">
            <AppLogo name={a} className="size-5" />
          </span>
        ))}
      </div>
      <div className="h-px w-24 bg-gradient-to-r from-border via-brand/60 to-border" />
      <span className="flex size-16 items-center justify-center rounded-2xl border bg-background shadow-sm">
        <Mark className="size-9" />
      </span>
    </div>
  );
}

const TEMPLATES = [
  ["order_shipped", "Utility", "Your order #4821 is on its way. Track it here."],
  ["appointment_reminder", "Utility", "Reminder: your appointment is tomorrow at 10:30."],
  ["welcome_offer", "Marketing", "Welcome! Here's 10% off your first order."],
  ["login_code", "Authentication", "Your verification code is 482913."],
];

export function TemplatesVisual() {
  return (
    <div className={`absolute inset-x-0 top-0 h-56 overflow-hidden ${fade}`}>
      <Marquee vertical pauseOnHover className="h-full [--duration:24s] [--gap:0.75rem]">
        {TEMPLATES.map(([name, cat, body]) => (
          <figure key={name} className="mx-4 rounded-lg border bg-background p-3 text-xs shadow-sm">
            <figcaption className="mb-1 flex items-center justify-between gap-2">
              <span className="font-mono font-medium">{name}</span>
              <span className="text-muted-foreground">{cat}</span>
            </figcaption>
            <p className="text-muted-foreground">{body}</p>
          </figure>
        ))}
      </Marquee>
    </div>
  );
}

const EVENTS = [
  ["message.received", "Thanks, got it!"],
  ["message.delivered", "order_shipped"],
  ["message.read", "appointment_reminder"],
  ["template.approved", "welcome_offer"],
];

export function EventsVisual() {
  return (
    <div className={`absolute inset-x-0 top-0 grid h-56 content-start gap-2 p-4 ${fade}`}>
      {EVENTS.map(([type, detail]) => (
        <div key={type} className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2 text-xs shadow-sm">
          <span className="size-1.5 rounded-full bg-brand" />
          <span className="font-mono font-medium">{type}</span>
          <span className="truncate text-muted-foreground">{detail}</span>
        </div>
      ))}
    </div>
  );
}

export function UptimeVisual() {
  return (
    <div className="absolute inset-x-0 top-0 flex h-56 items-center px-6">
      <UptimeBars />
    </div>
  );
}
