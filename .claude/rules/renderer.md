---
paths:
  - "src/renderer/**"
  - "src/__tests__/renderer/**"
  - "tools/harness/**"
---

# Renderer & UI Rules

## React Compiler
The renderer build runs `react-compiler-webpack`. It memoizes reads of module-level mutable state (e.g. a `Map` filled later) by props, so components reading such caches during render miss updates on re-render. Add `'use no memo'` in those files (see `logs/SpellIcon.tsx`, `AbilityCard.tsx`) or use `useSyncExternalStore`. Any browser harness must also run `babel-plugin-react-compiler`.

## UI conventions (Atmospheric Glass v2.0 — migration in progress)
- **Spec:** `RoomForty-Notes/decisions/2026-12-11-atmospheric-glass-v2-spec.md` (8 colorways, 5 layers, glass modes, motion registry). Brass & Walnut (Design A) is being replaced page by page.
- **Theme engine:** `renderer/theme/colorways.ts` is the only source of colours (spec values; derived tokens; contrast-tested in `__tests__/renderer/theme/`). `theme/appearance.ts` writes `data-theme|mode|glass|motion` + the variables onto `<html>`; Settings > Application > Appearance picks them. Harness: `shots.mjs --query 'theme=warm-linen&glass=solid'`.
- **Text colours:** `text-foreground-lighter` = `--text-primary` (main text); `text-foreground` = `--text-secondary` (labels, help; 4.5:1 on every surface). Don't fade either with opacity. Error text: `text-error-text`.
- **Surface colours:** Tailwind tokens, never hex — `walnut` (page canvas), `panel` (surface), `panel-deep`, `panel-raised` (surface-2), `panel-line` (lines/borders only), `row-selected` (selected rows + accent bar; class colours only reach 4.5:1 here, never on `panel-line`), `brand` (the colorway accent). Strings for inline styles/SVG: `renderer/brand.ts` (CSS variable references; not for canvas or colour maths). Light colorways exist: no white/black literals for text or surfaces.
- **Glass (layer 4 only):** `.glass-chrome`, `.glass-hud`, `.vod-hud-chip`, `.vod-hud-bottom`, `.glass-overlay`, `.overlay-backdrop` (theme/theme.css). Never blur or make translucent a data surface (tables, parser queues, skeletons, dense cards). Never hard-code `blur()`.
- **Shell & overlays (7.3):** two-column flex shell: the sidebar (`--sidebar-width`/`-collapsed`, 232/64) owns the full left height with brand emblem + visible fold/unfold control on top and the §6 bar↔ring `SidebarUploadWidget`; the main column is `flex-col` with an **in-flow** top bar (`--topbar-height`, 48px; `RendererTitleBar` wraps `TabStrip`, view-as pill, window buttons) at `z-20` above the `flex-1 min-h-0 isolate z-0` tab panes. Both `.glass-chrome`. Pages need **no** `pt-[var(--topbar-height)]` padding and paint no canvas fill on their root (the `<html>` canvas + ambient washes show through). Overlay motion classes in `theme/motion.css`: `ag-backdrop` (+ `.overlay-backdrop`), `ag-modal` (dialogs, palette), `ag-drawer`, `ag-pop` (fade-only popovers/menus/selects/tooltips), `ag-toast` + `ToastHairline`, `ag-float-in`, `ag-seg-thumb`. Use these, not tailwindcss-animate `zoom-in`/`slide-in` classes.
- **Fonts:** Inter (`font-sans`, also `font-display` headings), JetBrains Mono (`font-mono`), bundled in `assets/fonts`. Numbers/timers: `num` class (tabular-nums).
- **Headers & tabs:** `components/PageHeader/PageHeader.tsx` (`PageHeader`, `UnderlineTabs`), `font-display` headings, accent underline on active tab.
- **Settings rows:** `components/SettingsCard/SettingsCard.tsx` (`SettingsSection`, `SettingRow`, `useScopedIds` for unique IDs when two tabs mount).
- **Loading / empty / error:** `components/States/States.tsx` (`LoadingState` with `shape` block|table|cards|timeline, `Skeleton`/`TableSkeleton`/`CardGridSkeleton`/`TimelineSkeleton` shimmer, `EmptyState`, `ErrorState` with Try again + Copy details; format errors via `renderer/friendlyError.ts`). They set `data-state="loading|empty|failed"` for harness waits.
- **Motion (spec §6, `theme/motion.css`, `--dur-*`/`--ease-*`):** `components/Spinner` (14 beside calm text / 20 alone; never `animate-spin`/`animate-pulse` or pulsing text), `components/Progress` (`Progress` + `sheen`, `GlideBar`, `ProgressRing`), REC/Ready dots (`ag-dot-rec`/`ag-dot-ready`, `ApplicationStatusCard/Dot`). Every looping primitive has a still frame under `[data-motion='reduced']`. Spinners/bars don't set `data-state` (long-lived busy states must not block harness waits). Gallery: `?entry=motion&theme=…&motion=reduced`.
- **Times of day:** `renderer/clock.ts` (12-hour, PC's time zone).
- **Preferences:** `renderer/prefs.ts` (`local` / `session` stores that never throw, `PREF` registry — add new keys there). No direct `localStorage` / `sessionStorage` anywhere else (`prefs.test.ts` checks). Never rename an existing key (resets it for users).
- **Class colours:** `getWoWClassColor` / `logs/format` `classColor` from `renderer/classColors.ts` (spec's WCAG tints per dark/light mode, not raw Blizzard hex).
- **Pull lists:** `renderer/resets.ts` (`isReset`, <10 s; `useShowResets` shared toggle) and `components/BossBar/BossBar.tsx`.
- **Jump to Logs:** `logs/openTarget.ts` (`setLogsTarget`, open Logs tab; Logs calls `takeLogsTarget` on mount).

## Browser harness (`tools/harness/`)
Builds renderer pages with esbuild + React Compiler and mocked `window.electron.ipcRenderer`, driven by Playwright (dev only, never shipped; keep real `.log.gz` files out of the repo):
- `node tools/harness/build.mjs`
- `node tools/harness/smoke.mjs --log <pull.log.gz>`
- Full app (`?entry=app`) against local guild server seeded with logs: `node tools/harness/shots.mjs --logs <folder> --out <dir>` (`scenes.mjs`). Use it to check UI changes before a PR; see `tools/harness/README.md`.
