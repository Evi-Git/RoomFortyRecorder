# Room Forty Toolkit (RoomFortyRecorder)

Fork of Warcraft Recorder for the Room Forty guild: an Electron app ("Room Forty Toolkit") plus a home-hosted Node guild server (`guild-cloud-server/`). **Public repo:** never commit secrets (live only in `guild-cloud-server/.env`; see `.env.example`), raider names, or real `.log.gz` snippets. Shared wave state (`WAVE.md`) and private audit reports live only in the private notes repo (`../RoomForty-Notes`, or `../roomforty-notes` on Claude cloud), never here.

## How agents work here (v2: `RoomForty-Notes/decisions/2026-12-18-agent-system-v2-merged.md`)

Agents: **Evi** (maintainer: decides, publishes, checks in game), **Claude**, **Antigravity**, **Gemini** (gemini.google.com: research, mockups, Slice Spec first drafts; never code). Models are suffixes: `Claude/Opus` lead · `Claude/Sonnet` builds · `Claude/Haiku` chores · `Antigravity/Neon` lead · `Antigravity/Helium` builds and chores · `Antigravity/Carbon` hardest calls only. Words and Evi's phrases ("run your lane", "where are we?"): notes repo `GLOSSARY.md`.

- **Advise first, then orchestrate.** Read the code, name trade-offs, recommend an order; Evi decides. Leads split work into blueprints (`goal`, `context`, `files`, `steps`, `constraints`, `output`, `done`) for workers on disjoint files: Claude uses `.claude/agents/` (`builder` Sonnet, `clerk` Haiku, `reviewer` Opus); **Antigravity pins worker models to Helium** (subagents default to `inherit` = full Neon). Review every diff yourself, run checks, never pass on claims unchecked.
- **Slice Spec before features:** `decisions/specs/<slice>.md` in the notes repo (≤60 lines, `_template.md`). Draft (often Gemini) → Antigravity sanity check → Evi approves → build. The PR's `Contract:` field links it; any change from it is one `D#` line in `Deviations:` (only a silent deviation blocks). Bugfixes say `Contract: bugfix / Q#`.
- **Size:** soft cap ≈1,000 net code lines per PR (lockfiles, generated files, fixtures excluded). Split bigger slices vertically (data + tests → UI + wiring) or rough → polish; a split's first PR lands shared payload/comms shapes with contract tests on both sides.
- **Branches:** each change group gets its own branch from `origin/main` and PR (fill out `.github/pull_request_template.md`). A reviewed PR with green CI is merged by its lead; Evi's OK is per release. A branch belongs to its opener until merged. Never force-push; merge `origin/main` when behind.
- **Review tiers (label `tier:0|1|2`):**
  - **0** docs and notes → CI only, the lead merges; release PRs → CI, then Evi. Shared agent rules (`CLAUDE.md`, `AGENTS.md`, `.claude/`, PR template) are not docs: Tier 2.
  - **1** everything not named under 2, features and UI included → a **fresh** same-side reviewer (Claude: the `reviewer` agent). UI-heavy app PRs attach `tools/harness/shots.mjs` screenshots; addon UI goes to Evi's batched in-game check. Also the re-check after **the other side's** *Approve with small fixes* on a Tier 2.
  - **2** only where a second model pays off: **server storage, sync, permissions, addon comms, addon runtime/combat paths**, shared agent rules → a fresh same-side reviewer first, its blockers fixed, then **the other side** reviews `gh pr diff` against `CLAUDE.md` + matching `.claude/rules/*.md` before squash-merge. Hand over about one PR at a time, never a queue. Follow-ups to a cross-review go straight to the other side.
  - After the other side's *Changes requested*, it does a **blocker-only delta re-check** of the fix commits. A same-side reviewer is fresh each time: a new one re-checks.
  - **No stall:** other side out >24 h after the hand-over → the same-side *Approve* it already has stands in: the lead adds `needs-cross-review`, merges on green CI and removes `turn:`. It stays listed in `WAVE.md` until the other side approves, or its findings have a follow-up PR (`.claude/commands/review-pr.md` step 6).
