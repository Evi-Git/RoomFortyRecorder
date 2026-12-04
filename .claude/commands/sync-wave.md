Synchronize the active wave board (`WAVE.md`) in the private companion notes repo (`../RoomForty-Notes`) with the current state of `Evi-Git/RoomFortyRecorder`.

## Steps

1. Locate the private companion repo at `../RoomForty-Notes` (or ask the maintainer for its path if cloned elsewhere). Run `git -C ../RoomForty-Notes pull --rebase` first.
2. Gather current `RoomFortyRecorder` state:
   - Current released version in `release/app/package.json` and `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts`
   - Merged PRs since the last release commit (`git log`, or `gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=closed&sort=updated&direction=desc&per_page=30' --jq '.[] | select(.merged_at) | "#\(.number) \(.title)"'`)
   - Open PRs (`gh api 'repos/Evi-Git/RoomFortyRecorder/pulls?state=open&per_page=50' --jq '.[] | "#\(.number) \(.title) (\(.head.ref))"'`)
   - (REST on purpose: `gh pr list` uses GraphQL, which Claude's cloud sessions can't reach.)
   - Check whether any PR merged since the last release modified files listed in `guild-cloud-server/server-files.txt`
3. Update `../RoomForty-Notes/WAVE.md` cleanly (Merged since release, In Flight, `SERVER_CHANGED_IN` flag, and a one-line Handoff Log entry).
4. Show the diff to the maintainer, then commit and push `../RoomForty-Notes` `main` (never copy private audit notes or raider data into `RoomFortyRecorder`).
