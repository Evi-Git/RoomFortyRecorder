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
   - **Same-side review** (Tier 1, and the first half of Tier 2): keep `turn:<author>` and `tier:`. After *Changes requested* or *Approve with small fixes*, fix, then a **new** fresh same-side reviewer checks the claimed fixes and what they touch (Claude: the `reviewer` agent returns its review to the lead, who posts it as `**Review (Claude/Opus)**`). Nits only: the lead may fix them and treat the verdict as *Approve*. Once it says *Approve*: Tier 1 → the lead merges when CI is green (`turn:evi` only when it waits for Evi); **Tier 2 → `turn:<other side>`**, never a merge (only exception: other side out >24 h, `CLAUDE.md` › No stall). If the other side already holds a PR, keep `turn:<author>` and hand over when it is free.
   - **The other side's review** (second half of Tier 2): after *Changes requested*, `turn:<reviewer's side>` for a blocker-only delta re-check, `tier:` unchanged. After *Approve with small fixes*, `tier:2` → `tier:1`, and a fresh same-side reviewer re-checks the fixes as above. After *Approve*, the lead merges when CI is green.
   - Add one `## Recent` row to `WAVE.md` only if no PR shows it.
