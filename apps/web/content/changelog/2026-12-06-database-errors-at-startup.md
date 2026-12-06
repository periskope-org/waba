---
title: Clear database errors at startup when self-hosting
date: 2026-12-06
type: fixed
links:
  - title: Self-hosting
    url: https://github.com/periskope-org/waba#self-hosting
---

If the server couldn't reach its database at startup, it reported "Database is behind by N migration(s)" and asked you to run the migrations, even though the schema was fine. Any error while checking was treated as "never migrated".

Now only a missing migrations table or schema means "never migrated". Any other error, such as a refused connection, is reported as it is.

**How to use it:** if a self-hosted server won't start, the log now shows the real database error. Check `DATABASE_URL` and that Postgres is reachable before running migrations.
