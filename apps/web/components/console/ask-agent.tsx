import { AppLogo } from "@/components/brand/app-logos";
import { Button } from "@/components/ui/button";

/** Buttons that open the person's AI app with a prompt already typed. */
export function AskAgent({ prompt, siteOrigin }: { prompt: string; siteOrigin: string }) {
  const full = `${prompt} (Use waba.cloud: ${siteOrigin}/setup.md)`;
  const q = encodeURIComponent(full);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button asChild>
        <a href={`https://claude.ai/new?q=${q}`} target="_blank" rel="noopener">
          <AppLogo name="claude" />
          Ask Claude
        </a>
      </Button>
      <Button variant="outline" asChild>
        <a href={`https://chatgpt.com/?q=${q}`} target="_blank" rel="noopener">
          <AppLogo name="openai" />
          Ask ChatGPT
        </a>
      </Button>
    </div>
  );
}
