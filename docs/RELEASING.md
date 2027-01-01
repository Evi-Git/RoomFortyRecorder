# Releasing a new version

Installed copies of RoomFortyRecorder check this repository's GitHub
Releases for updates when they start, and every 24 hours after that. When
they find a newer **published** release, they download it in the background
and show an "update available" prompt. The update only installs when the
raider clicks that prompt. A **test version** (a GitHub pre-release) is
invisible to everyone but the owner, who can switch on "Offer me test
versions" on the Updates page.

## Every release (and releasing in waves)

Fixes and audit work ship in **waves** (several PRs, one version): the updater only installs a higher version, and a release cannot be partly published. Risky changes (settings migrations, the server updater, anything you'd want to roll back alone) still get a release of their own.

- **Feature / fix PRs:** branch from `origin/main` and merge **without** bumping the version or editing `CHANGELOG.md`, so parallel PRs don't conflict and can squash-merge in any order. They leave `assets/addon/manifest.json` alone too: only release PRs write it, so it may be out of date on `main`.
- **Running a dev build from `main`:** `npm start` and `npm run package` run `node tools/addon/build-manifest.mjs` first (with an out-of-date manifest the app keeps the addon you already have and says it is installed). Don't commit the `manifest.json` they rewrite.
- **Wave closing PR:** once the wave's PRs are merged, open one small PR that bumps the version, adds one `CHANGELOG.md` entry with a line per change, and bumps `SERVER_CHANGED_IN` if needed (below).

1. **Bump the version** and run `node tools/addon/build-manifest.mjs`; the PR preflight refuses a stale `manifest.json`. If it changed, addon files changed since the last release: bump the addon version too (see the addon release below), run it again and commit it. Update `"version"` in `release/app/package.json` (line 3, not the root `package.json`) and `release/app/package-lock.json` (lines 3 and 9) to the next number, e.g. `1.4.0` -> `1.4.1`.
   - If any PR in the wave changed a file listed in `guild-cloud-server/server-files.txt`, also bump `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts` to this release's version so apps show "The guild server needs an update" until `update-server.cmd` runs. (Every new server module must be listed in `server-files.txt`; a test checks.)
2. **Add a changelog entry** at the top of `CHANGELOG.md`.
3. **Build it.** Squash-merge the closing PR, then on GitHub go to **Actions -> Release -> Run workflow** on `main`. It takes roughly 10-20 minutes. At the very end it creates a **test version**: a pre-release called `v<version>` with four files attached: the installer, its `.blockmap`, `latest.yml` and `server-files.sha256`. Make live only a release that shows all four; without `latest.yml` installed apps can't update, and without `server-files.sha256` the guild server updater refuses the release. Don't upload or replace files on a release by hand: the server updater only trusts a checksum list that the workflow uploaded.
   - If the addon changed since the last `v*` or `addon-v*` release, bump the addon version too (see the addon release below); the pre-flight check refuses otherwise, because WoW players would never be told to restart. It also refuses a stale `manifest.json`, addon files that disagree on the version, and a `package-lock.json` that still has the old one.
   - If the run fails at "Pre-flight checks", the error message says what to fix (usually the version wasn't bumped).
   - If an addon PR merged after the closing PR's checks ran, the manifest is stale: open a small PR titled "Release X: refresh the addon manifest" with the rebuilt `manifest.json`.
   - The tag is made right away, so a version number is used once. To fix something you found while testing, release the next number; the test version you skip can stay.
4. **Test it.** In the Toolkit, open **Updates**, switch on **Offer me test versions** (once per PC, owner only), press **Download** next to the test version, then **Restart to update**. Check sign-in, playback and one upload. The guild server and everyone else stay on the published version, so a change that needs the new server can't be tested this way. The Toolkit also installs the addon it carries: with a newer addon than the guild's, a ready check calls everyone else's addon out of date, so don't bring one to a raid.
5. **Make it live & update the server.** This needs Evi's OK for that exact version, whoever does it. On the **Releases** page edit the release, untick **Set as a pre-release**, tick **Set as the latest release** and click **Update release**; or `gh release edit v<version> --prerelease=false --latest`. (Claude's cloud sessions may not change releases: Evi or Antigravity does this step.) Raiders get the prompt the next time their app starts, or within 24 hours. Don't change the tag: the guild server updater refuses the release if it points anywhere but the commit it was built from (its `server-files.sha256` names that commit). When server files changed, press **Update server** on the Updates page (owner only; [one-time setup](GuildCloudServer.md#updating-the-server)) or run `update-server.cmd` on the server PC; it installs only the files in `server-files.txt` and rolls back if `/health` doesn't answer.

Release Thursday-Sunday. A broken build that goes out Monday afternoon
lands right before raid.

## Releasing the WoW addon on its own

The Room Forty addon (`assets/addon/`) can ship without a Toolkit build. Toolkits 1.9.194+ check GitHub at startup and every 30 minutes (**Check now** in the Addon card of the **Updates** page does it at once), download the newest `addon-v<version>` release, check every file against its checksums, install it, and tell the raider to `/reload` (or to restart WoW when files were added or removed, or a `.toc` changed).

1. **Addon release PR:** bump `## Version` in **every** `.toc` (`RoomForty`, `RoomForty_Auras`, `RoomForty_Loot`, `RoomForty_QoL`, `RoomForty_Reminders`, `RoomForty_Timers`) and `RF.VERSION` in `RoomForty/Init.lua`, run `node tools/addon/build-manifest.mjs` (it names any file you missed), and add a section to `docs/ADDON_CHANGELOG.md`. If the addon needs something only a newer Toolkit writes (for example a new `Data.lua` field), raise `## X-RoomForty-MinToolkit` in `RoomForty.toc`: older Toolkits then skip the release and say the Toolkit needs updating.
2. **Merge it, then run Actions > Addon Release** on `main` (about 2 minutes). If another addon PR merged in between and the manifest is stale, fix it in a small PR titled "Addon release X: refresh the addon manifest". Its pre-flight refuses to run unless the version is new, higher than the last addon release and not older than the addon in the last Toolkit release, every version spot agrees, the changelog has notes for it, and every addon check passes.
3. **It is live at once.** There is no draft or Publish step. The release is a **pre-release** and never "latest", so the app updater and `update-server.cmd` (which both read the latest release) keep seeing Toolkit releases only. Don't untick "pre-release" or mark an addon release as latest.

A bad addon release can't be pulled back: release a higher version with the fix (or the previous code). A Toolkit release still carries the newest addon too, and a raider's Toolkit uses whichever of the two is newer.

## The sound pack

`assets/addon-sounds/RoomForty_Sounds/` is a second addon with the voice clips and alert sounds. It is too large for an addon release, so it **ships only with a Toolkit release**; the app installs it next to the addon, and only when it changed.

To change it:

1. Add, replace or remove `.ogg` files in `Voice/` or `Alerts/`.
2. Update `tools/addon/sounds/voice.json` or `alerts.json` to match (every file has one entry).
3. Bump `PACK_VERSION` in `tools/addon/build-sounds.mjs`.
4. Run `node tools/addon/build-sounds.mjs` and commit what it wrote.

Raiders must **restart WoW** to hear new files; `/reload` isn't enough. A new WoW `## Interface` number in the addon makes `build-sounds.mjs --check` fail until the pack is rebuilt, and raiders only get the rebuilt pack with a Toolkit release.

## If a release is bad

Publish a new version with the fix (or the previous code) and a higher
version number. The updater never moves to a lower version, so you can't
"un-release" by deleting the bad one. Delete it anyway so nobody new
downloads it.

## Building on your own PC (optional, for debugging)

```
git clone https://github.com/Evi-Git/RoomFortyRecorder
cd RoomFortyRecorder
npm install
npm run package
```

`npm run package` rewrites `assets/addon/manifest.json` to match your files; don't commit it.

The installer lands in `release\build`. Production builds point at
`https://roomfortyrecorder.com` automatically (see
`.erb/configs/webpack.config.base.ts`). Don't set the `WCR_CLOUD_*`
environment variables to empty values, because an empty value overrides
that default and breaks sign-in.

## Pulling in fixes from the original Warcraft Recorder

This app is based on [aza547/wow-recorder](https://github.com/aza547/wow-recorder).
When WoW or OBS changes break recording, or a new raid tier needs new boss
data, the fix usually lands there first.

The **Upstream sync** workflow checks for new upstream changes every Thursday
(or run it any time from **Actions -> Upstream sync -> Run workflow**):

- **It opens a pull request** called "Merge upstream Warcraft Recorder" when
  the changes merge cleanly. The version number and changelog are sorted out
  automatically. Skim the list of changes, click **Merge pull request**, then
  do a normal release (above), noting "Merged Warcraft Recorder x.y.z" in the
  changelog.
- **It opens an issue** when upstream changed the same lines this fork
  changed (usually cloud sign-in or upload code). Nothing is changed. Attach
  this repo to a Claude session and ask it to merge upstream; it's the same
  job as the first merge in October 2026.
- It does nothing if upstream hasn't changed.

To merge by hand instead:

```
git remote add upstream https://github.com/aza547/wow-recorder
git fetch upstream
git merge upstream/main
```

### Why this works

RoomFortyRecorder was originally a plain copy of Warcraft Recorder, with no
shared git history, so git couldn't merge between them. The commit "Link
history to upstream Warcraft Recorder" records the upstream commit it was
copied from (`0566da1`, 3 Sep 2026), so merges only bring in newer changes.
Don't squash or rebase that commit away.

## Licence

The app is GPL v2 (see `LICENSE`), inherited from Warcraft Recorder. Keep
the licence file and the original copyright notices, and keep this
repository public. Publishing the source here is how you meet the GPL's
source requirement.