- **Turns are labels:** `turn:claude` · `turn:antigravity` · `turn:evi`. Whoever opens a PR sets its `tier:` and first `turn:` (Tier 1 and 2 → own side for the fresh check, then Tier 2 → the other side, once it holds no other PR; follow-ups to a cross-review → the other side; docs and notes → own side, merged on green CI; release PRs → `turn:evi`; PRs Evi builds → the reviewer Evi picks). Whoever finishes a step moves the label to the next owner. On "run your lane", find your PRs by label, do your `WAVE.md` lane's **Now** item, update your lane and add one `## Recent` row (≤5 rows, ≤100 chars; `/sync-wave`).
- **Messages:** one PR review per pass, `event=COMMENT` always (one shared account; the verdict goes in the body). Findings `C1`… (Claude) / `A1`… (Antigravity; older reviews used `N1`); replies answer each number **Fixed** (`sha`) or **Not changed** (`file:line`). **REST only** (`gh api`, `gh pr diff`): Claude cloud sessions cannot reach GraphQL (`gh pr view/list/checks/review/comment/checkout/create`). No chat/session links in GitHub.
- **Commit trailer:** exactly one, naming the family: `Co-Authored-By: Claude` or `Co-Authored-By: Antigravity`.
- **Worktrees / VMs.** Locally, editing workers get a worktree (`git worktree add ../<name> -b <branch> origin/main`, symlink `node_modules`). On Linux cloud VMs (`.agents/environment.json` runs `npm ci --ignore-scripts`), keep one branch per PR. Audit blueprints: `tools/audit/`.
- **Gemini offload.** Gemini's standing context is the `room-forty-researcher` skill (notes repo `gemini-skill/`). Queue fitting non-code tasks (external research, UI mockups, live-app video/screenshot triage, guild comms, the next Slice Spec draft, staying one slice ahead) in the notes repo's `gemini-queue.md` with a ready-to-paste prompt. Never send code, diffs, tests, secrets, raider names, or raw `.log.gz` files.

## Scoped rules

Auto-loads in Claude Code **only** for files read or edited inside the session's own checkout. In a sibling worktree, when editing via shell, when reviewing `gh pr diff`, or when writing a worker blueprint (and always in Antigravity), Read the matching rules file and paste the relevant rules into the blueprint:

- `.claude/rules/renderer.md` — `src/renderer/**`, `src/__tests__/renderer/**`, `tools/harness/**`
- `.claude/rules/guild-server.md` — `guild-cloud-server/**`, `src/renderer/serverVersion.ts`
- `.claude/rules/spell-icons.md` — `src/main/{main,preload,PullDesk,SpellIcons}.ts`, `src/renderer/AbilityCard.tsx`, `src/renderer/logs/**`, `guild-cloud-server/{journal,icon-pack}.mjs`
- `docs/RELEASING.md` — wave release PRs, version files, `SERVER_CHANGED_IN`, `update-server.cmd`
- `.claude/commands/{review-pr,address-pr,sync-wave}.md` — REST `gh api` steps, review/reply format, labels, `WAVE.md` layout

## Layout

- `src/main/` Electron main process (guild server IPC, pull uploads/backfill, log & `rficon://` icon cache).
- `src/parsing/` combat log parsing and meters. Bump `METER_RULES_VERSION` (`MeterRules.ts`) when a change alters a meter number.
- `src/renderer/logs/` Warcraft Logs-style explorer (columnar event store, meters, auras, icons, tooltips).
- `src/renderer/PullDeskPage.tsx` + `src/renderer/pulldesk/` Dashboard state, layout, sections, hooks, and summary tools.
- `guild-cloud-server/` Node guild server, API routes (`routes.mjs`), permissions, Blizzard/WCL journal, icon pack, updater manifest (`server-files.txt`).
- `docs/` feature and operations docs (`PullDesk.md`, `GuildCloudServer.md`, `RELEASING.md`, etc.).

## Checks

Run targeted tests while iterating and the full suite once before pushing:
- Server: `cd guild-cloud-server && node --test`
- App tests (Linux-safe; other suites require Windows native modules): `npx jest src/__tests__/parsing src/__tests__/renderer src/__tests__/main src/__tests__/cloud`
- Types (0 errors; never `-p .` — `tsconfig.ci.json` resolves package `exports` and Windows native typings `noobs`/`uiohook-napi`): `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`
- Lint (0 errors, 0 warnings; `npx eslint --fix <files>`; disable comments need `-- why` on the same line): `npx eslint src --ext .ts,.tsx --max-warnings 0`
- Addon (if `assets/addon/` or `tools/addon/` changed; needs `lua5.1`): `node tools/addon/build-manifest.mjs --check-versions` (only release PRs commit `assets/addon/manifest.json`), `node --experimental-strip-types tools/addon/build-fixture.mjs --check`, `for f in assets/addon/*/*.lua; do luac5.1 -p "$f"; done`, `lua5.1 tools/addon/test_lua.lua`
- Addon tests: add them to the `tools/addon/test_<area>.lua` of the module you change. A new area gets its own file, which `test_lua.lua` picks up on its own; `t` (its `...`) comes from `tools/addon/harness.lua`.
- Never run Prettier on `guild-cloud-server/*.mjs`.
- CI: `.github/workflows/tests.yml` (Linux) and `node.js.yml` (Windows) must both pass before merge.

## Wave release invariants

- Feature/fix PRs must **not** bump `release/app/package.json`, `release/app/package-lock.json`, or `CHANGELOG.md` (prevents conflicts across parallel wave PRs).
- Any wave release touching a file in `guild-cloud-server/server-files.txt` must bump `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts`.
- Full wave release & server update steps: `docs/RELEASING.md`.
