Synchronize `WAVE.md` in the private companion notes repo (`../RoomForty-Notes`, or `../roomforty-notes` on Claude cloud — ask if cloned elsewhere) with the current state of `Evi-Git/RoomFortyRecorder`.

## Steps

1. Locate the notes repo (`NOTES=../RoomForty-Notes` or `../roomforty-notes`) and run `git -C "$NOTES" pull --rebase`.
2. Gather current `RoomFortyRecorder` state (REST only — `gh pr list` uses GraphQL):
   - Version in `release/app/package.json` and `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts`
   - Latest release: `gh api 'repos/Evi-Git/RoomFortyRecorder/releases?per_page=5' --jq '.[] | "\(.tag_name) draft=\(.draft) published=\(.published_at)"'`
   - Open PRs: `gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=open&per_page=50' --jq '.[] | "#\(.number) \(.title) (\(.head.ref))"'`
   - Merged PRs since last release (`git log` or `gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=closed&sort=updated&direction=desc&per_page=20' --jq '.[] | select(.merged_at) | "#\(.number) \(.title)"'`) and whether any touched `guild-cloud-server/server-files.txt`.
3. Update `"$NOTES/WAVE.md"` **keeping it compact (≤60 lines, ~2 KB, live state only)**:
   - Update the header (`main` SHA, latest published/draft release, `SERVER_CHANGED_IN`).
   - List only open/in-flight PRs, merged-but-unreleased PRs, and open backlog/requests.
   - Append **1 terse line** to `## Recent Handoff Log` (date, model, PR/SHA, status, next owner — leave fix details on GitHub).
   - **Rotate history:** Move shipped wave sections, checked `[x]` items, and Handoff Log rows beyond the latest 8 into `"$NOTES/archive/WAVE-YYYY-MM.md"`.
   - Keep `handoff.txt` removed unless an active mid-session scratchpad is needed (clear it once committed/handed off via PR + `WAVE.md`).
   - Keep `**[Gemini Web: <Mode> | <When>]**` backlog items in sync with `"$NOTES/gemini-queue.md"` (add ready-to-paste prompts for newly surfaced external research / UI prototype / release-comms tasks; remove completed entries once their output is landed in `decisions/` or posted).
4. Show the diff to the maintainer, then commit and push `"$NOTES"` `main` (never copy private audit notes or raider data into `RoomFortyRecorder`).
