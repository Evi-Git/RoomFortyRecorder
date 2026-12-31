Read and address the review comments on Pull Request `$ARGUMENTS` in `Evi-Git/RoomFortyRecorder`.

## Rules

- **Verify before editing:** Confirm each `file:line` in source first (real, partial, or false positive).
- **Keep scope tight:** Fix confirmed issues cleanly; never Prettier-format `guild-cloud-server/*.mjs`.
- **Public repo hygiene:** Keep PR replies strictly technical (no secrets, raider names, log snippets, or session links).
- **REST only & no force-push:** Use `gh api` (no GraphQL `gh pr view/checkout/comment/review`); merge `origin/main` if behind.

## Steps

1. Fetch PR state and review threads (`R=repos/Evi-Git/RoomFortyRecorder`):
   - `gh api $R/pulls/$ARGUMENTS --jq '{title, head: .head.ref, sha: .head.sha, body}'`
   - `gh api --paginate $R/issues/$ARGUMENTS/comments`
   - `gh api --paginate $R/pulls/$ARGUMENTS/reviews` and `gh api --paginate $R/pulls/$ARGUMENTS/comments`
2. Check out the PR branch on a clean tree (works in single-branch clones):
   `git fetch origin +refs/heads/<head ref>:refs/remotes/origin/<head ref> && git switch -c <head ref> --track origin/<head ref>` (or `git switch <head ref>` / `git worktree add ../pr-$ARGUMENTS -b <head ref> origin/<head ref>`).
3. Triage every numbered item (`A1`… / `N1`… / `C1`…) against live code: fix confirmed issues with tests; prepare concise `file:line` rationale for any disputed item.
4. Run targeted tests while iterating, then the full verification suite in `CLAUDE.md` before pushing.
5. Push fixes and post one reply review starting with `**Reply (<Agent>) to review <id>** · head <short sha>`, answering every number as **Fixed** (`sha`) or **Not changed** (`file:line`):
   `gh api $R/pulls/$ARGUMENTS/reviews -f event=COMMENT -F body=@reply.md`
6. Move the labels (replace, don't stack: `gh api -X DELETE $R/issues/$ARGUMENTS/labels/<old>` then `gh api $R/issues/$ARGUMENTS/labels -f 'labels[]=<new>'`; at most one `turn:` and one `tier:`):
   - After a Tier 2 *Changes requested*: `turn:<author>` → `turn:<reviewer's side>` for a blocker-only delta re-check; `tier:` unchanged. (After a Tier 1 one, see below.)
   - After *Approve with small fixes*: `tier:2` → `tier:1`; keep `turn:<author>` while a **fresh** same-side reviewer re-checks (Claude: the `reviewer` agent returns its review to the lead, who posts it as `**Review (Claude/Opus, Tier 1)**`). Tier 1 *Approve* → the lead merges once CI is green (`turn:evi` only when it waits for Evi); anything else → fix, then a **new** fresh reviewer checks only the claimed fixes and what they touch.
   - Add one `## Recent` row to `WAVE.md` only if no PR shows it.
