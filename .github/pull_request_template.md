## Summary

- <!-- Concise bullet list of what changed and why -->

## Cross-Model Handoff

- **Built by:** <!-- Claude (Fable/Opus) | Antigravity (Neon) | Maintainer -->
- **Touches `guild-cloud-server/server-files.txt` files?** <!-- No | Yes (needs `SERVER_CHANGED_IN` bump in the wave release PR) -->
- **Trade-offs & risks:** <!-- Key design choices, edge cases, or assumptions -->
- **Reviewer focus areas:** <!-- Specific files, state transitions, or races for adversarial cross-review -->

## Invariants Checked (`CLAUDE.md`)

- [ ] No version bump or `CHANGELOG.md` edit (unless this is the dedicated wave-release PR)
- [ ] No secrets, raider names, real `.log.gz` snippets, or private screenshots included
- [ ] React Compiler mutable-cache safety checked (`'use no memo'` or `useSyncExternalStore` if reading module-level caches)
- [ ] Server routes / auth checked (`routes.mjs`, `permissions.mjs`, `ownerAlways` vs `viewAs`, `IMPLIES`, `server-files.txt`) — *if server touched*
- [ ] Renderer conventions checked (`PREF` registry, Design A tokens, `text-error-text`, `States.tsx` `data-state`, `clock.ts`) — *if renderer touched*

## Verification

- [ ] `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.ci.json`
- [ ] `npx eslint src --ext .ts,.tsx --max-warnings 0`
- [ ] `npx jest src/__tests__/parsing src/__tests__/renderer src/__tests__/main src/__tests__/cloud`
- [ ] `cd guild-cloud-server && node --test`
- [ ] Local UI / harness check (`tools/harness/`) — *if applicable*
