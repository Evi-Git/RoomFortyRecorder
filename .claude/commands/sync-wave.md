---
description: Sync WAVE.md (the dispatch board) in the private notes repo with live GitHub state
model: haiku
---

Synchronize `WAVE.md` in the private companion notes repo (`../RoomForty-Notes`, or `../roomforty-notes` on Claude cloud — ask if cloned elsewhere) with the current state of `Evi-Git/RoomFortyRecorder`.

## Layout (v2; keep it)

Line 2 `main <sha> · Toolkit <version> (<date>) · addon <version> · SERVER_CHANGED_IN <version> · test versions: <…>` · line 3 `Fuel <date>: Claude OK (<reset>) · Antigravity <OK|low|out→day> · Gemini OK` · then `## In Flight (whose turn)`, `## Lanes` (Claude / Antigravity / Gemini / Evi, each `Now: … · Next: …`), `## Decision needed (Evi)`, `## Evi's checks (batched)`, `## Backlog`, `## Recent (≤5 rows)`.

Limits: ≤60 lines, ≤3 KB, ≤160 chars per line; `## Recent` ≤5 rows of ≤100 chars, newest first, for events that don't live on a PR.

## Steps

1. Locate the notes repo (`NOTES=../RoomForty-Notes` or `../roomforty-notes`) and run `git -C "$NOTES" pull --rebase`.
2. Gather current `RoomFortyRecorder` state (REST only — `gh pr list` uses GraphQL):
   - After `git fetch origin main`, read everything from `origin/main`, never the working tree (it may be a PR branch): `main` short SHA (`git rev-parse --short origin/main`), Toolkit version and date (the live one: `gh api repos/Evi-Git/RoomFortyRecorder/releases/latest --jq '.tag_name, .published_at'`; `release/app/package.json` is bumped before that), addon version (raiders' one: `"version"` in `git show <live Toolkit tag>:assets/addon/manifest.json`, or a newer live `addon-v*` release; `origin/main` already has the next one while a test version is out; matches `## Version` in `assets/addon/RoomForty/RoomForty.toc`) and `SERVER_CHANGED_IN` (`git show origin/main:src/renderer/serverVersion.ts`)
   - Releases: `gh api 'repos/Evi-Git/RoomFortyRecorder/releases?per_page=30' --jq '.[] | "\(.tag_name) draft=\(.draft) test=\(.prerelease) published=\(.published_at)"'` (Toolkit `v*` and addon `addon-v*`; a Toolkit `v*` with `test=true` is a test version, **not released**: its PRs stay In Flight. Addon releases always say `test=true` and are live)
   - Open PRs with labels: `gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=open&per_page=50' --jq '.[] | "#\(.number) \(.title) (\(.head.ref)) [\([.labels[].name] | join(","))]"'`
   - Merged PRs since the last release: `gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=closed&sort=updated&direction=desc&per_page=20' --jq '.[] | select(.merged_at) | "#\(.number) \(.title)"'`, and whether any touched `guild-cloud-server/server-files.txt`.
   - Still owed a cross-review (open or merged, any age): `gh api 'repos/Evi-Git/RoomFortyRecorder/issues?labels=needs-cross-review&state=all&per_page=50' --jq '.[] | select(.pull_request) | "#\(.number) \(.title) \(.state)"'`
3. Update `"$NOTES/WAVE.md"` in the layout above:
   - Header line 2 from step 2. Leave the Fuel line to the agents and Evi unless one told you its state.
   - `## In Flight`: one line per open PR or rollout: `#<n> <short title> · <turn owner>: <next step> → <where it ships>`. The owner must match the PR's `turn:` label; if they disagree, say so instead of guessing.
   - Move merged-and-released items out; keep merged-but-unreleased ones until the release ships. **Exception:** every PR labelled `needs-cross-review` stays listed, released or not, until that label is removed: `#<n> needs cross-review · <reviewer>`, where `<reviewer>` is the family **not** named in its `Built by:` field (`Built by: Evi` → ask Evi) (merged with `turn:<author>`: `#<n> follow-up PR · <author>`; merged with `turn:evi`: `#<n> needs cross-review · Evi: clear the label or ask for follow-up`). An **open** labelled PR keeps its normal In Flight line from its `turn:` label, plus `· needs cross-review`.
   - Add one `## Recent` row (`MM-DD · <agent> · <what happened>`), drop the oldest beyond 5. Rotate anything else stale into `"$NOTES/archive/WAVE-YYYY-MM.md"`.
   - Keep Gemini items in sync with `"$NOTES/gemini-queue.md"` (ready-to-paste prompts; remove entries whose output has landed in `decisions/`).
4. Show the diff, then commit and push `"$NOTES"` `main`. Never copy private notes or raider data into `RoomFortyRecorder`.
