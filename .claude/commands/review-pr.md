Run a read-only adversarial review (Tier 1: a fresh same-side reviewer, Claude's `reviewer` agent; Tier 2: that first, then the other side) of Pull Request `$ARGUMENTS` on `Evi-Git/RoomFortyRecorder`.

## Rules

- **Read-only:** Do NOT edit files, commit, or push during review.
- **Verify against full source:** Read the full surrounding functions/files before raising a finding.
- **Exact citations:** Every finding needs `path/to/file:line` and a verdict (`Confirmed` or `Plausible`).
- **Public repo hygiene:** Never post real raid logs, raider names, secrets, or chat/session links.
- **REST only:** use `gh api` and `gh pr diff` (`gh pr view/checks/review/comment/checkout` use GraphQL, blocked in Claude cloud sessions).

## Steps

1. Inspect PR metadata, comments, diff, CI, and full head source (`R=repos/Evi-Git/RoomFortyRecorder`):
   - `gh api $R/pulls/$ARGUMENTS --jq '{title, state, head: .head.ref, base: .base.ref, sha: .head.sha, body}'`
   - `gh api --paginate $R/issues/$ARGUMENTS/comments --jq '.[] | {user: .user.login, body}'`
   - `gh api --paginate $R/pulls/$ARGUMENTS/reviews` and `gh api --paginate $R/pulls/$ARGUMENTS/comments`
   - `gh pr diff $ARGUMENTS` (or `gh api $R/pulls/$ARGUMENTS/files --paginate`)
   - `gh api $R/commits/<head sha>/check-runs --jq '.check_runs[] | {name, status, conclusion}'`
   - Full source: `git fetch origin +pull/$ARGUMENTS/head:refs/review/pr-$ARGUMENTS && git worktree add --detach ../pr-$ARGUMENTS refs/review/pr-$ARGUMENTS` (read-only; remove before a later pass and after posting).
2. Read the `.claude/rules/*.md` files matching touched paths (`renderer.md`, `guild-server.md`, `spell-icons.md`) and check:
   - Wave hygiene (no version/`CHANGELOG.md` bump unless release PR; flag any `server-files.txt` change for `SERVER_CHANGED_IN`).
   - All domain invariants in the matching `.claude/rules/*.md`.
   - Correctness & edge cases: races, unmount/cancel cleanup, error handling, backward compatibility, missing tests.
3. Present a concise ranked summary (High / Medium / Low / Nits) with exact `file:line` citations, numbered with your family's prefix (`C1`… Claude, `A1`… Antigravity; older reviews used `N1`). For a **delta re-check** (after *Changes requested*), read only the fix commits and check only the blockers. For a **feature**, grade it against the `Contract:` Slice Spec: an undeclared deviation from it is a finding; a declared `D#` line is Evi's call, not a blocker.
4. Ask before posting (or proceed if requested). Post as one PR review (`event=COMMENT` always — same GitHub account cannot `APPROVE`/`REQUEST_CHANGES` on its own PR):
   `gh api $R/pulls/$ARGUMENTS/reviews -f event=COMMENT -F body=@review.md`
   Start body with `**Review (<Agent/Model>)** · head <short sha>` and a verdict line (`**Verdict: Changes requested (n Blockers)**`, `**Verdict: Approve with small fixes**`, or `**Verdict: Approve**`).
5. Move the turn label: *Changes requested* or *Approve with small fixes* → the PR's author (`turn:claude` / `turn:antigravity`); *Approve* of a Tier 1, or the other side's *Approve* of a Tier 2 → `turn:<author>`: its lead merges once CI is green (`turn:evi` when it waits for something only Evi can do). A same-side *Approve* of a Tier 2 → `turn:<other side>`. A **same-side** review standing in for Tier 2 (other side out >24 h) also adds `needs-cross-review` with whatever verdict it gives; the label stays through Tier 1 and the merge. Replace, don't stack: `gh api -X DELETE $R/issues/$ARGUMENTS/labels/<old>` then `gh api $R/issues/$ARGUMENTS/labels -f 'labels[]=<new>'`.
6. **`needs-cross-review` PR.** Still open → steps 1–5 as a normal Tier 2, and remove the label on *Approve*. **Merged** (skip step 5; remove any leftover `turn:` first):
   - *Approve* → remove `needs-cross-review` (`gh api -X DELETE $R/issues/$ARGUMENTS/labels/needs-cross-review`).
   - Any findings → keep `needs-cross-review`, set `turn:<author>` (replace). The author either opens a follow-up PR (`Contract: review fixes #<n> A#/C#`, `tier:2`, first `turn:` = the reviewer's side for a delta re-check) and then removes both labels from the merged PR, or answers every finding **Not changed** on the merged PR and moves it to `turn:evi`; Evi then removes the labels, or asks for the follow-up and moves it back to `turn:<author>`.
