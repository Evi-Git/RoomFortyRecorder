# Room Forty Toolkit (RoomFortyRecorder)

Fork of Warcraft Recorder for the Room Forty guild: an Electron app ("Room Forty Toolkit") plus a home-hosted Node guild server (`guild-cloud-server/`). **Public repo:** never commit secrets (they live only in `guild-cloud-server/.env`; see `.env.example`), raider names, or real `.log.gz` snippets.

## How models work here (advise, orchestrate, cross-audit)

The main model (**Fable/Opus** in Claude, **Neon** in Antigravity) advises and orchestrates; the **peer family** runs read-only adversarial reviews and audits to cover blind spots.

- **Advise first.** Read the code, name trade-offs and risks, recommend an order; the maintainer decides.
- **Orchestrate & verify.** Map the code and write bounded blueprints for workers (Claude: Sonnet for fast execution on disjoint files, Opus for deep judgment/reviews; Antigravity: read-only `research` + bounded workers). Review every diff yourself, run checks, never pass on claims unchecked. Do small or judgment-heavy tasks directly.
- **Branch & PR handoff.** Each change group gets its own branch from `origin/main` and PR (fill out `.github/pull_request_template.md`). Never share uncommitted edits; a branch belongs to its opener until merged. Never force-push — merge `origin/main` when behind.
- **Cross-model messaging (GitHub + `../RoomForty-Notes/WAVE.md`).**
  - Reviews are one PR review per pass (`event=COMMENT` always — both models post under the same account, so the verdict goes in the body), findings numbered `N1`… (Neon) / `C1`… (Claude); replies answer each number **Fixed** (`sha`) or **Not changed** (`file:line`).
  - Use **REST only** (`gh api`, `gh pr diff`): Claude cloud sessions cannot reach GitHub GraphQL (`gh pr view/list/checks/review/comment/checkout/create`).
  - Keep `../RoomForty-Notes/WAVE.md` compact (≤60 lines, live state only, 1-line Handoff Log rows, history archived to `archive/`; see `/sync-wave`). Do not link chat/agent sessions in GitHub; end commits with one `Co-Authored-By:` naming the model family.
- **Worktrees / VMs.** Locally, editing workers get a worktree (`git worktree add ../<name> -b <branch> origin/main`, symlink `node_modules`). On Linux cloud VMs (`.agents/environment.json` runs `npm ci --ignore-scripts`), keep one branch per PR. Keep agent counts modest; see `tools/audit/` for audit blueprints.

## Scoped rules (loaded by path in Claude; read on demand in Antigravity)

| Area | File | Covers |
| --- | --- | --- |
| Renderer & UI | `.claude/rules/renderer.md` | React Compiler (`'use no memo'`), Design A tokens, `PREF`, `States.tsx`, `clock.ts`, `tools/harness/` |
| Guild server | `.claude/rules/guild-server.md` | `routes.mjs` auth table, `ownerAlways` vs `viewAs`, `IMPLIES`, `server-files.txt`, `SERVER_CHANGED_IN`, no Prettier |
| Spell icons | `.claude/rules/spell-icons.md` | Spell ID -> icon name & image resolution chain, log prefixes |
| Releasing | `docs/RELEASING.md` | Wave release PRs, version files, `SERVER_CHANGED_IN`, `update-server.cmd` |
| PR & wave ops | `.claude/commands/{review-pr,address-pr,sync-wave}.md` | Exact REST `gh api` steps, review/reply format, `WAVE.md` compaction |

## Layout

- `src/main/` Electron main (`PullDesk.ts` IPC/uploads/log & `rficon://` cache, `SpellIcons.ts`, `PullBackfill.ts`).
- `src/parsing/` combat log parsing (`LogEvents.ts`, `PullMeters.ts` + `DAMAGE_REDUCTION`, `PullLogCapture.ts`). Bump `METER_RULES_VERSION` (`MeterRules.ts`) when a change alters a meter number.
- `src/renderer/logs/` Logs explorer (`store.ts`, `query.ts`, `MeterView.tsx`, `LogsExplorer.tsx`, `SpellIcon.tsx`, `talents.ts`).
- `src/renderer/PullDeskPage.tsx` + `src/renderer/pulldesk/` Dashboard layout/state, hooks (`usePullList`, `usePullReport`), `pulldesk/summary/`.
- `guild-cloud-server/` `server.mjs`, `pulldesk.mjs`, `journal.mjs`, `icon-pack.mjs`, `routes.mjs`, `permissions.mjs`, `server-files.txt`.
- `docs/` `PullDesk.md`, `GuildCloudServer.md`, `RELEASING.md`, feature docs.

## Checks

Run targeted tests while iterating and the full suite once before pushing:
- Server: `cd guild-cloud-server && node --test`
- App tests (Linux-safe; other suites require Windows native modules): `npx jest src/__tests__/parsing src/__tests__/renderer src/__tests__/main src/__tests__/cloud`
- Types (0 errors; never `-p .` — `tsconfig.ci.json` resolves package `exports` and Windows native typings `noobs`/`uiohook-napi`): `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`
- Lint (0 errors, 0 warnings; `npx eslint --fix <files>`; disable comments need `-- why` on the same line): `npx eslint src --ext .ts,.tsx --max-warnings 0`
- Never run Prettier on `guild-cloud-server/*.mjs`.
- CI: `.github/workflows/tests.yml` (Linux) and `node.js.yml` (Windows) must both pass before merge.

## Wave release invariants

- Feature/fix PRs must **not** bump `release/app/package.json` or edit `CHANGELOG.md` (prevents conflicts across parallel wave PRs).
- Any wave release touching a file in `guild-cloud-server/server-files.txt` must bump `SERVER_CHANGED_IN` in `src/renderer/serverVersion.ts`.
- Full wave release & server update steps: `docs/RELEASING.md`.
