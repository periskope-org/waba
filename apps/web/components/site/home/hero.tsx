import { AppLogo } from "@/components/brand/app-logos";
import { Button } from "@/components/ui/button";
import { setupPrompt } from "@/lib/config";
import { CopyButton } from "../copy-button";
import { HeroGlobe } from "./hero-globe";

export function Hero() {
  const prompt = setupPrompt();
  const q = encodeURIComponent(prompt);
  const apps = [
    { name: "Claude", logo: "claude", href: `https://claude.ai/new?q=${q}` },
    { name: "ChatGPT", logo: "openai", href: `https://chatgpt.com/?q=${q}` },
  ] as const;

  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-20 sm:px-6 md:pt-20 lg:grid-cols-[1.1fr_1fr]">
      <div className="min-w-0 space-y-8">
        <div className="space-y-5">
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            WhatsApp Cloud API
            <br />
            for developers
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">
            All the tools for your agent to run WhatsApp Business APIs. <span className="font-medium text-foreground">Fully free to use</span> (you pay Meta directly,
            with no markup).
          </p>
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {apps.map((a, i) => (
              <Button key={a.name} size="lg" variant={i === 0 ? "default" : "outline"} asChild>
                <a href={a.href} target="_blank" rel="noopener">
                  <AppLogo name={a.logo} />
                  Set up in {a.name}
                </a>
              </Button>
            ))}
          </div>
          <div className="flex max-w-xl items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-3">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{prompt}</code>
            <CopyButton value={prompt} />
          </div>
          <p className="text-xs text-muted-foreground">Using Claude Code, Codex or Cursor? Copy the prompt and paste it there.</p>
        </div>
      </div>
      <HeroGlobe />
    </section>
  );
}
