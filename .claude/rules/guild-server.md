---
paths:
  - "guild-cloud-server/**"
  - "src/renderer/serverVersion.ts"
---

# Guild Cloud Server Rules

- **Route table (`guild-cloud-server/routes.mjs`):** Every `/api` route must be registered with its required access: `public`, `adminSecret`, `member`, `owner`, `ownerAlways`, a capability key, or an array of capability keys (any one suffices). `ownerAlways` grants the owner even while viewing as a role (used by permissions/Admin routes so the owner can switch back). `handleApi` checks the table before running handlers and returns 404 `Unknown API route` for unlisted routes. Add new app-called routes to the call-site list in `routes.test.mjs`. Handlers keep their own checks too.
- **Implied capabilities (`permissions.mjs`):** `analysisEdit` and `watcherManage` only count together with `analysisView` (`IMPLIES`).
- **Updater manifest (`server-files.txt`):** Every new server module must be added to `guild-cloud-server/server-files.txt` (enforced by tests).
- **Version notice (`SERVER_CHANGED_IN`):** Any wave release touching a file in `server-files.txt` must bump `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts` to that release's version so apps prompt "The guild server needs an update" until `update-server.cmd` runs.
- **Formatting & tests:** Never run Prettier over `guild-cloud-server/*.mjs`. Run `cd guild-cloud-server && node --test`.
