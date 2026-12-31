## Summary

- <!-- Concise bullet list of what changed and why -->

## Contract

- **Contract:** <!-- decisions/specs/<slice>.md (features) | bugfix / Q# | review fixes #<n> A#/C# | chore -->
- **Deviations:** <!-- none | D1: moved X because Y (one line each; only a silent deviation blocks) -->
- **Tier:** <!-- 0 (docs, notes: CI only; release: CI, then Evi) | 1 (fresh same-side reviewer) | 2 (server storage, sync, permissions, addon comms/combat, shared agent rules: the other side too) -->
- **Size:** <!-- net code lines, excluding lockfiles, generated files and fixtures (soft cap ≈1,000) -->

## Handoff

- **Built by:** <!-- Claude/Opus | Claude/Sonnet | Antigravity/Neon | Antigravity/Helium | Evi -->
- **Touches `guild-cloud-server/server-files.txt` files?** <!-- No | Yes (needs `SERVER_CHANGED_IN` bump in the wave release PR) -->
- **Trade-offs & risks:** <!-- Key design choices, edge cases, or assumptions -->
- **Reviewer focus areas:** <!-- Specific files, state transitions, or races for the adversarial review -->

## Invariants Checked (`CLAUDE.md` + `.claude/rules/`)

- [ ] No version bump (`release/app/package*.json`) or `CHANGELOG.md` edit (unless this is the dedicated wave-release PR)
- [ ] No secrets, raider names, real `.log.gz` snippets, or private screenshots included
- [ ] Checked against `CLAUDE.md` + matching `.claude/rules/*.md` (`renderer.md`, `guild-server.md`, `spell-icons.md`)

## Verification

- [ ] `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`
- [ ] `npx eslint src --ext .ts,.tsx --max-warnings 0`
- [ ] `npx jest src/__tests__/parsing src/__tests__/renderer src/__tests__/main src/__tests__/cloud`
- [ ] `cd guild-cloud-server && node --test`
- [ ] Addon: the four addon checks in `CLAUDE.md` › Checks (manifest, fixture, `luac5.1 -p`, `test_lua.lua`) — *if `assets/addon/` or `tools/addon/` changed*
- [ ] UI-heavy app change: `tools/harness/shots.mjs` screenshots attached — *if applicable*
- [ ] Addon UI change: added to Evi's batched in-game check in `WAVE.md` — *if applicable*
