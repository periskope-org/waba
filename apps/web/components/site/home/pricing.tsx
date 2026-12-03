import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { SALES_URL } from "@/lib/config";
import { Section } from "./section";

const PLANS = [
  {
    name: "Free",
    price: "$0",
    text: "Everything waba.cloud does, for anyone.",
    items: ["Every feature and API", "Cloud API and Coexistence numbers", "Signed webhooks with retries", "Community support on GitHub"],
    cta: { label: "Get started", href: "/#top", primary: true },
  },
  {
    name: "Enterprise",
    price: "Custom",
    text: "For companies with security, compliance and support requirements.",
    items: ["Uptime and support SLAs", "SOC 2 and ISO 27001 reports", "Custom security questionnaires", "Dedicated WhatsApp support group"],
    cta: { label: "Contact sales", href: SALES_URL, primary: false },
  },
];

export function Pricing() {
  return (
    <Section id="pricing" title="Free to use" sub="waba.cloud costs nothing. You pay Meta directly, per message.">
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        {PLANS.map((p) => (
          <Card key={p.name} className={p.cta.primary ? "ring-1 ring-foreground/10" : undefined}>
            <CardHeader>
              <CardTitle>{p.name}</CardTitle>
              <CardDescription>{p.text}</CardDescription>
              <p className="pt-2 text-4xl font-semibold tracking-tight">{p.price}</p>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {p.items.map((i) => (
                  <li key={i} className="flex items-center gap-2">
                    <Check className="size-4 text-brand" />
                    {i}
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <Button className="w-full" variant={p.cta.primary ? "default" : "outline"} asChild>
                <a href={p.cta.href}>{p.cta.label}</a>
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">Prefer to run it yourself? It&apos;s open source under the AGPL-3.0.</p>
    </Section>
  );
}
