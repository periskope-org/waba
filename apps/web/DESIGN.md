# waba.cloud web design rules

These rules are for the console (`app/app`). It uses one component library: **shadcn/ui** (`components/ui`, style
`radix-nova`). Add components with `npx shadcn@latest add <name>`. Don't hand-roll a control that exists there.

The public site (home, docs, status, sign-in: `app/(site)`) keeps the original waba.cloud design. Its CSS, markup and
scripts live in `lib/site` as they were on the server-rendered site, and `<LegacyPage>` renders them unchanged. Edit
them there; don't rebuild those pages with shadcn.

## Look
- Ink and paper: neutral shadcn tokens, Geist, light and dark mode via `next-themes`.
- One accent: WhatsApp green (`bg-brand`, `text-brand`). Use it for the logo, live/healthy dots and checkmarks. Never for buttons.
- Status colours are semantic tokens only: `brand` (healthy), `warning`, `destructive`. No raw palette classes in feature code.
- Icons: `lucide-react`, default stroke.

## Pages
- Every console page starts with `PageHeader`: one title, one line of context, **at most one primary action**.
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
