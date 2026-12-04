# Room Forty Toolkit (RoomFortyRecorder)

Fork of Warcraft Recorder for the Room Forty guild: an Electron app ("Room
Forty Toolkit") that records raids, plus a home-hosted Node guild server
(`guild-cloud-server/`). The repo is **public**: never commit secrets. They
live only in the server's `.env` (see `guild-cloud-server/.env.example`).

## How models work here (advise, orchestrate, cross-audit)

The main conversation model — **Fable** (otherwise **Opus**) in Claude, or
**Neon** in Antigravity — is the **advisor and orchestrator**, not the bulk
worker. **Fable/Claude and Neon work as symmetric peers:** either family can
orchestrate and build a wave, and the *other* family does adversarial review
and independent audits to cover blind spots.

- **Advise first.** Read the code, say what you'd do and why, name the
  trade-offs and risks, and recommend an order. The maintainer decides.
- **Orchestrate the build.** Map the code and write a complete blueprint for
  each piece (goal, context, files, steps, constraints, output format, what
  done looks like), then hand it to subagents:
  - In Claude: **Sonnet** for fast, well-defined execution (one worker per
    group of changes that touch different files, several in parallel);
    **Opus** for deep reasoning, hard judgment calls, and read-only
    adversarial diff reviews.
  - In Antigravity: read-only `research` subagents for parallel audits and
    codebase mapping, and worker subagents for bounded implementation.
- **Cross-model review & handoff.** Keep branches and PRs as the handoff
  boundary between Fable and Neon — never have both edit the same uncommitted
  working tree. Fill out the **Cross-Model Handoff** section of
  `.github/pull_request_template.md` when opening a PR. Before squash-merging
  a PR built by one family, have the other run a read-only adversarial review
  over `gh pr diff` against the invariants in this file and post findings on
  the PR (Claude Code: `/review-pr <n>`, `/address-pr <n>`). Shared wave
  state (`WAVE.md`) and private audit reports live in the private companion
  notes repo (`../RoomForty-Notes`, synced via `/sync-wave`), never in this
  public repo.
- **Talking across models.** Neither model sees the other's chat, so every
  message goes through GitHub or `WAVE.md`:
  - Reviews are one PR review per pass, findings numbered with the
    reviewer's prefix (`N1`… from Neon, `C1`… from Claude); the author's
    reply, also posted as a PR review, answers each number **Fixed** (SHA) or
    **Not changed** (`file:line`). Always `event=COMMENT`: both models post
    as the same GitHub account, which can't request changes on its own PR,
    so the verdict goes in the body.
  - Neither model is notified when the other posts. Whoever just posted adds
    a line to the `WAVE.md` Handoff Log ("#N ready for review", "#N review
    posted", "#N fixes pushed"), and the maintainer tells the other model
    which PR to look at.
  - Use the REST API (`gh api …`, `gh pr diff`): Claude's cloud sessions
    can't reach GitHub's GraphQL API (`gh pr view/list/checks/review/comment/
    checkout/create`). Don't force-push: merge `origin/main` into a branch
    that's behind.
  - A branch belongs to the model that opened it until its PR merges; the
    other one reviews it but doesn't push to it.
  - Nothing in GitHub links to a chat or agent session; commits end with
    one `Co-Authored-By:` line naming the model family, no session links.
- **Verify, then merge.** Review every worker's diff yourself, run the checks
  below, send fixes back to the same worker, and only then open the PR.
  Never pass on a worker's claim unchecked.
- **Do it yourself** when the task is small, or when it needs judgment that
  can't be written into a blueprint.
- Locally, workers that edit get their own git worktree
  (`git worktree add ../<name> -b <branch> origin/main`, with `node_modules`
  symlinked). On Linux cloud VMs (`.agents/environment.json` runs
  `npm ci --ignore-scripts`), keep one branch per PR without relying on
  branched workspaces. Tell each worker to save its output as it goes. Keep
  agent counts modest. `tools/audit/` has a worked blueprint and lessons.

## Layout

- `src/main/` Electron main process. `PullDesk.ts` (guild server IPC,
  pull uploads, full-log cache, `rficon://` icon cache), `SpellIcons.ts`
  (spell ID -> icon name, disk cache; guild server first, then Wowhead),
  `PullBackfill.ts`.
- `src/parsing/` combat log reading: `LogEvents.ts` (one line -> fields),
  `PullMeters.ts` (meters, `DAMAGE_REDUCTION` table), `PullLogCapture.ts`.
  Bump `METER_RULES_VERSION` (MeterRules.ts) when a change alters a meter
  number.
- `src/renderer/logs/` the Logs page (Warcraft Logs-style explorer):
  `store.ts` (columnar event store), `query.ts` (meters, auras, mitigation
  estimate, ability grouping), `MeterView.tsx`, `LogsExplorer.tsx`,
  `SpellIcon.tsx` (icons + tooltips), `talents.ts` (talent/buff damage
  reductions).
- `src/renderer/PullDeskPage.tsx` the Dashboard: state and layout only;
  its sections, hooks (`usePullList`, `usePullReport`) and helpers live in
  `src/renderer/pulldesk/` (night summary, progression and import tools in
  `pulldesk/summary/`).
- `guild-cloud-server/` `server.mjs`, `pulldesk.mjs` (routes), `journal.mjs`
  (Blizzard journal, spell cache, icons, Warcraft Logs names),
  `icon-pack.mjs` (BLP/TGA -> PNG), `server-files.txt` (what the server
  updater installs).
- `docs/` PullDesk.md, GuildCloudServer.md, RELEASING.md.
- Server API routes: every `/api` route is listed in
  `guild-cloud-server/routes.mjs` with the access it needs (`public`,
  `adminSecret`, `member`, `owner`, `ownerAlways`, a capability key, or a list of
  capability keys where any one is enough; `ownerAlways`
  is the owner even while viewing as a role, for the permissions routes: the
  Admin page ignores view-as so the owner can switch back). `handleApi` checks
  that table before any handler runs and answers 404 `Unknown API route` for
  anything not in it, so a new route needs a table entry (and an example in
  the app call-site list in `routes.test.mjs` if the app calls it). The
  handlers keep their own checks too. `analysisEdit` and `watcherManage`
  only count together with `analysisView` (`IMPLIES` in `permissions.mjs`).

## Checks

- Server: `cd guild-cloud-server && node --test`
- App tests: `npx jest src/__tests__/parsing src/__tests__/renderer
  src/__tests__/main src/__tests__/cloud` (the other suites need native
  Windows modules).
- Types: `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`,
  must be 0 errors (the explicit path still works in a checkout whose
  node_modules predate removing the deprecated `tsc` package, which owned
  `.bin/tsc`). Not `-p .`: tsconfig.json's resolution can't follow some
  packages' `exports` maps, so it reports errors that aren't real (editors
  using it show them too). The CI config also points the native Windows
  modules at their real typings: `noobs` at `native/noobs/index.d.ts`,
  `uiohook-napi` at `src/types/ci/uiohook-napi.d.ts`.
- Lint: `npx eslint src --ext .ts,.tsx --max-warnings 0`, must be 0 errors and
  0 warnings. `npx eslint --fix <files>` for formatting. A lint disable
  needs its reason on the same line (`-- why`).
- Don't run Prettier over `guild-cloud-server/*.mjs` (they aren't formatted
  with it).
- CI: `.github/workflows/tests.yml` runs tsc, eslint, the app suites that work on
  Linux (parsing, renderer, main, cloud) and the server tests on every PR;
  `node.js.yml` builds on Windows. Both must pass before merging.

## Releasing (in waves)

Fixes and audit work ship in **waves**: several changes, one version. The
version only has to go up once per published release (the updater installs
only a higher version, and drafts can't be partly published), so a version
per change buys nothing.

1. Each group of changes gets its own branch from `origin/main` and its own
   PR **without** a version bump or CHANGELOG edit, so PRs don't conflict:
   they go through CI side by side and squash-merge in any order (one
   commit per group on `main`).
2. When the wave's PRs are merged, one small PR bumps the version in
   `release/app/package.json` (line 3) and `release/app/package-lock.json`
   (lines 3 and 9), adds one CHANGELOG entry with a line per change, and
   bumps `SERVER_CHANGED_IN` if any wave PR touched a server file (below).
3. Squash-merge it, then run the Release workflow on `main`. It makes a
   **draft** release; the maintainer publishes it.
4. After publishing: the app auto-updates. The server is updated by running
   `update-server.cmd` on the server PC; it installs only the files in
   `server-files.txt` and rolls back if `/health` doesn't answer.

Risky changes (settings migrations, the server updater, anything you'd want
to roll back alone) still get a release of their own.

A new server module must be added to `server-files.txt` (a test checks).

A release that changes any file in `server-files.txt` must also bump
`SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts` to that release's
version: apps then show "The guild server needs an update" until
`update-server.cmd` has been run.

## React Compiler (renderer)

The renderer build runs the React Compiler (`react-compiler-webpack`). It
memoizes reads of module-level mutable state (a `Map` filled later) by the
component's props, so a component that reads such a cache during render
never sees updates, even when it re-renders. Use `'use no memo'` in those
files (as `logs/SpellIcon.tsx` and `AbilityCard.tsx` do), or
`useSyncExternalStore`. A browser test harness must run the compiler too
(babel-plugin-react-compiler) or it won't reproduce these bugs.

## Testing UI changes without the app

`tools/harness/` builds renderer pages for a plain browser (esbuild, with
the React Compiler, and a mocked `window.electron.ipcRenderer`) and drives
them with Playwright: `node tools/harness/build.mjs`, then
`node tools/harness/smoke.mjs --log <a pull's .log.gz>`. See its README for
adding an entry or overriding a mock answer. Dev only; never shipped. Real
pull logs stay out of the repo.

The whole app also runs there (`?entry=app`) against the real guild server
started locally and seeded from a folder of pull logs:
`node tools/harness/shots.mjs --logs <folder> --out <dir>` saves a screenshot
of every page (scenes in `scenes.mjs`, including failure variants). Use it to
check a UI change before a PR. `tools/audit/` describes how a full audit is
run with worker agents.

## UI conventions

- Design system for A (tokens with usage notes, brand book, component
  cards): the claude.ai artifact "Room Forty Toolkit: design system (A,
  Brass & Walnut)", https://claude.ai/artifact/N1NMs7m5eF4ZX2uAg3kYDh.
  Read its README before restyling a page.
- Text colours: `text-foreground-lighter` is the main text (#E6DED1);
  `text-foreground` is the **muted** one (#958C83, 5.2:1 on `panel`) for
  labels and help lines. Don't fade either with opacity. Error text on dark
  surfaces: `text-error-text` (not `text-error`, which is 2:1).
- Settings rows: `components/SettingsCard/SettingsCard.tsx`
  (`SettingsSection`, `SettingRow`, `useScopedIds` for ids that stay unique
  when two tabs are mounted).
- Colours: Tailwind tokens, not hex. `walnut` (page), `panel`,
  `panel-deep`, `panel-raised`, `panel-line` (surfaces and their lines),
  `brand` (brass). Literal colours for charts/MUI live in `renderer/brand.ts`.
- Loading, empty and error states: `components/States/States.tsx`
  (`LoadingState`, `Skeleton`, `EmptyState`, `ErrorState` with Try again and
  Copy details; errors go through `renderer/friendlyError.ts`). They set
  `data-state="loading|empty|failed"` so harness tests can wait on them.
- Times of day: `renderer/clock.ts` (12-hour, the PC's time zone).
- Saved preferences: `renderer/prefs.ts` (`local` / `session` stores that
  never throw, `PREF` registry of every key; add new keys there). No direct
  `localStorage` / `sessionStorage` anywhere else (`prefs.test.ts` checks).
  Don't rename an existing key: that resets it for everyone.
- Design A ("Brass & Walnut everywhere", design canvas "Room Forty Toolkit:
  one visual language"): page titles and view tabs through
  `components/PageHeader/PageHeader.tsx` (`PageHeader`, and `UnderlineTabs`
  for tabs inside a page); serif (`font-display`) headings; brass underline
  for the active tab.
- Class colours: `getWoWClassColor` / `logs/format` `classColor` return the
  readable tints in `renderer/classColors.ts`, not Blizzard's exact values.
- Pull lists: `renderer/resets.ts` (`isReset`, pulls under 10 s;
  `useShowResets`, one switch for every page) and
  `components/BossBar/BossBar.tsx` (fills as the boss loses health).
- Open the Logs page at a pull: `logs/openTarget.ts` (`setLogsTarget`, then
  open a Logs tab; the Logs page calls `takeLogsTarget` on mount).

## Spell icons (how they flow)

Combat logs have spell IDs, not icon names. Icon name: app `SpellIcons`
(disk cache) -> guild server `POST /journal/spells` (Wowhead, Blizzard API,
Warcraft Logs; cached in `journal/spells.json`) -> Wowhead from the PC.
Image (Logs page): `iconImage` IPC -> data: URL from app `userData/icons-v2` -> server
`GET /journal/icon/:name` (icon pack in `GUILD_CLOUD_ICON_DIR` first, then
Blizzard/Wowhead CDNs) -> CDNs directly. App log lines start
`[SpellIcons]` / `[PullDesk]`; server lines start `[journal]`.
