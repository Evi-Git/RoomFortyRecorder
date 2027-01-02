# New raid or patch: what to change

Most of the app follows Blizzard and Warcraft Logs by itself. This is what doesn't.

## Before the patch
- **`## Interface`** in every `assets/addon/*/*.toc`: add the new number (12.2.0 = `120200`), then `node tools/addon/build-sounds.mjs`. The default in `src/main/addon/luaFormat.ts` (`INTERFACES`) has the same list. WoW calls an addon that doesn't name its version out of date and doesn't load it (unless the player ticked "Load out of date AddOns"), `RoomForty_Data` with the plans included.
- **Both releases have to be out before patch day:** an addon release for the addon and `RoomForty_Data`, and a Toolkit release for the sound pack.
- **Hidden values:** compare `Blizzard_APIDocumentationGenerated` of the test realm with the live game ([wow-ui-source](https://github.com/Gethe/wow-ui-source), branches `live` and `ptr2`) for every function in `RoomForty_Timers/Sealed.lua`.

## Before the raid opens (Toolkit release, server update)
- **Raid name and opening day:** a line in `RAID_ZONES` (`guild-cloud-server/season.mjs`). The boss strip and Top logs switch on that day, within about an hour of Warcraft Logs listing the raid. `GUILD_CLOUD_RAID_ZONE` in the server's `.env` overrules it: remove it if it is set.
- **Bosses** for "record current tier only": `currentRetailEncounters` in `src/main/constants.ts`.
- **Tier sets** (our own sims): a line in `TIER_SEASONS` (`guild-cloud-server/tier-sets.mjs`) with the raid's name as in `RAID_ZONES`, the journal instance IDs of the season's raids (the lair's too), and the first and last number of its 13 class sets. In game, `/dump select(16, C_Item.GetItemInfo("<piece>"))` with a shift-clicked tier piece gives its set number; the 13 follow each other in the order of the English class names. Without the line the server takes the newest class sets, but only when they are thirteen in a row, one for every class; its log names their numbers. Once the patch is live and from a week before the raid opens, `node simc-check.mjs` says whether Blizzard has every piece.
- **Our own sims** (in progress, `docs/Loot.md`): a new spec or race needs its line in `SPECS` (`guild-cloud-server/simc-items.mjs`) or `RACES` (`simc-input.mjs`).
- **SimC** (if the server has one): download the new version and run `node simc-check.mjs` (`docs/GuildCloudServer.md`). Sims need the new season below and an item level per boss: pasted Raidbots sims of the new raid, else `simLevels` in the Loot settings.
- **Mythic+:** new dungeons need their place (`instanceNamesByZoneId`), key (`dungeonsByMapId`), timers (`dungeonTimersByMapId`) and bosses (`dungeonEncounters`) in `src/main/constants.ts`, and returning ones their new timers. A key in a dungeon it doesn't know is recorded, but without the number of chests and the names of its bosses.

## In the app, by an officer
- **Loot > Settings > Seasons:** the new season with its start date and the raid's journal instance ID. Until then the loot table keeps the raids named in the old season, or follows the boss strip when that season names none.
- **Watcher** (its settings) and the **recruiting page** keep their own raid and bosses.

## For 12.2, still open
- The encounter IDs of The Worldcore and The Gearhold are from the test realm: check them against the first real log. So is the journal instance ID, 1327.
- The tier set numbers, 2116 to 2128, are from the test realm too: run `node simc-check.mjs` on the server PC from February 16. Its last line names The Worldcore and should say "all known".
- The journal instance ID of The Gearhold isn't known yet. Add it to The Worldcore's line in `TIER_SEASONS`; until then a season that lists only the lair gets no tier pieces.
- Mythic+: the key ID of Thraegar's Stand, and all timers of the season against the live game (they are from the test realm).
