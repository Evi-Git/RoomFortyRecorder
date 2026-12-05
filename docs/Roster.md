# Roster, Setups and the Team report (guild server)

Code: `guild-cloud-server/roster.mjs` (documents and routes),
`character-profiles.mjs` (the report's data). App types: `src/renderer/roster/model.ts`.

## Documents (collab.mjs)

### `roster/team`
```
{ v: 1,
  players: { <pid>: { name 1-24, role tank|healer|melee|ranged, discordId /^\d{5,25}$/ | null, note 0-120, order number } },
  chars:   { <cid>: { player <pid>, name 1-24, realm 0-40, class 'PALADIN'... | '', spec int 0-99999, status main|alt|inactive } },
  settings: { gearFloor?: int 1-999 } }
```
`pid` = `p` + 6-20 `[a-z0-9]`, `cid` = `h` + 6-20. Limits: 60 players, 200 characters.
A whole-entry `set` needs every field and no others; a field `set` checks that field; nothing can
be `del`eted but whole players, whole characters and `gearFloor`; there is no `inc`.
Control characters are refused. A field of an entry that is not there is refused (no half entries).
A character must belong to a player on the roster; the same `characterKey(name, realm)` can't be on two cards or twice on one ("<Name>-<Realm> is already on <Player>'s card", for officers too); a non-officer can have at most 8 characters on their card; a player with characters is removed after them.
One main per player is kept by the app, not the server.

Access: `rosterEdit` (officers) everything. `rosterView` only: add **one** card for themselves
(`discordId` = their own, while they have none), set that card's `note`, add/change/remove
characters on that card. A character can never move to or from someone else's card. Everything
else answers "Only officers can change that" / "You can only change your own roster card".

### `setup/<difficultyId>-<yyyy-mm-dd>` (the week's Tuesday)
```
{ v: 1, bosses: { <encounterId>: { name 1-60, order number, off boolean } },
  seats: { <encounterId>: { <pid>: { in boolean, char <cid>|null, lock 'in'|'out'|null } } } }
```
Limits: 12 bosses, 60 seats per boss, weeks up to 4 ahead. `rosterEdit` only (view: `rosterView`).
A seat may leave out `char` and `lock` (their main, not pinned). A seat's `char` is **not** checked
against the roster (the setup cannot see that document); the app only offers real ones.
A whole boss's seats can be set from a map of seats, or removed.

## The team report: `GET /api/guild/:guild/roster/report` (rosterView)

One entry per roster character that is not `inactive`, matched by `characterKey(name, realm)`.
Sources, each cached/kept per character:

| Source | Gives | Needs |
|---|---|---|
| Battle.net armory (Profile API, `profile-<region>`) | item level, every slot (enchant, sockets, gems, tier, upgrade track when the answer has one), last log-in, M+ rating | `GUILD_CLOUD_BLIZZARD_CLIENT_ID/SECRET/REGION` (same as the journal) |
| Raider.io | M+ rating, the newest raid's progress, keys this week | nothing |
| Our own pulls | bosses killed this raid week (kills only, no resets, `weekOf`), gear in the newest pull the character was in (fallback), Great Vault estimate | pulls analysed after this version carry full gear; older ones only say which enchant slots were bare |

Great Vault estimate: raid 2/4/6 distinct bosses (a boss killed on two difficulties counts once) killed in our pulls this week = 1/2/3 slots;
dungeons 1/4/8 keys this week (Raider.io) = 1/2/3 slots. It is an estimate: kills in other groups
do not count.

Realm slugs: "Area 52" and "Area52" become `area-52`, "Zul'jin" `zuljin`, "TwistingNether" and
"Twisting Nether" `twisting-nether`. A character with no realm uses the realm of a single linked
character of the same name, else of the guild's only member of that name (the guild's member list,
below), else it is reported with "Add the realm to look this character up".
The combat log has no realm, so pull data is matched by character name.

Refresh: `POST /roster/refresh` (rosterEdit), body `{ keys?: string[] }` (max 4 KB, 20 keys, must be
roster characters). Whole roster at most once per 5 minutes, one character at most once per minute
(429 with a plain message and `nextRefreshAt`). It answers at once; the fetch runs in the background
(one at a time, 3 requests in flight, 15 s timeout and two retries on 429/5xx, 10 minutes and 200
characters at most). The live event `rosterReport` is broadcast when it finishes. The server also
refreshes by itself: first about 2 minutes after start, then whenever the data is over 4 hours old,
and a character added to the roster is looked up within about 20 seconds.

`GET /roster/characters` (rosterView): `{ characters, guild }`. `characters`: those seen in the newest
40 pull reports, plus linked characters never seen (`lastSeenAt: 0`), at most 200; then the guild's
other members, highest level first (at most 1000). Each has `inGuild` and `level` (`null` when not in
the guild). A character seen in a pull with no linked realm takes the realm (and class, when the pull
had no spec) from the guild's only member of that name. Nothing is added to the roster from the guild
list: people pick their own characters in "Add a character".

The guild's member list: Blizzard's guild roster (`/data/wow/guild/<realm>/<guild>/roster`,
`profile-<region>`) for `GUILD_CLOUD_GUILD` on `GUILD_CLOUD_GUILD_REALM` (default Zul'jin), with
realm names from the realm index (`dynamic-<region>`, once a day). Kept in memory, fetched again after
6 hours; after a failure (or an answer with no member list) the last list stays and nothing is asked
again for 10 minutes. One fetch, Blizzard sign-in included, ends within 20 seconds; `GET
/roster/characters` waits for it at most 5 seconds and answers `pending` (or `ok` with the older list)
while it goes on. The app shows each list as it comes, asks once more a few seconds after a
`pending`, and asks again the next time a dialog opens when the list was `pending`, `stale` or
`error`. `guild` is
`{ state: off|pending|ok|stale|error, guild, realm, at, error }`. A roster character with no realm
also takes it from the guild list when looking it up. Log: `[roster] Guild list: N members of …`.

Details of the report's fields:
- `tier` is the number of tier pieces from the armory, or `null` when only log data exists (the log has no set information).
- `sources.raiderio` is `pending` until the first refresh has run; `armory` is `off` without Blizzard keys.
- A realm that can't make a safe slug (`[a-z0-9-]`, 1-40) is never put in a URL: the character shows "That realm name can't be looked up".
- A refresh pressed while another runs answers `{ queued: 0, running: true, nextRefreshAt }` and starts no lockout.
- Only a full-roster refresh restarts the 4-hour background timer. Characters added to the roster are looked up after a short delay (after the running refresh if there is one), at most 20 per 10 minutes.
- The server's shutdown flush (`POST /internal/flush`) waits for `profiles.json` to be saved.

## Not possible without an in-game addon
Real Great Vault items, Crests, Sparks, saved bosses from other groups.

## Checking it on the server
- Log: `[roster] Refreshed N characters (armory a, raider.io r, errors e) in Xs` per refresh;
  `[roster] Armory: ...` / `[roster] Raider.io: ...` once per refresh when a source fails.
- Cache: `<storage>/roster/profiles.json` (fetch time and answer per character and source).
- No Blizzard keys: `sources.armory` is `off`; wrong keys: `error` and one warning per refresh.
