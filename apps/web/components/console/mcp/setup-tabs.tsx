import { AppLogo } from "@/components/brand/app-logos";
import { CopyButton } from "@/components/console/copy";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MousePointer2, Terminal } from "lucide-react";

function Code({ children }: { children: string }) {
  return (
    <div className="relative rounded-lg border bg-muted/40">
      <pre className="overflow-x-auto py-3 pr-12 pl-4 font-mono text-xs leading-5">{children}</pre>
      <CopyButton value={children} className="absolute top-1.5 right-1.5" />
    </div>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="list-decimal space-y-2 pl-5 text-sm marker:text-muted-foreground">{children}</ol>;
}

const b = (s: string) => <span className="font-medium">{s}</span>;

/** How to add the MCP server in each app people use. One tab each; everything is copyable. */
export function SetupTabs({ url }: { url: string }) {
  const cursorConfig = Buffer.from(JSON.stringify({ url })).toString("base64");
  const apps = [
    {
      key: "claude",
      label: "Claude",
      icon: <AppLogo name="claude" />,
      body: (
        <Steps>
          <li>
            In Claude (web or desktop), open {b("Settings → Connectors")} and choose {b("Add custom connector")}.
          </li>
          <li>Name it waba.cloud and paste the URL above.</li>
          <li>Click {b("Connect")}, sign in to waba.cloud and approve access.</li>
        </Steps>
      ),
    },
    {
      key: "chatgpt",
      label: "ChatGPT",
      icon: <AppLogo name="openai" />,
      body: (
        <Steps>
          <li>
            In ChatGPT, open {b("Settings → Apps & Connectors → Advanced")} and turn on {b("Developer mode")}.
          </li>
          <li>
            Back in {b("Apps & Connectors")}, choose {b("Create")}, name it waba.cloud, paste the URL above and pick OAuth.
          </li>
          <li>Sign in to waba.cloud and approve access. Turn it on in a chat from the + menu.</li>
        </Steps>
      ),
    },
    {
      key: "grok",
      label: "Grok",
      icon: <AppLogo name="grok" />,
      body: (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            With the xAI API, pass the server as a remote MCP tool. Use an API key from the API page as the bearer token.
          </p>
          <Code>{`tools: [{\n  type: "mcp",\n  server_label: "waba",\n  server_url: "${url}",\n  authorization: "Bearer <your waba.cloud API key>"\n}]`}</Code>
        </div>
      ),
    },
    {
      key: "claude-code",
      label: "Claude Code",
      icon: <Terminal className="size-4" />,
      body: (
        <div className="space-y-3">
          <Code>{`claude mcp add --transport http waba ${url}`}</Code>
          <p className="text-sm text-muted-foreground">
            Then run <code className="font-mono text-xs">/mcp</code> inside Claude Code, pick waba and sign in.
          </p>
        </div>
      ),
    },
    {
      key: "codex",
      label: "Codex",
      icon: <AppLogo name="codex" />,
      body: (
        <div className="space-y-3">
          <Code>{`codex mcp add waba --url ${url}\ncodex mcp login waba`}</Code>
          <p className="text-sm text-muted-foreground">The login opens your browser to sign in and approve access.</p>
        </div>
      ),
    },
    {
      key: "cursor",
      label: "Cursor",
      icon: <MousePointer2 className="size-4" />,
      body: (
        <div className="space-y-3">
          <Button variant="outline" size="sm" asChild>
            <a href={`cursor://anysphere.cursor-deeplink/mcp/install?name=waba&config=${encodeURIComponent(cursorConfig)}`}>Add to Cursor</a>
          </Button>
          <p className="text-sm text-muted-foreground">
            Or add it to <code className="font-mono text-xs">~/.cursor/mcp.json</code>, then click {b("Login")} next to waba in Cursor’s MCP settings:
          </p>
          <Code>{JSON.stringify({ mcpServers: { waba: { url } } }, null, 2)}</Code>
        </div>
      ),
    },
  ];

  return (
    <Tabs defaultValue="claude">
      <TabsList variant="line" className="mb-2 h-auto max-w-full flex-wrap justify-start gap-y-1">
        {apps.map((a) => (
          <TabsTrigger key={a.key} value={a.key} className="flex-none">
            {a.icon}
            {a.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {apps.map((a) => (
        <TabsContent key={a.key} value={a.key} className="pt-4">
          {a.body}
        </TabsContent>
      ))}
    </Tabs>
  );
}
