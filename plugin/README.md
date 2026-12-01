# waba plugin

Install in Claude Code:

```
/plugin install waba --marketplace periskope-org/waba
```

On claude.ai or ChatGPT, add `https://mcp.waba.cloud/mcp` as a custom connector instead.


This plugin connects your agent to the WhatsApp Business Platform. With it your agent can:
- connect numbers, using Cloud API or Coexistence with the WhatsApp Business app
- manage templates
- send and read messages
- route events to your webhooks

Sign-in uses OAuth with an email code the first time a tool runs. Nothing secret is stored in this plugin.

Skills included:
- `whatsapp-onboarding`
- `whatsapp-messaging`
- `whatsapp-templates`
- `whatsapp-webhooks`

The MCP server is at `${WABA_MCP_URL}`, which defaults to the hosted service.
