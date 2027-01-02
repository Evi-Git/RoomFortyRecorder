# Loot (wave 5)

Wishlists, droptimizer sims, the loot ledger and sim gains on setups: the
guild's WoWUtils Loot replacement. **This file is the contract** between the
guild server (`guild-cloud-server/loot*.mjs`) and the app
(`src/renderer/loot/model.ts`). Change all three together.

## Who sees what

| Capability | Who (default) | What |
| --- | --- | --- |
| `lootView` | every rank with `rosterView` | The Loot page; **their own** wishlist, sims and ledger rows; edit their own wishlist; import sims for their own characters. |
| `lootEdit` | every rank with `rosterEdit` | Everyone's wishlists, sims and ledger; the Team tab; Loot settings; the ledger import; sim chips on Setups; the Report "Sim age" column. |

Both count only with `rosterView` (`IMPLIES`). Caps level 5: a saved
`permissions.json` at level 4 gets `lootView` where a rank has `rosterView`
and `lootEdit` where it has `rosterEdit`.

Live events about one person's loot (`lootSims`, `lootLedger`,
`lootWishlists`) go **only** to that person and to connected `lootEdit`
holders (`loot.notify`), and carry ids only (`{ cid }`, `{ pid }`). The app
refetches over HTTP, where the owner's "view as" applies. Never put loot data
in an event.

## Keys

- **Characters:** roster character ids (`h…`, `roster/team` `chars`). Sims and
  wishlists are keyed by them; a character must be on the card to be used.
- **Bosses:** the **journal encounter id** everywhere in Loot (wishlist
  `want`, sim rows, Team). Setups and pulls use the combat-log id; the loot
  table gives both (`encounterId` is null until matched).
- **Contents:** `raid-myth`, `raid-heroic`, `mplus`. Difficulty 16 → `raid-myth`,
  15 → `raid-heroic`. Raidbots difficulty strings map by suffix
  (`raid-voidforged-myth` → `raid-myth`, `contentOfDifficulty`); keep the raw
  string.
- **Target buckets:** `st` (1), `2t` (2), `aoe` (3+), from the sim's enemy
  count (`targetsOf`). QE Live sims are `st`.
- **Sim key:** `<content>.<specId>.<targets>`, e.g. `raid-myth.66.st`
  (`simKey` / `parseSimKey`). One sim per character × key; a new import for
  the same key replaces the old one. ST is the default view; the app offers
  only buckets that exist.
- **Seasons:** Loot settings `seasons[sid]`; the current season is the one
  with the latest `startAt <= now` (`seasonAt`). The app saves a picked date
  as that day's game reset (15:00 UTC); a season that has started keeps its saved
  start while the date is unchanged. Sims and ledger rows carry `season`
  (ledger: by award time; sims: by `simmedAt`, worked out on read). A sim of an
  earlier season has `old: true`: it is shown and marked, but not used for
  "M+ covers it", "Other / tier", gains or the addon. No season found counts as
  current.

## `wishlist/<pid>` (shared document)

One per roster card. Seen and changed by the card's member (`lootView`) and by
`lootEdit`. One wishlist per **character** (not per spec); `spec` tags an
off-spec piece.

```json
{ "v": 1, "chars": { "<cid>": {
  "items": { "<itemId>": { "rank": 1, "note": "", "spec": 257, "at": 1765000000000 } },
  "got":   { "<itemId>": 1765000000000 },
  "want":  { "<journalEncounterId>": "heroic" | "mythic" | "both" }
} } }
```

- `rank` 1-5: Best in Slot, Major Upgrade, Sidegrade, Catalyst Only, Do not want.
- `note` ≤ 120 characters; `spec` optional; `at` when ranked or the note last changed.
- Limits: 8 characters, 80 items, 80 `got`, 40 `want` per character.
- A set under `chars/<cid>` needs that character on this card; `del` is always
  allowed. Add the character (`chars/<cid>` = empty sections) before its
  items (`rankItem` does both).
- "Obtained" is set by hand. The app may **propose** it (armory shows it
  equipped, the ledger shows it awarded), never set it.

## `loot/settings` (shared document)

