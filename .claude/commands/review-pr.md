Run a read-only cross-model adversarial review of Pull Request `$ARGUMENTS` on `Evi-Git/RoomFortyRecorder` following `CLAUDE.md`.

## Rules

- **Read-only:** Do NOT edit files, commit, or push code during this review.
- **Verify against full source:** Never judge solely from diff hunks — read the surrounding functions/files in full before raising a finding.
- **Exact citations required:** Every finding must include `path/to/file:line` and a verdict (`Confirmed` or `Plausible`).
- **Public repo hygiene:** Never paste real raid logs, raider names, or secrets into GitHub PR comments.

## Steps

1. Read `CLAUDE.md` to refresh project invariants.
2. Inspect the PR metadata, existing comments, and diff:
   - `gh pr view $ARGUMENTS --comments`
   - `gh pr diff $ARGUMENTS`
   - `gh pr checks $ARGUMENTS`
3. Check the diff against every relevant `CLAUDE.md` invariant:
   - **Wave hygiene:** Feature/fix PRs must NOT bump `release/app/package.json` or edit `CHANGELOG.md` (unless this is the dedicated wave-release PR).
   - **React Compiler (`src/renderer/`):** Any component reading module-level mutable state (`Map`, cache) during render must use `'use no memo'` or `useSyncExternalStore`.
   - **Server routes & auth (`guild-cloud-server/`):** Every `/api` route listed in `routes.mjs` (and app call-sites in `routes.test.mjs`), `ownerAlways` vs `viewAs`, `IMPLIES` in `permissions.mjs`, new server modules added to `server-files.txt`, no Prettier reformatting on `guild-cloud-server/*.mjs`.
   - **Renderer conventions:** `PREF` registry in `src/renderer/prefs.ts` (no direct `localStorage`/`sessionStorage`, never rename existing keys), Design A tokens (`text-foreground-lighter`, `text-foreground`, `text-error-text`, `walnut`/`panel`/`brand`), `States.tsx` `data-state`, `clock.ts`.
   - **Correctness & edge cases:** Races, unmount/cancel cleanup, error handling, backward compatibility, missing tests, and whether any `server-files.txt` change needs flagging for `SERVER_CHANGED_IN` in the wave release PR.
4. Present a concise ranked summary (High / Medium / Low / Nits) to the maintainer with exact `file:line` citations, and ask before (or proceed if requested) posting the review directly on GitHub via `gh pr review $ARGUMENTS --comment` (or `--request-changes`).
