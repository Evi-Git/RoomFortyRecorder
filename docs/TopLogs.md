# Top logs and Time trial

**Analysis → Top logs** shows Warcraft Logs' top 25 kills per boss, difficulty (Heroic, Mythic) and spec, with each player's main cooldowns on the fight clock. **Race me** on a row opens a Time trial against any raider's pull.

## Setup (guild server)
- Uses the same Warcraft Logs API client as the recruiting page (`GUILD_CLOUD_WCL_CLIENT_ID` / `_SECRET`), and spends at most 85% of its hourly points.
- The raid comes from `GUILD_CLOUD_RAID_ZONE` (Warcraft Logs' name for it). Without it, the server takes the newest raid in `RAID_ZONES` (`season.mjs`) that has opened. New raid: see `docs/NewRaid.md`.
- Optional: `GUILD_CLOUD_TOPLOGS_DIFFICULTIES` (mythic,heroic), `GUILD_CLOUD_TOPLOGS_REGIONS` (world; add US,EU for region tabs), `GUILD_CLOUD_TOPLOGS_HOUR` (5, server time), `GUILD_CLOUD_TOPLOGS=off`.
- `GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES` (150, or `off`): how many new Warcraft Logs fetches one non-officer may start per rolling hour (see below; `0` = no limit).
- `GUILD_CLOUD_TOPLOGS_TRACK_DAYS` (30): old track files are deleted after this many days when today's rankings don't show them; `0` or `off` keeps them for good.

## What's fetched, and when
- **Rankings:** once a day, every boss × difficulty × spec × region (about 800 small queries for 10 bosses and 2 difficulties). A spec that hasn't been crawled yet is fetched when someone opens it.
- **Casts:** a top player's casts in their kill are fetched the first time someone opens that spec (rank order, a few seconds each). The page fills in as they arrive.
- **Damage or healing second by second:** fetched on Race me.
- Reports don't change, so casts and tracks are kept under `<storage>/toplogs/tracks/` for as long as today's rankings show them. Rankings are in `<storage>/toplogs/rankings.json`.

## Limits
- **One raider can't spend the guild's hour.** Everyone shares the server's Warcraft Logs points, so each non-officer may start at most `GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES` (150, about 6 specs) new fetches per rolling hour. A casts fetch counts 1, **Race me** (damage or healing second by second) counts 4. Tracks already saved, already queued by someone, or ready never count, so opening a spec others have opened is free. Officers are never limited. Rows over the limit show "Your hourly Top logs limit is used up; more at ..." and fill in once the hour rolls on. The rankings query itself (one per spec, then saved for the day, also with `?retry=1` on a spec not crawled yet) isn't limited. `GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES=off` is the same as `0`.
- **Clean-up.** After each daily crawl, and a few minutes after the server starts, track files that no row of `rankings.json` points at and that haven't been touched for `GUILD_CLOUD_TOPLOGS_TRACK_DAYS` days are deleted (only `tracks/*.json`; never `rankings.json`). Nothing is deleted while a crawl runs, before the first crawl has finished, or while any boss × difficulty × spec × region set is missing from the rankings (a lost `rankings.json`, or a crawl where some queries failed); tracks being fetched right now are skipped. The log says `[toplogs] Clean-up: removed N old tracks (M MB)`. A deleted track is fetched again if it's ever needed (a few points).
- **Memory.** The server keeps the last 500 tracks and 100 reports' ability lists in memory, and forgets failures after an hour.

## Main cooldowns
Worked out from the top players' casts: an ability counts when at least 60% of them press it and the median gap between presses is 45 s or more (once in a fight counts as the whole fight). Up to 12, most used first. The shortest gap anyone left is shown as the estimated cooldown.

## Time trial
- **You:** any of our pulls with a full log on that boss and difficulty (kills first), and any raider in it. The raider you pick is remembered on your PC; otherwise someone of the same spec is picked.
- Our side is counted with the Logs page's rules; theirs is Warcraft Logs' damage done (hits plus absorbed) or healing (heals and absorbs, without overheal) for the player and their pets.
- Later: the ghost card and lanes on your VoD, and boss pace by phase.
