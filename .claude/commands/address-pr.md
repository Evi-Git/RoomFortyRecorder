Read and address the cross-model review comments on Pull Request `$ARGUMENTS` in `Evi-Git/RoomFortyRecorder`.

## Rules

- **Verify before editing:** Never accept a review comment blindly. Read the exact `file:line` in source first to confirm whether the issue is real, partially right, or a false positive.
- **Keep scope tight:** Fix confirmed issues cleanly without unrelated refactors or Prettier-formatting `guild-cloud-server/*.mjs`.
- **Public repo hygiene:** Keep PR replies strictly technical (no secrets, raider names, real log snippets, or links to chat/agent sessions).
- **REST only:** use `gh api` (REST). `gh pr view/checkout/comment/review` go through GitHub's GraphQL API, which Claude's cloud sessions can't reach.
- **No force-push** (some sessions refuse it): to update a branch that's behind, merge `origin/main` into it.

## Steps

1. Inspect the PR, comments, and inline review threads (`R=repos/Evi-Git/RoomFortyRecorder`):
   - `gh api $R/pulls/$ARGUMENTS --jq '{title, head: .head.ref, sha: .head.sha, body}'`
   - `gh api --paginate $R/issues/$ARGUMENTS/comments`
   - `gh api --paginate $R/pulls/$ARGUMENTS/reviews`
   - `gh api --paginate $R/pulls/$ARGUMENTS/comments` (inline threads)
2. Check out the PR branch and confirm the working tree is clean. The explicit refspec also works in single-branch clones:
   `git fetch origin +refs/heads/<head ref>:refs/remotes/origin/<head ref> && git switch -c <head ref> --track origin/<head ref>` (or `git switch <head ref>` if the branch exists locally; or a worktree: `git worktree add ../pr-$ARGUMENTS -b <head ref> origin/<head ref>`).
3. Triage every review point (by its number, e.g. `N3`) against the live code:
   - **Confirmed:** Implement the fix and add/update unit tests where practical.
   - **Disputed / False positive:** Prepare a short, concrete explanation citing `file:line` and behavior.
4. Run the full verification suite from `CLAUDE.md`:
   - `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`
   - `npx eslint src --ext .ts,.tsx --max-warnings 0`
   - `npx jest src/__tests__/parsing src/__tests__/renderer src/__tests__/main src/__tests__/cloud`
   - `cd guild-cloud-server && node --test`
5. Commit and push the fix commit(s) to the PR branch, then post one reply listing each review item by number as **Fixed** (with commit SHA) or **Not changed** (with `file:line` rationale). Post it as a PR review, like the review it answers, starting with `**Reply (<model>) to review <id>** · head <short sha>`:
   `gh api $R/pulls/$ARGUMENTS/reviews -f event=COMMENT -F body=@reply.md`
