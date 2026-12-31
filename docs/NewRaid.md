# New raid or patch: what to change

Most of the app follows Blizzard and Warcraft Logs by itself. This is the rest.

## Before the patch
- **`## Interface`** in every `assets/addon/*/*.toc`: add the new number (12.2.0 = `120200`), then `node tools/addon/build-sounds.mjs`. The default in `src/main/addon/luaFormat.ts` (`INTERFACES`) has the same list. WoW calls an addon that doesn't name its version out of date and doesn't load it (unless the player ticked "Load out of date AddOns"), `RoomForty_Data` with the plans included. So this has to be released, and installed, before patch day.
- **Hidden values:** compare `Blizzard_APIDocumentationGenerated` of the test realm with the live game ([wow-ui-source](https://github.com/Gethe/wow-ui-source), branches `live` and `ptr2`) for every function in `RoomForty_Timers/Sealed.lua`.

## Before the raid opens
- **Raid name and opening day:** a line in `RAID_ZONES` (`guild-cloud-server/season.mjs`). The boss strip, Top logs and the loot table switch on that day, as soon as Warcraft Logs lists the raid. `GUILD_CLOUD_RAID_ZONE` in the server's `.env` overrules it: remove it if it is set.
- **Bosses** for "record current tier only": `currentRetailEncounters` in `src/main/constants.ts`.

## In the app, by an officer
- **Loot > Settings > Seasons:** the new season with its start date and the raid's journal instance ID (The Worldcore: 1327, from the test realm).
- **Watcher** (its settings) and the **recruiting page** keep their own raid and bosses.

## For 12.2, still open
- Xal'atath's encounter ID. The other seven are from the test realm: check them against the first real log.
- The Gearhold (one boss) isn't in any list yet.
