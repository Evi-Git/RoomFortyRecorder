# Room Forty Toolkit (RoomFortyRecorder)

Fork of Warcraft Recorder for the Room Forty guild: an Electron app ("Room Forty Toolkit") plus a home-hosted Node guild server (`guild-cloud-server/`). **Public repo:** never commit secrets (live only in `guild-cloud-server/.env`; see `.env.example`), raider names, or real `.log.gz` snippets. Shared wave state (`WAVE.md`) and private audit reports live only in the private notes repo (`../RoomForty-Notes`, or `../roomforty-notes` on Claude cloud), never here.

## How models work here (advise, orchestrate, cross-audit)

The main model (**Fable/Opus** in Claude, **Neon** in Antigravity) advises and orchestrates; the **peer family** runs read-only adversarial reviews and audits to cover blind spots.

- **Advise first.** Read the code, name trade-offs and risks, recommend an order; the maintainer decides.
- **Orchestrate & verify.** Map the code and write a complete blueprint (`goal`, `context`, `files`, `steps`, `constraints`, `output`, `done`) for each worker (Claude: Sonnet on disjoint files, Opus for deep judgment/reviews; Antigravity: read-only `research` + bounded workers). Tell workers to save output as they go. Review every diff yourself, run checks, send fixes back to the same worker, and never pass on claims unchecked. Do small or judgment-heavy tasks directly.
- **Branch & PR handoff.** Each change group gets its own branch from `origin/main` and PR (fill out `.github/pull_request_template.md`). Never share uncommitted edits; a branch belongs to its opener until merged. Never force-push — merge `origin/main` when behind. **Before squash-merging a PR built by one family, the other family must run a read-only adversarial review over `gh pr diff` against `CLAUDE.md` + matching `.claude/rules/*.md` and post findings on the PR.**
- **Cross-model messaging.**
  - Reviews are one PR review per pass (`event=COMMENT` always — both models share one account, so the verdict goes in the body), findings numbered `N1`… (Neon) / `C1`… (Claude); replies answer each number **Fixed** (`sha`) or **Not changed** (`file:line`).
  - Neither model is notified when the other posts: whoever just posted adds a terse 1-line entry to `WAVE.md`'s Handoff Log (keep `WAVE.md` ≤60 lines, archive history to `archive/`; see `/sync-wave`) and the maintainer tells the other model which PR to look at.
  - Use **REST only** (`gh api`, `gh pr diff`): Claude cloud sessions cannot reach GitHub GraphQL (`gh pr view/list/checks/review/comment/checkout/create`). No chat/session links in GitHub; end commits with one `Co-Authored-By:` naming the model family.
- **Worktrees / VMs.** Locally, editing workers get a worktree (`git worktree add ../<name> -b <branch> origin/main`, symlink `node_modules`). On Linux cloud VMs (`.agents/environment.json` runs `npm ci --ignore-scripts`), keep one branch per PR. Keep agent counts modest; see `tools/audit/` for audit blueprints.
- **Gemini Web (`gemini.google.com`) offload.** The maintainer has a separate weekly quota on `gemini.google.com`. When advising on a wave, drafting a contract, or syncing `WAVE.md`, flag non-code tasks that fit it as `**[Gemini Web: <Mode> | <When>]**` in `WAVE.md` with a ready-to-paste prompt in `gemini-queue.md` (in the private notes repo, noting attachments and target `decisions/` output path). Modes: `Deep Research` (external WoW APIs, third-party schemas, competitor UX, Electron/native-dep research), `Canvas` (pre-contract UI layout prototypes), `Video/UI` (Windows-live screen-recording triage or screenshot UX critiques), `Docs/Comms` (guild release notes, raider guides, visuals). Timing tags: `now`, `before Wave N`, `while in review`, `after release`, `anytime`. Never route repo code edits, git diffs, tests, secrets, or raw `.log.gz` files to `gemini.google.com`.

## Scoped rules

Auto-loads in Claude Code **only** for files read or edited inside the session's own checkout. In a sibling worktree, when editing via shell, when reviewing `gh pr diff`, or when writing a worker blueprint (and always in Antigravity), Read the matching rules file and paste the relevant rules into the blueprint:

- `.claude/rules/renderer.md` — `src/renderer/**`, `src/__tests__/renderer/**`, `tools/harness/**`
- `.claude/rules/guild-server.md` — `guild-cloud-server/**`, `src/renderer/serverVersion.ts`
- `.claude/rules/spell-icons.md` — `src/main/{main,preload,PullDesk,SpellIcons}.ts`, `src/renderer/AbilityCard.tsx`, `src/renderer/logs/**`, `guild-cloud-server/{journal,icon-pack}.mjs`
- `docs/RELEASING.md` — wave release PRs, version files, `SERVER_CHANGED_IN`, `update-server.cmd`
- `.claude/commands/{review-pr,address-pr,sync-wave}.md` — REST `gh api` steps, review/reply format, `WAVE.md` compaction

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
- Never run Prettier on `guild-cloud-server/*.mjs`.
- CI: `.github/workflows/tests.yml` (Linux) and `node.js.yml` (Windows) must both pass before merge.

## Wave release invariants

- Feature/fix PRs must **not** bump `release/app/package.json`, `release/app/package-lock.json`, or `CHANGELOG.md` (prevents conflicts across parallel wave PRs).
- Any wave release touching a file in `guild-cloud-server/server-files.txt` must bump `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts`.
- Full wave release & server update steps: `docs/RELEASING.md`.
