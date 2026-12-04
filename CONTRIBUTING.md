# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Before you open a pull request

- `npm run typecheck && npm test` pass.
- Changes to `src/db/schema.ts` come with a migration: `npm run db:generate -- --name <verb_object>` (for example `add_chat_labels`), and the generated `drizzle/` files are committed. CI fails if the schema and migrations disagree. Read [docs/data-model.md](docs/data-model.md) first: names, ids and retention follow fixed rules there.
- Migrations must work with the code that is already running. Add first, deploy, and remove in a later release.
- User-facing text (tool descriptions, hints, errors, console copy) is plain and short.

## Contributor License Agreement

The project is licensed under the GNU AGPL-3.0. Periskope also runs it as a hosted service and may offer it under other terms (for example to a company that can't accept the AGPL). To keep that possible, every contributor signs the [Contributor License Agreement](CLA.md) once. You keep the copyright to your work; the CLA gives Periskope a license to use and relicense it.

To sign, add this comment to your first pull request:

> I have read the CLA Document and I hereby sign the CLA

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.
