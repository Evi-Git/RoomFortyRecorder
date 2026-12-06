---
paths:
  - "src/renderer/**"
  - "src/__tests__/renderer/**"
  - "tools/harness/**"
---

# Renderer & UI Rules

## React Compiler
The renderer build runs `react-compiler-webpack`. It memoizes reads of module-level mutable state (e.g. a `Map` filled later) by props, so components reading such caches during render miss updates on re-render. Add `'use no memo'` in those files (see `logs/SpellIcon.tsx`, `AbilityCard.tsx`) or use `useSyncExternalStore`. Any browser harness must also run `babel-plugin-react-compiler`.

## UI conventions (Design A — Brass & Walnut)
- **Design system:** claude.ai artifact "Room Forty Toolkit: design system (A, Brass & Walnut)" (https://claude.ai/artifact/N1NMs7m5eF4ZX2uAg3kYDh). Read its README before restyling a page.
- **Text colours:** `text-foreground-lighter` (#E6DED1) is main text; `text-foreground` (#958C83, 5.2:1 on `panel`) is muted (labels, help). Don't fade either with opacity. Error text on dark surfaces: `text-error-text` (not `text-error`, which is 2:1).
- **Surface colours:** Tailwind tokens, not hex — `walnut` (page), `panel`, `panel-deep`, `panel-raised`, `panel-line`, `brand` (brass). Literal colours for charts/MUI live in `renderer/brand.ts`.
- **Headers & tabs:** `components/PageHeader/PageHeader.tsx` (`PageHeader`, `UnderlineTabs`), serif (`font-display`) headings, brass underline on active tab.
- **Settings rows:** `components/SettingsCard/SettingsCard.tsx` (`SettingsSection`, `SettingRow`, `useScopedIds` for unique IDs when two tabs mount).
- **Loading / empty / error:** `components/States/States.tsx` (`LoadingState`, `Skeleton`, `EmptyState`, `ErrorState` with Try again + Copy details; format errors via `renderer/friendlyError.ts`). They set `data-state="loading|empty|failed"` for harness waits.
- **Times of day:** `renderer/clock.ts` (12-hour, PC's time zone).
- **Preferences:** `renderer/prefs.ts` (`local` / `session` stores that never throw, `PREF` registry — add new keys there). No direct `localStorage` / `sessionStorage` anywhere else (`prefs.test.ts` checks). Never rename an existing key (resets it for users).
- **Class colours:** `getWoWClassColor` / `logs/format` `classColor` from `renderer/classColors.ts` (readable tints, not raw Blizzard hex).
- **Pull lists:** `renderer/resets.ts` (`isReset`, <10 s; `useShowResets` shared toggle) and `components/BossBar/BossBar.tsx`.
- **Jump to Logs:** `logs/openTarget.ts` (`setLogsTarget`, open Logs tab; Logs calls `takeLogsTarget` on mount).

## Browser harness (`tools/harness/`)
Builds renderer pages with esbuild + React Compiler and mocked `window.electron.ipcRenderer`, driven by Playwright (dev only, never shipped; keep real `.log.gz` files out of the repo):
- `node tools/harness/build.mjs`
- `node tools/harness/smoke.mjs --log <pull.log.gz>`
- Full app (`?entry=app`) against local guild server seeded with logs: `node tools/harness/shots.mjs --logs <folder> --out <dir>` (`scenes.mjs`). Use it to check UI changes before a PR; see `tools/harness/README.md`.
