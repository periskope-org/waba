# Blog and changelog content

Blog posts and changelog entries for waba.cloud are Markdown files in this folder. To publish, add a file and
open a pull request. No code changes are needed. The site lists the files newest first, renders each one, and
serves it to agents as Markdown and in an Atom feed.

`yarn build` (in CI and in the server image build) runs `check-content`, which fails on any malformed file. To
check locally before opening a PR, run `yarn workspace server check-content`.

## Blog posts: `blog/YYYY-MM-DD-slug.md`

```markdown
---
title: Introducing waba.cloud
date: 2026-12-06
summary: One or two sentences for the blog list, the feed and llms.txt.
author: The waba.cloud team
tags: [launch, mcp]
---

The post starts here. Use `##` for sections.
```

| Field | Required | Format |
|---|---|---|
| `title` | yes | One line. |
| `date` | yes | `YYYY-MM-DD`. Must match the date in the file name. |
| `summary` | yes | One line, plain text. |
| `author` | yes | A person's name or "The waba.cloud team". |
| `tags` | no | `[a, b]`, lowercase letters, digits and hyphens. |

The post's URL is `/blog/<slug>`, where the slug is the file name without the date and `.md`:
`blog/2026-12-06-introducing-waba-cloud.md` is `/blog/introducing-waba-cloud`. Slugs must be unique.

## Changelog entries: `changelog/YYYY-MM-DD-slug.md`

One file per change. Write for developers and AI agents: what changed, and how to use it (the tool, the field,
the page).

```markdown
---
title: Connect numbers that already have a two-step PIN
date: 2026-12-05
type: added
tools: [onboarding_status, phone_register]
links:
  - title: Set up with your AI
    url: /setup
---

What changed, in a short paragraph or a list. Then how to use it.
```

| Field | Required | Format |
|---|---|---|
| `title` | yes | One line. Say what changed, not the ticket name. |
| `date` | yes | `YYYY-MM-DD`, the day it shipped. Must match the date in the file name. |
| `type` | yes | One of `added`, `changed`, `fixed`, `deprecated`. |
| `tools` | no | MCP tool names, `[message_send, webhook_test]`. Each links to its API reference entry. |
| `links` | no | A list of `title` and `url` pairs (as above). `url` is a site path (`/docs/api`) or an `https://` URL. |

Each entry appears on `/changelog` under its month, with an anchor at `/changelog#<slug>`.

## Writing

- Plain, professional tone. Short sentences. Facts from the code, the docs and merged pull requests only: no
  invented numbers, customers or quotes.
- Don't mention customers by name, internal operations, secrets, or unreleased work.
- Don't start the body with a `# ` heading: the title comes from the frontmatter. Use `##` and `###`.
- Supported Markdown: paragraphs, `##`/`###` headings, `-` and `1.` lists (not nested), `**bold**`,
  `` `code` ``, `[links](/docs)`, fenced code blocks, `>` quotes and tables. Italics and images aren't rendered.
- Link to site pages with paths (`/docs/api`, `/setup`); they're made absolute in the Markdown and feeds.

## Where it shows up

| What | URL |
|---|---|
| Blog list, post | `/blog`, `/blog/<slug>` |
| Changelog | `/changelog` |
| Markdown for agents | `/blog.md`, `/blog/<slug>.md`, `/changelog.md`, and `llms.txt` |
| Atom feeds | `/blog/feed.xml`, `/changelog/feed.xml` |

The API server (`apps/server/src/site`) reads these files at startup; the website's pages get them from it.
