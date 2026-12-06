---
paths:
  - "src/main/main.ts"
  - "src/main/preload.ts"
  - "src/main/SpellIcons.ts"
  - "src/main/PullDesk.ts"
  - "src/renderer/AbilityCard.tsx"
  - "src/renderer/logs/**"
  - "guild-cloud-server/journal.mjs"
  - "guild-cloud-server/icon-pack.mjs"
---

# Spell Icons Flow

Combat logs carry spell IDs, not icon names:
- **Icon name:** app `SpellIcons` (disk cache) -> guild server `POST /journal/spells` (Wowhead, Blizzard API, Warcraft Logs; cached in `journal/spells.json`) -> Wowhead from PC.
- **Image (Logs page):** `iconImage` IPC -> `data:` URL from app `userData/icons-v2` -> server `GET /journal/icon/:name` (`GUILD_CLOUD_ICON_DIR` icon pack first, then Blizzard/Wowhead CDNs) -> CDNs directly.
- **Log prefixes:** app lines start `[SpellIcons]` / `[PullDesk]`; server lines start `[journal]`.