Read by `lootView`, changed by `lootEdit`. Defaults until first saved.

```json
{ "v": 1,
  "contents": { "raid-myth": true, "raid-heroic": true, "mplus": true },
  "seasons": { "<sid>": { "label": "Midnight S2", "startAt": 1765000000000, "raids": [1320, 1317, 1324] } },
  "responses": { "<responseKey>": "<kind>" },
  "sims": { "weekly": false, "raiders": false },
  "simLevels": { "1320": { "ilvl": 700, "bosses": { "2895": 710 } } },
  "simLevelsHeroic": { "1320": { "ilvl": 690 } } }
```

- `sid`: `s` + 2-20 of `a-z0-9`. At most 12 seasons, 6 raids each (journal
  instance ids, in order).
- `sims.raiders`: raiders may sim their own characters. `simLevels` and
  `simLevelsHeroic`: our own sims' item levels for Mythic and Heroic.
- `responses`: `responseKey(text)` (lower case, runs of other characters → `-`;
  "OS/M+" → `os-m`) → kind. At most 60.

## `GET /loot/table` (lootView)

The current season's raids (from Loot settings; with no season, the journal
of the current raid, `season.mjs`), their bosses in order and each boss's drops
from Blizzard's journal, with item details from the journal item cache.
`?refresh=1` rebuilds it (lootEdit only; otherwise ignored). Kept 10 minutes.

```json
{ "season": { "id": "smid2", "label": "…", "startAt": 0, "raids": [1320] } | null,
  "raids": [{ "id": 1320, "name": "…", "bosses": [{
    "journalId": 2895, "encounterId": 3492 | null, "name": "…",
    "items": [{ "id": 268202, "name": "…", "quality": "EPIC", "slot": "TRINKET", "icon": "inv_…",
                "itemClass": 4, "subclass": 0, "mainStats": ["int"] }] | null }] }],
  "pending": 0, "builtAt": 0 }
```

- `pending > 0`: bosses or items still being fetched; ask again in a few
  seconds (`useLootTable` does, up to 15 times). Items not fetched yet have
  `slot: ''` and nulls. A raid id Blizzard doesn't know is not pending: it is
  listed with no bosses and `missing: true`.
