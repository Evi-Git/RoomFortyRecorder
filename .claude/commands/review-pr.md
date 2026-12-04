Run a read-only cross-model adversarial review of Pull Request `$ARGUMENTS` on `Evi-Git/RoomFortyRecorder` following `CLAUDE.md`.

## Rules

- **Read-only:** Do NOT edit files, commit, or push code during this review.
- **Verify against full source:** Never judge solely from diff hunks — read the surrounding functions/files in full before raising a finding.
- **Exact citations required:** Every finding must include `path/to/file:line` and a verdict (`Confirmed` or `Plausible`).
- **Public repo hygiene:** Never paste real raid logs, raider names, secrets, or links to chat/agent sessions into GitHub PR comments.
- **REST only:** use `gh api` (REST) for everything below. `gh pr view/checks/review/comment/checkout` go through GitHub's GraphQL API, which Claude's cloud sessions can't reach; the REST forms work for every model.

## Steps

1. Read `CLAUDE.md` to refresh project invariants.
2. Inspect the PR metadata, existing comments, and diff (`R=repos/Evi-Git/RoomFortyRecorder`):
   - Metadata and body: `gh api $R/pulls/$ARGUMENTS --jq '{title, state, head: .head.ref, base: .base.ref, sha: .head.sha, body}'`
   - Conversation comments: `gh api --paginate $R/issues/$ARGUMENTS/comments --jq '.[] | {user: .user.login, body}'`
   - Earlier reviews and inline threads: `gh api --paginate $R/pulls/$ARGUMENTS/reviews`, `gh api --paginate $R/pulls/$ARGUMENTS/comments` (replies to a review are PR reviews too; older ones may be conversation comments)
   - Diff: `gh pr diff $ARGUMENTS` (REST; works everywhere) or `gh api $R/pulls/$ARGUMENTS/files --paginate`
   - CI: `gh api $R/commits/<head sha>/check-runs --jq '.check_runs[] | {name, status, conclusion}'`
   - Full source at the PR head: `git fetch origin +pull/$ARGUMENTS/head:refs/review/pr-$ARGUMENTS && git worktree add --detach ../pr-$ARGUMENTS refs/review/pr-$ARGUMENTS` (read there; never edit). On a later pass, `git worktree remove ../pr-$ARGUMENTS` first; remove it again when the review is posted.
3. Check the diff against every relevant `CLAUDE.md` invariant:
   - **Wave hygiene:** Feature/fix PRs must NOT bump `release/app/package.json` or edit `CHANGELOG.md` (unless this is the dedicated wave-release PR).
   - **React Compiler (`src/renderer/`):** Any component reading module-level mutable state (`Map`, cache) during render must use `'use no memo'` or `useSyncExternalStore`.
   - **Server routes & auth (`guild-cloud-server/`):** Every `/api` route listed in `routes.mjs` (and app call-sites in `routes.test.mjs`), `ownerAlways` vs `viewAs`, `IMPLIES` in `permissions.mjs`, new server modules added to `server-files.txt`, no Prettier reformatting on `guild-cloud-server/*.mjs`.
   - **Renderer conventions:** `PREF` registry in `src/renderer/prefs.ts` (no direct `localStorage`/`sessionStorage`, never rename existing keys), Design A tokens (`text-foreground-lighter`, `text-foreground`, `text-error-text`, `walnut`/`panel`/`brand`), `States.tsx` `data-state`, `clock.ts`.
   - **Correctness & edge cases:** Races, unmount/cancel cleanup, error handling, backward compatibility, missing tests, and whether any `server-files.txt` change needs flagging for `SERVER_CHANGED_IN` in the wave release PR.
4. Present a concise ranked summary (High / Medium / Low / Nits) to the maintainer with exact `file:line` citations. Number each finding with the reviewer's prefix (`N1`, `N2`… from Neon; `C1`, `C2`… from Claude) so the author's reply can answer each by number.
5. Ask before posting (or proceed if requested). Post as one review: write the body to a file, then
   `gh api $R/pulls/$ARGUMENTS/reviews -f event=COMMENT -F body=@review.md`
   Always `event=COMMENT`: both models post as the same GitHub account, and GitHub refuses `REQUEST_CHANGES` (and `APPROVE`) on your own pull request (HTTP 422). Start the body with `**Cross-model review (<model>)** · head <short sha>`, then a verdict line (`**Verdict: Changes requested (n Blockers)**` or `**Verdict: Approve with small fixes**`).
