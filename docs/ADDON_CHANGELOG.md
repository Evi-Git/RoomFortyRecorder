# Room Forty addon changelog

Addon-only releases (`addon-v<version>`, built by **Actions › Addon Release**). Toolkit releases include the newest addon too; their notes are in `CHANGELOG.md`.

To release the addon on its own:
1. One PR bumps the version in `RoomForty/RoomForty.toc`, `RoomForty_Reminders/RoomForty_Reminders.toc` and `RF.VERSION` in `RoomForty/Init.lua`, runs `node tools/addon/build-manifest.mjs`, and adds a section below. Raise `## X-RoomForty-MinToolkit` in `RoomForty.toc` when the addon needs a newer Toolkit (for example a new `Data.lua` field).
2. Merge it, then run **Actions › Addon Release** on `main`. It goes live at once: Toolkits 1.9.194+ check at startup and every 30 minutes, install it, and tell the raider to `/reload` (or restart WoW when files were added or removed).

A bad release can't be pulled back: release a higher version with the fix or the previous code.

## [0.2.1] - 2026-12-18
Shipped inside Toolkit 1.9.194. A `/reload` is enough.
### Added
- **Warning Style:** before each of your reminders, hear the spoken countdown (default) or one sound at the warning time. Choose it in **Settings › Core › Audio & Muter** (Warning Style, Warning Sound). Sounds come from WoW or from BigWigs, DBM and media packs.
### Fixed
- No more "Font not set" Lua errors from `/rf preview`, Big Text reminders or the settings sidebar.
- Reminders that reach their warning at the same moment play the warning sound once, not stacked.

## [0.2.0] - 2026-12-16
Shipped inside Toolkit 1.9.193.