- `mainStats` (`str`/`agi`/`int`, from Blizzard's preview stats) and
  `itemClass`/`subclass` drive an approximate "my spec can use" filter: it may
  show too much, never too little.
- Tier pieces: if the journal lists only tokens, sim rows for class tier pieces
  have no boss (`journalEncounterId: null`). The app shows them in an
  "Other / tier" group; they are never dropped.

## Sims (`loot-sims.mjs`, Neon)

Server-owned, `<storage>/loot/sims.json`, via `createJsonStore`. Flushed by
`loot.flush()` (the updater's `/internal/flush`). Mutations go to `audit`.

| Route | Access | |
| --- | --- | --- |
| `GET /loot/sims` | lootView | `{ sims: { <cid>: { <key>: SimRecord } } }`: own characters, everyone's with lootEdit. |
| `POST /loot/sims/preview` | lootView | `{ text }` → `SimPreview`. Nothing saved. |
| `POST /loot/sims/import` | lootView | `{ text, cid }` → `{ saved: [keys] }`. All or nothing. |
| `DELETE /loot/sims/:cid/:key` | lootView | Own characters, anyone's with lootEdit. |

Record (`SimRecord` in `model.ts`): `cid, key, content, specId, targets,
source (raidbots|qelive|simc), reportId, rawDifficulty, season, simmedAt,
importedAt, by, byName, metric (dps|hps), baseline, fightStyle, fightLength,
enemyCount, charIlvl, stage, items: { <itemId>: SimItem }, warnings[]`.

Item (`SimItem`): `journalEncounterId, encounterId, instanceId, slot,
swapTag?, ilvl, track?, gain, pct, meanError?, levels?, catalyst?`.

- **Old ranks:** a ranked or crossed-off item is old when a current season is
  configured, its time (the later of `items[id].at` and `got[id]`) is before
  that season's `startAt`, it is in neither the loot table nor a current sim,
  and no sim gives it an `instanceId` of one of the table's raids. My wishlist lists them under "Not in this season", with "Clear old
  ranks"; not while the table or sims aren't loaded, or the table failed, is
  `pending > 0` or misses a raid. `rankedCount` and `gotCount` in the overview
  leave them out (nothing while the table isn't complete).

Rules:
- **Input:** `text` is a pasted link or id. Detect the provider from bare ids
  and from Raidbots / QE Live URLs in any common shape (query strings, `#`,
  trailing slash, `/simbot/report/<id>`, `/reports/<id>/index.html`,
  `/live/upgradereport/<id>`). Validate the id with a strict pattern, build
  the fixed HTTPS URL server-side (never fetch a user URL), `redirect:
  'error'`, 15 s timeout, 10 MB streamed cap. One fetch per report id at a
  time; 5 imports per person per 10 minutes. A failure saves nothing.
- **Raidbots** (`/reports/<id>/data.json`): identity and spec from
  `simbot.meta.rawFormData.profile.identity` (`name`, `realm`, `specId`);
  preselect the roster character by name + realm, the importer confirms.
  Equipped gear (`charIlvl`) from `rawFormData.simcItems`. Rows sharing an
  item id collapse to the **highest-gain** row (keep its `slot`, `swapTag`),
  keeping the worst `meanError`. Catalyst rows (11th name part non-empty) go
  to `items[id].catalyst`, never into `gain`. Store `stage`. No
  `upgrade.fullName` exists: the track label comes from the difficulty string
  and `overrides.boostLabel`.
- **QE Live** (`/api/getUpgradeReport.php?reportID=<id>`, double-encoded
  JSON): rows `drop` / `max` / `bonus` per item. Store all three as
  `levels.drop` / `levels.max` / `levels.vault` (`bonus` = vault); **primary
  `gain`/`pct` = `max`**. Difficulty from `ufSettings`, never assumed. One
  report may fill raid and `mplus` (one record each). Boss from the loot table
  by item id; raid items not in it are kept with `journalEncounterId: null`.
  Crafted/Delves rows are skipped with a count in `warnings`. Baseline =
  `rawDiff / (percDiff / 100)` from any positive row, else null.
- **Boss mapping:** keep both ids; journal → combat by the officer's match
  (`lootJournal.journalIdOf`), else by name in the season zone. Unmatched rows
  keep `encounterId: null` and show as a preview warning, never guessed.
- **Ownership:** `cid` must be on the caller's card unless lootEdit. If the
  report's character is linked to the caller (members) but not on the
  roster, the preview says "Add this character to your Roster card first".
- After a save or delete: `notify('lootSims', { cid }, [ownerDiscordId])`.

"M+ covers it" (app): a raid item is covered when the character's `mplus` sim
has an item in the same `slotGroup` whose gain ≥ the raid item's: compare
against the M+ item's `levels.vault` for Mythic raid and `levels.max` (or
`gain`) for Heroic raid.

Setups chips (app, lootEdit): per seat, the **sum of positive `pct`** from
that boss's drops for the setup's difficulty content, the seat's character,
main spec, `st`; boss total = sum over seats. Tooltip lists the items.

## Our own sims (in progress)

SimulationCraft run by the server, stored as a `SimRecord` with
`source: 'simc'` and `simcVersion`. Mythic or Heroic raid, on 1, 2 or 5 enemies
(`st`, `2t`, `aoe`). Officers sim anyone; raiders their own characters when Loot
settings `sims.raiders` is on. Off
unless `GUILD_CLOUD_SIMC_PATH` points to SimC
([GuildCloudServer.md](GuildCloudServer.md)).

In the app (`src/renderer/loot/sims/`): Team has "Sim the raid", the queue and
who was left out (each can be dismissed); "Cancel all" clears the waiting sims,
then stops the running one. By player has Sim / Cancel per character. It asks before
replacing a pasted sim, and replaces only those it listed. Loot settings has the weekly run and item levels. With
SimC off or an older server, only one line in Loot settings shows.

| Route | Access | |
| --- | --- | --- |
| `GET /loot/simc` | lootView | lootEdit: `{ v: 2, available, running, queue, blocked, failed }`. `running`: `{ id, cid, content, specId, reason, targets, stage, stages, rows }` or null; `blocked`: `{ kind: raid \| pull \| busy \| calendar \| restart, why, until \| null }` or null; `queue` entries: the same without stages, plus `ahead` (how many run or wait before it); `failed`: `[{ id, cid, content, targets, at, message }]`, newest last. Without lootEdit: see below. |
| `POST /loot/simc` | lootView | `{ cids \| 'raid', content: 'raid-myth' \| 'raid-heroic', targets?: 'st' \| '2t' \| 'aoe', replace? }` → `{ queued: [jobId], kept: [cid], skipped: [{ cid, message }] }`. No `targets` is `st`. `'raid'` is the roster's mains, lootEdit only. `kept`: a pasted sim stays. |
| `DELETE /loot/simc/:job` | lootView | Out of the queue, stopped if running; or dismisses the `failed` entry with that `id`. → `{ deleted }` |
| `DELETE /loot/simc` | lootEdit | Every waiting job; the running one goes on. → `{ deleted: count }` |
| `POST /pulldesk/pulling` | member | `{ state: 'start' \| 'end', encounterId, encounterName, difficultyId }`, sent by the app as a raid pull starts and ends. LFR is left out. Kept in memory only. |

With SimC not set up, the `/loot/simc` routes answer `{ available: false }`.
Changes send `lootSimQueue` `{ cid }` to `lootEdit` holders and, while
`sims.raiders` is on, to the character's owner.

**Raiders** (`lootView` without `lootEdit`). Their characters are the ones on
their own roster card, looked up on every request.

- `sims.raiders` off: `GET` answers `{ v: 2, available: false, own: true }`,
  `POST` and `DELETE` 403.
- `GET`: `{ v: 2, available: true, own: true, running, queue, blocked, failed,
  left }`, with their own characters' jobs and failures only. `running` and each
  `queue` entry have `mine`: they asked for it, so they can cancel it. `left`:
  `{ waiting, today }`.
- `POST`: their own characters only (else 403), `replace` included.
- `DELETE /loot/simc/:job`: a job they asked for on their own character, or a
  failure of one of their characters. Anything else answers `{ deleted: false }`.
  Joining a sim someone else asked for doesn't make it theirs, in either
  direction. Joining the weekly run's does; cancelling gives it back to the run.
- **Limits:** 3 sims waiting (the running one not counted) and 6 started in 24
  hours, else 429. A request over a limit adds nothing. A sim that joins
  one a person asked for isn't counted; one that joins the weekly run's is.
  Officers have no limit.
- Losing the character, `lootView` or the switch takes the right away at once;
  sims already waiting may finish.

- **Queue** (`<storage>/loot/simc-queue.json`): one sim at a time, what a person
  asked for before the weekly run, the same job (character, content, spec and
  target count) joins. A restart goes on with it. Raiders' starts of the last 24
  hours are kept in it. A file that isn't a queue is set aside and the queue
  starts empty. A server rolled back to 1.9.203 does that to a queue file with
  Heroic or multi-target jobs.
- **When:** not from 1 h before a calendar raid night to 1 h after it (nor while
  the calendar can't be read); not while a pull runs, a claimed pull waits for
  its log or a log is being uploaded or analyzed.
- **Pull signal:** by member and boss; only that member's end, or 20 minutes,
  lifts it. After 3 starts in a row with no claimed pull, a member's starts don't
  count until one of theirs is claimed. The log names who reported a pull. A
  pull stops the running sim at once; it stays first and keeps its finished
  stages (until a restart).
- **Stages:** errors of 1%, 0.2% and 0.1%; after each, rows clearly worse than
  the current gear are dropped. An item SimC doesn't know is left out.
- **Character:** from the armory, fetched again when over 1 h old. No answer:
  again after 1, 5 and 15 minutes, then failed.
- **Overwriting:** our sim replaces none or an older `simc` one. A pasted sim
  imported after ours was asked for always stays. Otherwise it stays unless an
  officer sends `replace: true`, or, for the weekly run, the armory shows another
  item level in gear newer than the paste (last login, and the refresh that
  first showed it).
- **A failure** saves nothing and is listed in `failed` in one sentence.
- **Weekly run** (`loot/settings` `sims.weekly`, off by default): Mythic, one
  target, Tuesday 17:00
  UTC, or as soon after as the server runs; the first is the Tuesday after it is
  switched on. Mains without a sim, with changed gear, or with something new to
  try (drops, item levels, tier pieces). When pasted sims alternate between two
  levels, that is new each time, for everyone; only a level typed for the boss
  stops it.
- **Item levels**, from `loot/settings` `simLevels.<journalInstanceId>`
  (Heroic: `simLevelsHeroic`) `{ ilvl?, bosses?: { <journalEncounterId>: ilvl } }`
  and pasted sims of the same difficulty: the level
  typed for the boss, else the one in the newest pasted Raidbots sims of that
  raid, else the raid's own `ilvl`.
- **Tier pieces:** from Blizzard's item sets (`tier-sets.mjs`), else from the
  catalyst rows of pasted Raidbots sims of this season's raid, where such a row
  names the piece.

- `simc-items.mjs` `itemRows({ character, table, content })`: which drops the
  spec can use and what to wear to try each. `content` is `{ difficulty, ilvl,
  bossIlvl?, tierSets? }`: item levels and tier pieces are passed in. Without
  `tierSets`, tokens and catalyst versions are skipped with a warning. A new
  item gets the worn item's gems, and its enchant where that fits.
- `simc-input.mjs` `buildSimcInput(...)`: the SimC text, one profileset per
  row. Every value is checked; no pasted line and no character name goes in.
- `simc-record.mjs` `toSimRecord(...)`: SimC's json2 report, read by the
  Raidbots parser. `sameIlvl(record, character)` there compares a saved sim's
  `charIlvl` with the armory gear. Imports are saved with `ilvlRule: 2`; only
  older ones also match the earlier two-hander count.
- Gear, race, level and talents come from the armory, and only once
  `GUILD_CLOUD_SIMC_PATH` points to SimC. If SimC is gone from that path later,
  characters that have them stay up to date. They go when the setting does.
- Not simmed: healers, a one-hand or off-hand drop while wearing a two-hander,
  crafted gear. The armory is not known to give the Omnium talents.

## Ledger (`loot-ledger.mjs`, W3)

Server-owned, `<storage>/loot/ledger.json`.

| Route | Access | |
| --- | --- | --- |
| `GET /loot/ledger?season=<sid>` | lootView | `{ season, rows: LedgerRow[] }`: own rows, everyone's with lootEdit. No season: the current one. |
| `POST /loot/ledger/preview` | lootEdit | `{ text }` (RCLC JSON export) → rows, roster matches, warnings. Nothing saved. |
| `POST /loot/ledger/import` | lootEdit | Same, saved. Deduped on the RCLC `id`. |
| `POST /loot/ledger/preview` · `/import` with `{ source: 'toolkit', awards }` | lootEdit | RoomForty_Loot awards (wave 6), row id `rf-<rfAwardId>`, deduped on it. See [AddonSync.md](AddonSync.md). |
| `POST /loot/ledger/entry` | lootEdit | Add a row by hand, or fix one (same `id`). |
| `DELETE /loot/ledger/entry/:id` | lootEdit | |

A toolkit import may also carry `undone: [rfAwardId, …]`: awards undone or given
to someone else in game. Their rows are removed, even if edited by hand, and a
later copy of the award is skipped. See [AddonSync.md](AddonSync.md).

Row (`LedgerRow`): `id, at, season, cid|null, name, realm, itemId, itemName,
ilvl|null, encounterId|null, bossName, instance, difficultyId|null, response,
responseId, kind, note?, source (rclc|manual|toolkit), by`.

RCLC rules: `isAwardReason` is the string `'false'`/`'true'`; `servertime` is a
string of epoch seconds. `kind` = `kindOf(row, settings.responses)`: system
ids first (`BONUSROLL` bonus, `PL` personal, `PASS`/`AUTOPASS`/`NOTHING`/`WAIT`
other), then `responseKey(response)` through the map; unknown → `other` with a
preview warning. Such a row is saved with `unmapped: true` and takes the kind its
answer is mapped to later, until an officer changes its kind by hand. Rows
without the mark stay as saved. `responseID` alone never decides (RM40 reuses ids across
buttons). `instance` is `<raid>-<difficulty>` (maybe " - Flexible Raiding");
difficulty may be empty (outdoor bonus roll → `difficultyId: null`). No item
level in RCLC (`ilvl: null`). Match `Name-Realm` to roster characters; keep
unmatched rows with `cid: null`. Deleting an imported row (`rclc`, or `toolkit` with an `rf-` id)
leaves a tombstone, so the same export or the Toolkit's next sync never brings it back. "Loot this season" counts `COUNCIL_KINDS`
only; bonus and personal rows are listed but counted apart.

## Overview (`loot-overview.mjs`)

`GET /loot/overview` (`lootEdit`): built server-side from `wishlist/<pid>` via
`collab.peek`, `sims.simsOf`, `ledger.rowsOf`, and the current season's loot
table so officers don't subscribe to up to 60 wishlists. Refetched on
`lootWishlists` / `lootSims` / `lootLedger`. A token shows the sim of the piece it
gives the character's class, the best one for a token of any slot, once our own
sims know the pieces (`tier-sets.mjs`).

```json
{
  "season": { "id": "smid2", "label": "…", "startAt": 0, "raids": [1320] } | null,
  "builtAt": 0,
  "players": [{
    "pid": "p…", "name": "…", "role": "tank", "order": 1,
    "chars": [{
      "cid": "h…", "name": "…", "realm": "…", "class": "PALADIN", "spec": 66, "status": "main",
      "simAge": { "raid-myth": 0 | null, "raid-heroic": 0 | null, "mplus": 0 | null },
      "rankedCount": 0, "gotCount": 0,
      "lootCount": 0, "lootByKind": { "bis": 1 }, "bonusCount": 0, "personalCount": 0,
      "want": { "<journalEncounterId>": "heroic" | "mythic" | "both" }
    }]
  }],
  "bosses": [{
    "raidId": 1320, "raidName": "…", "journalId": 2895, "encounterId": 3492 | null, "name": "…",
    "items": [{
      "id": 268202, "name": "…", "slot": "TRINKET", "quality": "EPIC", "icon": "inv_…" | null,
      "entries": [{
        "pid": "p…", "playerName": "…", "cid": "h…", "charName": "…",
        "class": "PALADIN", "spec": 66,
        "rank": 1 | null, "note": "", "wishSpec": 65 | null,
        "got": false, "gotAt": 0 | null,
        "gains": {
          "raid-myth": { "gain": 1500, "pct": 1.5, "ilvl": 341 } | null,
          "raid-heroic": { "gain": 800, "pct": 0.8, "ilvl": 328 } | null
        }
      }]
    }]
  }]
}
```

- `lootCount` counts `COUNCIL_KINDS` only; `bonusCount` and `personalCount` are
  reported apart.
- `items[].entries` includes everyone who ranked the item (`rank` 1–5) plus
  unranked characters with a positive raid ST sim gain (`rank: null`), sorted
  by rank then sim `pct`. Drives both the per-boss view and the **Boss × Raider**
  matrix.

## App

- `Pages.Loot` (Raid group), tabs `mine` (everyone), `team` (lootEdit),
  `ledger` (everyone: own rows), `settings` (lootEdit). Palette entries:
  Loot, Loot ledger, Team loot, Loot settings.
- Calls go through the main process: `pullDesk` action `loot` with a path
  checked by `src/main/lootPath.ts` (`LOOT_PATH`); wrappers in
  `src/renderer/loot/api.ts`.
- Shared hooks in `src/renderer/loot/useLoot.ts` (`useLootSettings`,
  `useWishlistDoc`, `useLootMe`, `useLootTable`); the page shares them through
  `LootContext`.
- Harness: `seedLootSettings`, `openLoot`, scene `loot-shell`.
