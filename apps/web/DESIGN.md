# waba.cloud web design rules

These rules are for the console (`app/app`). It uses one component library: **shadcn/ui** (`components/ui`, style
`radix-nova`). Add components with `npx shadcn@latest add <name>`. Don't hand-roll a control that exists there.

The public site (home, docs, status, sign-in: `app/(site)`) keeps the original waba.cloud design. Its CSS, markup and
scripts live in `lib/site` as they were on the server-rendered site, and `<LegacyPage>` renders them unchanged. Edit
them there; don't rebuild those pages with shadcn.

## Look
- Ink and paper: neutral shadcn tokens, Geist, light and dark mode via `next-themes`.
- One accent: WhatsApp green (`bg-brand`, `text-brand`). Use it for the logo, live/healthy dots, checkmarks and the active nav item (`bg-brand-soft` + `text-brand-ink`, which reads on white). Never for buttons.
- Status colours are semantic tokens only: `brand` (healthy), `warning`, `destructive`. No raw palette classes in feature code.
- Icons: `lucide-react`, default stroke.

## Shell and navigation
The console layout (`app/app/(console)/layout.tsx`) is three columns: **[sidebar][page][agent panel]**.
- **Sidebar** (`components/console/shell.tsx`, 240px, always open): the workspace switcher on top (name, your
  role). Then Home, Broadcasts and Templates, then each multi-page section as a small uppercase heading with its
  pages under it, every page with a 16px line icon and a label. The active page is `text-brand-ink` on
  `bg-brand-soft`. At the bottom: your account menu (account, sign out) and the theme toggle.
- **Sections** live in `components/console/nav.ts`, the one place to add a page:
  Home · Broadcasts · Templates · Insights (Analytics, Logs, Blocklist) · Connectors (API, MCP, Webhooks) ·
  Settings (Numbers, Account, Team). Detail pages light up their parent by path prefix (`/app/numbers/…` is
  Settings › Numbers); list anything else under `also`.
- **Phones** (<768px): the sidebar becomes a menu sheet behind a top bar, plus a row of the section's pages.
- **Agent panel** (`components/console/agent/agent-panel.tsx`): a 380px right column, a sheet on phones. That file
  owns all panel logic and exports `AgentProvider`, `AgentPanel`, `AgentToggle` and `useAgent()`. `PageHeader`
  puts `AgentToggle` at the top right of every page (the top bar has it on phones).

## Buttons or the agent
The console is for seeing; the agent is for doing anything that takes thought. Pick by what the action needs:

- **Direct** (a button, row-menu item or `ConfirmDialog`): one click on something already on screen, with
  nothing to fill in. Resend or cancel an invite, change a role, remove a member; pause, resume, continue or
  cancel a broadcast; test, pause, rotate or delete a webhook; send a delivery again; revoke a key, disconnect an
  app, sign out a session; take a number off the blocklist (the one exception to "nothing to fill in": the audit
  log needs a reason, so the confirm asks for one). Confirm anything that can't be undone or that starts sending.
- **Always direct**: secrets (API keys, signing secrets are shown once in `SecretDialog`) and emergency stops
  (pause), so nobody waits on a model to stop something.
- **The agent** (`AskButton`, or `AskMenuItem` in a row menu, from `components/console/ask.tsx`): anything that
  needs inputs or judgement. Invite someone, create or edit a template, start a broadcast, add a webhook, add to
  the blocklist, "why is this failing?", analysis questions. Both call `useAgent().ask(prompt)`, which opens the
  panel with that prompt. Write it as a clear instruction with the specifics the agent needs (an email, a name,
  an id). Empty states point to the agent the same way. Don't build a form for these.
- **Parity**: every direct action is also an MCP tool (team_*, broadcast_*, webhook_*, suppression_remove…), so
  an outside agent can do everything the console can. Add the tool first, then the button.

## Pages
- Every console page starts with `PageHeader`: one title, one line of context, **at most one primary action**
  (usually the page's one "ask the agent" button).
- Show what the person checks daily. Details live one click away (a detail page or a sheet), not on the overview.
- Empty states use `Empty` with one sentence and, if useful, one action.
- Tables for lists, `Card` only to group a small form or a summary. No cards inside cards.
- Feedback goes next to the control that caused it; use a toast only when the result shows up elsewhere.
- Test at 390px, 768px and 1440px.

## Data
- Server components read with `api()` from `lib/api.ts` (forwards the session cookie to the Express API).
- Client components change things with `mutate()` from `lib/mutate.ts`, then `router.refresh()`.
- The Express server (`apps/server`) owns auth, the console API (`/api/console/*`) and agent-readable markdown;
  `next.config.ts` rewrites those paths to it.
