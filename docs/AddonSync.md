# Addon sync (wave 6)

How the guild server feeds the in-game `RoomForty` addon suite. The Toolkit
(PR 2, `src/main/WowAddonSync.ts`) reads one bundle, writes it to
`<WoW>/_retail_/Interface/AddOns/RoomForty_Data/Data.lua` (converting numeric
JSON object keys such as spell/item IDs to canonical numeric Lua keys `[12345]`),
and reads the addon's loot awards back from SavedVariables. Uninstalling addons
from Settings → Game pauses `addonAutoSync`; running standalone Install from an
uninstalled/disabled state turns `addonAutoSync` back on and immediately syncs
`RoomForty_Data` when connected. Server: `guild-cloud-server/addon-sync.mjs`.

When the server has no `/addon/bundle` (404), the Toolkit writes a placeholder
`Data.lua` with only `status = "serverUnsupported"` and no bundle hash, so the
addon can say "Server outdated, tell an officer". It never replaces real synced
data, and the next real bundle overwrites it.

## Where the addon files come from

The addon is built into each Toolkit release (`assets/addon/`), and can also ship on its own as an `addon-v<version>` GitHub pre-release (`docs/RELEASING.md`, "Releasing the WoW addon on its own"). `src/main/addon/addonUpdater.ts` downloads a newer one to `<userData>/addon-updates/<version>/`, checking the bundle against its `.sha256` and every file against the manifest (again on every start). `WowAddonSync` installs from whichever is newer, and waits for that check before its first install so the built-in addon is never put back over a newer download. It never reinstalls addons the raider removed or when auto-sync is off. The renderer shows a toast after any addon version change (`addonNotice`: `/reload`, or a WoW restart when files were added or removed, or a `.toc` changed).

## `GET /api/guild/:guild/addon/bundle` (member)

Built per caller. Each part needs the capability that guards the same data
elsewhere; a part the caller can't see is empty (`[]`, `{}`) or `null`.

```text
{ schemaVersion: 1, bundleHash, generatedAt, week,
  plans: Plan[],                           // planView
  bossTimelines: { "<encounterId>-<difficultyId>": Timeline },   // planView
  roster: { players, chars, byCharacterKey } | null,             // rosterView
  loot: { scope, season, items, chars, setup } | null,           // lootView
  timerOverrides: {},                      // reserved for RoomForty_Timers (PR 6)
  timerLengths: { "<encounterId>-<difficultyId>": Learned },     // planView
  pace: { "<encounterId>-<difficultyId>": Pace },                // planView
  auraRules: { "<always|encounterId>": Rule[] } }                // planView (AuraRules.md)
```

- **Caching:** `ETag: "<bundleHash>"`, `Cache-Control: private, no-cache`.
  `If-None-Match` with the current hash answers `304` and no body. The hash
  covers everything except `bundleHash` and `generatedAt`, so it changes only
  when the caller's data changes. Different callers can get different hashes.
- **`week`:** the raid week (`yyyy-mm-dd`, the US reset Tuesday) the bundle
  was built in.

### `plans`

The plans of this raid week and the next, sorted by plan id:
`{ planId, encounterId, difficultyId, week, planRev, version, updatedAt,
timelinePullId|null, rows, cds, notes, abilities }`. `rows`, `cds`, `notes`
and `abilities` are the plan document's sections ([CooldownPlans.md](CooldownPlans.md));
each row also carries `key` (below). A cooldown whose row is missing is left out.

**`planRev`** = `updatedAt (ms) * 1000 + version % 1000`: a later edit always
compares higher, and it stays an exact Lua number. **Within one raid week** the
addon keeps the higher of `Data.lua`'s `planRev` and an officer's live push
(`RoomFortyDB.livePush`), so neither a stale `Data.lua` nor an older broadcast wins.
Between weeks `planRev` doesn't count: this week's plan wins, and a push from an
earlier raid week never plays (it is dropped at the next login), also when the boss
has no plan this week. A pushed note has no `week`: it belongs to the week it was
sent in. An officer's
in-game push stamps its own `planRev` the same way from `GetServerTime()`.

At a ready check in a raid the raid leader's or an assistant's addon sends the
loaded boss's plan (`PLAN_PUSH`) if it is newer than what was sent this raid week,
or again when someone online missed it. The leader's addon then does the same for
this week's other plans of the instance's difficulty (`PLAN_MORE`), one at a time
and behind every other message, about a packet a second. What was sent, and who was
online then, is kept in `RoomFortyDB.sentPlans` for the week, so a /reload sends
nothing again.

Which boss the raid has loaded (raid note, `assign:` lines, callouts of the pull
timer) follows the leader. At each ready check, at `/tk push` and when they push a
pasted note, the leader's addon says it in one small message:

| Message | Holds | What a receiver does |
| --- | --- | --- |
| `PLAN_BOSS` | `{ e, d }`: encounter and difficulty | Loads that boss, with or without a plan for it. Not in a fight. |
| `PLAN_PUSH` | a plan | Keeps it if newer and loads its boss. With `extra = true` it keeps its loaded boss, and prints nothing unless it is that boss. |
| `PLAN_MORE` | a plan, always `extra` | The same. |

`PLAN_BOSS` only goes out when the leader picked the boss: with `/tk boss`, or by
pulling it. Not for the one that loads by itself at login, nor for one just killed
(until it is picked again). So every plan of a leader's ready check is `extra`, and so
is an assistant's when they didn't pick its boss.

The leader's pick stays. For a minute after their `PLAN_BOSS` every plan counts as
`extra`, unless it comes from whoever leads now. At a leader who picked the boss with
`/tk boss` or a pushed note it always does; one who only pulled it follows an
assistant, and the next ready check says that boss. So an assistant's ready check, `/tk push` or pushed note for another boss is only kept for later; one for the
loaded boss shows at once. Without such a word, or after the minute, it loads its
boss. A `PLAN_BOSS` of someone who no longer leads is followed, but holds nothing off.

Addon 0.2.13 and older only know `PLAN_PUSH`, don't read `extra`, and load the boss
of every plan they take. That is why the other plans have a kind of their own, and
why a plan that only went out as `PLAN_MORE` is sent once more as `PLAN_PUSH` when
the leader picks its boss.

Who was online counts for eight hours: the next raid night's ready check sends the
plans again, to reach anyone who reloaded or dropped out while they went out. A
plan still going out at `/tk push clear` isn't kept.
A plan whose lines were all removed is sent to take them back; one of another
boss that was never sent stays where it is.

Cooldowns and notes may carry how they look and sound in game
([CooldownPlans.md](CooldownPlans.md), "How a line looks and sounds"). They
reach `Data.lua` and `PLAN_PUSH` as stored; `schemaVersion` stays 1. A push
leaves out what no addon reads (`abilities`, `updatedAt`, `timelinePullId`,
each cooldown's `anchor`, each row's `order`).

The addon cleans the values when it compiles a plan, so a bad one from a live
push is dropped and the line still plays. The order is: the raider's `/tk`
default (when a field is missing), the plan, then the raider's own override,
field by field. "Reset to plan" drops the override. The voice can go both
ways: ticking Voice on a line the plan has silent stores `ttsDisabled = false`.

Older versions ignore what they don't know. Update the server first, then
officers' Toolkits, then the addon; any other order only shows less.

| Old | With these fields |
| --- | --- |
| Server | Refuses the batch; the app doesn't send them without `planLook`. |
| Toolkit | Keeps them but doesn't show them; copy and paste drops them. |
| Addon | Plays today's text, icon and voice; an item shows its use spell. |

### `bossTimelines`

One per boss and difficulty that has a plan: the pull the current week's plan
picked (`timeline.pullId`), else the newest kill with a saved timeline. The
bundle never builds a timeline (that is the Cooldown plans page's job).
`{ encounterId, difficultyId, pullId, duration, phases: [{ n, t, label }],
abilities: { <spellId>: { name, npcId, count, kind? } }, casts: [[t, spellId, 1?, long?]],
truncated }`. A cast's third value `1` marks a cast start; the success that follows, if
any, is its own entry without it.
A cast that lasts (a channel, a ground effect) has `0` there and a fourth value
`{ e, ticks? }`: when its last tick hit and when each one did, in seconds from the pull
([PullDesk.md](PullDesk.md), "How long a cast lasts"). `ticks` has the first 100; when
the last of them is before `e`, there were more. At most 1500 ticks go out per timeline;
a cast past that has only `e`. Addons up to 0.2.8 read the first three values, so for
them nothing changes.
Abilities the plan hides are left out with their casts; `kind` comes from the
plan. At most 2000 casts (`truncated: true` past that).

### Phase numbers

- **`n`** counts every phase of the saved timeline (1, 2, 3, 4), repeats and
  intermissions too. Plans (`ph`) and your own added lines store it.
- **The encounter clock and notes** count as Northern Sky Raid Tools does: an
  intermission is a half (1, 2, 2.5, 3), a second one in a row 1.75, and a phase the
  boss repeats gets a new number. Pasted and pushed notes store that number in `ph`,
  and the Toolkit's note export writes it (`nsrtPhase` in `src/renderer/plans/export.ts`).
- `EncounterBus.NumberPhases` gives each saved phase its clock number (`stage`) and
  `CompilePlan` converts once, so every compiled line has both: `ph` to draw and edit
  by, `stage` to play by. A phase is an intermission when it carries
  `intermission: true` (optional, no server sends it yet), else when its label says
  "Intermission".
- **Boss mods** number phases their own way and may repeat them (1, 2, 1, 2). The first
  one to report owns the fight, and each change of its number is the next phase. If a
  later saved phase has that same whole number in its label ("Stage Three", "Phase 3",
  "P3"), the clock goes there, so a skipped intermission shifts nothing. A phase never
  starts twice; only a guess from the saved times is ever taken back.
- With no saved timeline there is nothing to convert by: `ph` is compared with the boss
  mod's number, counted on where it repeats.
- **Not handled yet:** hand-written notes for Lost Explorers and Ula'tek, where Northern
  Sky and the boss mods divide the fight differently. They need a table per boss.

### `pace`

How much health the boss had in our last kill and in our best pull, for the bar
that compares them with this pull. Shape, with an example:
[`pace-contract.json`](../tools/addon/pace-contract.json). Made by
`guild-cloud-server/pace.mjs` from the line in every pull's report
([PullDesk.md](PullDesk.md), "The boss's health line").

- **`hp`**: one value every 3 s from the pull on, in tenths of a percent, at most
  400 (20 minutes). A whole line goes on to the last 3 s of the pull, and a kill's
  ends at about 0. A shorter one stops where it can't be compared any more: shortly
  before the boss got a second health bar, or at a hole in the log.
- **`seconds`** is always there, the pull's length. By it the addon tells a whole line
  from a cut one: a kill's `hp` must reach to within 6 s of `seconds`. If it ends
  earlier, the bar stops at that second; if not, it goes on against 0% after the kill.
- **`at`** is the pull's start, or the server's time at its end if the raider's PC clock
  was ahead of that.
- **`kill`** is the newest kill. **`best`** is the wipe with the least health left,
  then the longest one; `left` says how much. Where the boss gets a second health bar,
  `left` and the choice go by the percent the app recorded, as on the Dashboard.
- **Pulls that count:** the guild's own with a log of ours. No imports, pickup
  groups or resets. Normal, Heroic and Mythic each have their own; flex Mythic (233)
  is 16.
- **No entry:** a fight with two or more bosses (another enemy with 30% of the boss's
  health, at most 3 of its kind); a boss that was not hit in the first 10 s; a boss in
  `LEFT_OUT` (`pace.mjs`), for one that is not the first boss frame in game.
- **One odd pull changes nothing.** The longest kill says who the boss is and whether
  there are several, or before the first kill the longest wipe that saw a boss. If most
  of the long wipes saw two bosses, there is no entry. Pulls that saw it differently are
  not compared with.
- At most 40 entries, the bosses pulled last. No raider names.
- The hint (`reason: "pace"`) goes out when this part changed: a kill or a better
  pull, not every pull. An older server sends no `pace`, an older addon ignores it.

### `roster`

`players: { <pid>: { name, role } }` (no Discord ids or notes),
`chars: { <cid>: { player, name, realm, key, class, spec, status } }`,
`byCharacterKey: { <key>: <pid> }` so a reminder or a loot row matches
whichever alt someone is on.

**`key`** (rows, chars, loot chars): `asciiLower(name) .. '-' .. realm`, the realm
ASCII-lower-cased (`[A-Z]` → `[a-z]`, matching Lua 5.1 `strlower`, leaving
accented capitals like `Å` untouched) with spaces, apostrophes and hyphens
removed, which is what the addon builds from `UnitName` + `GetNormalizedRealmName()`:
`strlower(name) .. "-" .. (strlower(GetNormalizedRealmName()):gsub("[%s'%-]", ""))`.
(Stricter than the server's `characterKey`, which keeps hyphens.)

### `loot` (server-side privacy)

The Wave 5 boundary, enforced here and not by the Toolkit or the addon:

- **lootEdit:** `scope: 'guild'`, every roster character.
- **lootView:** `scope: 'self'`, only the characters on the caller's own
  roster card. A teammate's sims, wishlist or ledger rows never reach a
  raider's `Data.lua`. No card: `chars: {}`.

`season: { id, label } | null`;
`items: { <itemId>: { name, slot, encounterId|null, token?, classes?, tokenSlot? } }` (the season's
loot table, the same for everyone with lootView). `token: true` marks tier and
context tokens, which the game reports as Miscellaneous/Junk (15/0) or
Reagent/Context Token (5/2) (probe `12.1.7`): match tokens by item id, never
by item type. Tokens also carry `classes` (class tokens that can use it, such
as `MAGE`; left out when Blizzard names none) and `tokenSlot` (`HEAD`,
`SHOULDER`, `CHEST`, `HAND`, `LEGS`, or `ANY` for a context token whose text
names no slot; left out when unknown). A token cached by an older server gets
both after one background refetch.
`chars: { <cid>: { player, name, realm, key, spec, wishlist: { <itemId>: { rank,
note?, spec? } }, got: [itemId], sims: { <specId>: { <raid-myth|raid-heroic>:
{ <st|2t|aoe>: { <itemId>: [gain, pct] } } }, ledger: { count, byKind } } }`.
Ledger counts are the current season's rows (all kinds).

#### `loot.setup`: the guild-wide loot setup (RoomForty_Loot)

```text
{ v: 1,
  answers: [{ id, label, short, kind, on: 'gear'|'token'|'both' }],   // button order
  council: [<key>, ...] }                                            // sorted
```

The same for every caller with `loot`, raider or officer. It exists because in
RCLootCouncil the answer buttons belong to whoever is master looter and officers
must be added to the council by hand; ours needs no setup from anyone.

- **answers:** the fixed list in `loot.mjs` (`LOOT_ANSWERS`). `id` is the
  response key of the label (`os-m`), `kind` comes from the Loot settings
  response map, so an officer's change is followed. `Pass` is always `other`.
- **council:** the `key` of every named character (mains and alts) on the roster
  card of each person who has `lootEdit`. Real permissions, never the "view as"
  role. No Discord ids or person names. A person with no card or no characters
  is not on it.
- **When Discord can't be asked,** the last known answer per person is kept, and
  the log says so once. It is held in memory only: after a server restart during
  a Discord outage, officers whose access comes from a Discord role are missing
  until Discord answers. The owner and `lootEdit: true` overrides still count.
  A change that rules `lootEdit` out whatever their roles are still applies.
- **Cost:** one computation serves every bundle for 30 s. A roster or
  permission change drops it. A bundle waits at most about 13 s for Discord
  (5 s for the member list, 8 s for single lookups).
- **Freshness:** when a recompute gives a different list, everyone is sent
  `addonBundle` (`permissions`), also when the change was to one person. A
  Discord role change is announced by nothing: it is picked up by the next
  bundle build after the role cache (5 min) and this one have expired, such as a
  Toolkit's safety poll.

## Live hint: `addonBundle`

On the event stream (`/api/guild/:guild/events`), `event: addonBundle`,
`data: { reason, reasons }` with reasons from `plan`, `auras`, `roster`, `loot`,
`permissions`, `timers`, `pace`. No
ids or data: the Toolkit refetches the bundle (an unchanged hash costs a 304).
Coalesced on the server for 1 s; the Toolkit should still debounce.

| Change | Who is told |
| --- | --- |
| Any cooldown plan or aura sound list, the roster team, Loot settings | everyone connected |
| A new last kill or best pull (`pace`) | everyone connected |
| A wishlist | its owner and connected lootEdit |
| Sims or ledger rows | the same people `lootSims` / `lootLedger` go to (owners and lootEdit) |
| A person's permissions (role, bucket or override) | that person; everyone for a guild-wide change |
| The loot council list (or a permission change before the server has built one) | everyone connected |

## Loot awards back to the ledger

`POST /api/guild/:guild/loot/ledger/import` (and `/preview`), **lootEdit only**
(the master looter's or an officer's Toolkit; a raider's Toolkit doesn't send):

```text
{ source: 'toolkit', awards: [{ rfAwardId, at, player, itemId, itemName?, ilvl?,
  encounterId?, difficultyId?, bossName?, instance?, response, responseId?, note? }] }
```

- `rfAwardId`: `^[A-Za-z0-9_-]{8,61}$`, unique per award and stable across
  syncs (the addon makes it once, at award time). Row id `rf-<rfAwardId>`.
- `at`: epoch ms. `player`: `Name-Realm`. `difficultyId`: 14–17 or dropped.
- `kind` from `response` / `responseId` through Loot settings, as for RCLC.
- Same answer as an RCLC import: `{ imported, duplicates, total, warnings }`.
  Re-sending awards is safe: known ids, and deleted ones (tombstoned), are skipped.
- At most 2000 awards per call.

### Awards to the ledger: what the addon writes

`RoomFortyDB.lootAwards[rfAwardId]`, written by whoever made the award, never for
a test session:

- A row: `{ rfAwardId, at (epoch seconds), player "Name-Realm", itemId, itemName,
  ilvl?, encounterId, difficultyId, bossName?, response (the answer's full
  label; "Awarded" with no answer), responseId?, note? }`, plus `winner, sid, i,
  k` for the addon's own bookkeeping.
- A tombstone: `{ rfAwardId, undone = true, at }`. Written when an award is
  undone or given to someone else, by whoever did it (their row for it may
  already have been sent) and by whoever wrote the row, once they hear.
- With two leads, each writes only what they awarded. An award id never has two
  winners: a new winner gets a new id.
- Both are kept 30 days, at most 500 in all.

A row is written as soon as the award is made. Someone who logs out before
hearing another lead's later change can export a row that is out of date; that
lead's tombstone for the old id corrects it.

### Undone awards

The addon keeps `{ rfAwardId, undone = true, at }` in `lootAwards` for an award
that was undone or given to someone else. The same call takes these as
`undone: [rfAwardId, …]` (at most 500; `awards` may then be empty).

- The server applies `undone` before `awards`, so it wins. It removes row
  `rf-<rfAwardId>` and remembers the id even with no row yet, so another
  officer's copy of the award is skipped. One audit entry counts removed rows.
- The answer then also has `undone` (the ids recorded) and `removed`. An older
  server answers without `undone`: the Toolkit keeps those ids and sends them
  again at most once per bundle sync.

## Loot sessions

`RoomForty_Loot` holds our own loot council's sessions, its windows and the trade
list. It is on by default since 0.2.12 (`modules.Loot.enabled`); while off it
registers no handlers and sends nothing. The leader's addon rolls only when more than
half of the raid is in your guild (`Loot.IsGuildRaid`), so a pug's loot is left alone.
What was missed (`L_SYNC`) is asked for in raids only, never in a party or LFR, and the
council answers only in a guild raid. `/tk loot` shows the state, `/tk loot
on|off` flips it, `/tk loot test` plays a made-up session that is never sent.

`/tk ver` (the Version check page) shows who has the addon, which version, how new
their plan is, and whether they pass on loot by themselves, or why not ("Can't tell"
when a newer addon answered something this version doesn't know). Whoever needs
something is on top. At a ready check the loot leader's addon asks the same without
the page (`Check.lua`) and names in chat, to them only, whoever has to press Pass by
hand.

`VER_REQ` is never sent or queued while the game holds messages back (a fight): the
page says so and keeps the answers it has. Coming back to the page within 30 seconds
doesn't ask again. Our request sends `addons = {}`; a request from an addon before
0.2.13 that names addons still gets their versions, and one that names none gets those
in `RoomFortyDB.trackedVersionAddons`.

Answer buttons and the council list come from `Data.lua` `loot.setup`. Messages
go over `RF.Comms` (`i` = item, `q` = the sender's increasing number):

| Kind | Payload | Accepted from |
| --- | --- | --- |
| `L_OPEN` | `s, b, d, t, x, n, e?, q` | council with lead or assist |
| `L_ITEM` | `s, i, l, c, q` | council with lead or assist |
| `L_ANS` | `s, i, a, n, w, q` | anyone in the group, for themselves |
| `L_VOTE` | `s, i, c, v, q` | council |
| `L_AWARD` | `s, i, k, c, a, r, q` | council with lead or assist |
| `L_ITEMSTATE` | `s, i, o, q` | council with lead or assist |
| `L_CLOSE` | `s, q` | council with lead or assist |
| `L_LEAD` | `c, q` | the current loot leader |
| `L_RUN` | `on`, `f`, `x?` | council: `x`, maybe empty: their addon rolls for the raid, except maybe on these bosses (ids); without `x` it doesn't. For 0.2.14 and older: `on` = 1 rolls on everything, `f` = 1 in flex Mythic too |
| `L_SYNC` | `s?` | anyone in the group (once per login or group join) |
| `L_STATE` | see below | council |

- The higher `q` wins, then the higher character key, so order and repeats don't
  matter. Answers older than the latest "again" don't count.
- Only council members answer `L_SYNC`, the lowest key first, and the same
  asker at most once per 20 s.
- `L_STATE` goes to the raid channel addressed with `to`, so other council
  members hear it and stay quiet. One message is a session header `{ s, to,
  m = { b, d, t, n, e?, q, by }, cl? }`, the hand-over `{ to, ld = { c, q, by } }`,
  or part of one item `{ s, to, i, it, st, ag, w, a, v }`.
- Award id: `rf-<session>-<item>-<copy>-<base36 q>-<writer hash>` (ids without the
  hash, from earlier builds, stay valid). A new winner gets a new
  id; the same winner with a changed answer keeps it; an undo carries the id it
  takes back. Two leads awarding one copy at once settle on one winner and id.
  Ledger rows follow this (see "Awards to the ledger" below).
- Unsent changes wait in `RoomFortyDB.lootOutbox` until `RF.Comms` has sent
  them, and go out after a `/reload` once in a group. Dropped after 24 hours, if
  their session is gone, or when the module is switched off; never for tests.
- What was still waiting when we left a raid (`left`, for a session with `s.raid`) waits
  for a raid that is mostly guild: not for a party, LFR or a pug, and losing assist there
  doesn't take an award back. What is done after the raid goes to the group it is done in.
  A login in no group counts as having left only after 5 s, as the game tells of the group a
  moment later. Who is in our guild can load without an event, so in a raid we look every 5 s.
- An `L_AWARD` still unsent when its sender loses assist or leaves the council is
  taken back on their screen (the ledger row is tombstoned), said in chat, and the
  council is asked for the session again (`L_SYNC`).
- A hand-over ends when you leave the group, are in none at login, or it is 12
  hours old. A `/reload` mid-raid keeps it.
- It also ends when its target leaves or loses assist. The ended one keeps the
  stamp, as `ld` without `c`, and at that exact stamp ended beats active on every
  client, in any order.
- When members pass a hand-over on to a newcomer, a newer one (or its end) is
  still sent after someone else has sent an older one.
- On leaving the group, unsent `L_SYNC` and `L_STATE` and pending replies are
  dropped. Unsent changes are kept.
- `L_GIVEN { s, i, k, c, q }` (from whoever opened the session, or a loot lead):
  copy `k` is in winner `c`'s hands. It rides along in `L_STATE` as `w[].g`, and a
  new winner starts over. Whoever opened a session holds its drops.
- `L_ROLL { l, c }` (loot leader only, never kept for later): the leader's own roll
  on `c` drops of `l` is in, so the others may pass. `loot.run` is the leader's one
  switch for rolling and asking; it counts only while they lead loot.
- `LOOT_CHANGED` with a nil session means the leader or roster may have changed:
  windows should redraw what depends on it.
- Sessions are saved in `RoomFortyDB.lootSessions` for 7 days, at most 40.

### Rolls

`RoomForty_Loot/Rolls.lua`. Only in Normal, Heroic and Mythic raid instances
(difficulty 14, 15, 16). Raiders get no window to roll in: they trust the loot
leader's addon and pass at once. Not trusted: a leader who may not be able to roll, as
a drop that everyone passes and nobody rolled for is gone.

- **Loot leader** (`Loot.Running()`): rolls Need, else Greed, else Transmog on
  tier and context tokens and on epic or better gear, and confirms the
  bind-on-pickup question for those rolls only. A roll counts once the
  game's own loot history has it (`C_LootHistory`, `playerRollState`), and is told to the
  raid then. The window events prove nothing: a Need closes its window without
  `CANCEL_LOOT_ROLL`, others close while `RollOnLoot` still runs. Not in the history 5 s
  after its window closed or ran out: one chat line, nobody is told. The same when no roll is allowed.
- **Passing at once** (Evi, 12-30): a leader whose addon rolls for the raid says so with
  `L_RUN` (`x`), on a change, at a ready check and when someone joins. Raiders then pass
  the same drops as soon as they show, unless the leader is offline or not surely near.
  Without `L_RUN` they wait for the word of each roll, as below. A ready
  check forgets what was said before: a leader who took the addon off the game's list and
  did a `/reload` never says so. `L_RUN` skips the outbox and goes ahead of a plan in `RF.Comms`.
- **A leader already saved to a boss** may get no roll on it [VERIFY], and then a drop that
  everyone passes is gone. Their addon reads the lockouts of the raid they are in
  (`C_RaidLocks.IsEncounterComplete` per journal boss, without those this raid killed since the
  leader came in: outside, it may have been reset), says so at a ready check or pull timer and on `/tk loot`, and lists them in `L_RUN` (`x`). On those bosses,
  and when the drop's boss isn't known, raiders wait for the word of each roll. No word of any
  after 5 s: one chat line that says to roll themselves. Until the game has read the lockouts
  (`UPDATE_INSTANCE_INFO`), and outside the raid, the leader's addon sends no `x`.
  No warning on Mythic (16), where a boss you killed is dead in the one raid
  you can enter. A second night in the same Heroic raid gives one line too many.
- **Mixed versions** (#407): a window that shows for a moment beats a drop that nobody rolled
  on. A leader on 0.2.14 or older sends `on` without `x`, so we wait for their word too, and the
  same chat line comes when there is none. The other way round, our leader sends `on` = 0
  while `x` has bosses: those addons would pass on every boss. What can't be helped: an old leader
  who is saved to a boss, in a raid where only old addons get a window.
- **A raid leader whose name never loads** on someone's client: a council member they hear
  but can't find, while only the leader's place has no name, is the leader. Without that an
  officer with assist thought they led, and rolled too. Their sessions and awards count as the
  leader's. Only for messages on the group's own channels (`RAID`, `PARTY`, `INSTANCE_CHAT`),
  and never for ourselves: while we lead, the leader's place is ours, with or without a name.
- **Gathering:** 3 s after the last new roll, at most 10 s after the first, it
  opens one session per boss, and sends `L_ROLL` for drops not told yet. The boss is the
  last kill of the past 10 minutes, else 0. A later roll opens another session.
- **Everyone else:** `L_ROLL` names an item and a count, not a roll, so per item
  they count the windows seen (rolled by hand or not) and the drops the leader
  has rolled on, and pass only when the leader's count is at least the windows'.
  Both are forgotten 60 s after the last window or word for that item (windows
  still up are counted again) and survive a `/reload`. `L_ROLL` still unsent
  after 60 s is dropped.
- A pass by hand (or by another addon) after our Need means the roll is not ours.
- **Item strings** in `L_ROLL` and sessions have the link level and spec fields
  blank, as those differ per viewer. Match bag items with
  `Loot.Rolls.ItemString(link)`.
- **`/reload`:** `RoomFortyDB.lootRolls` holds the last kill, won drops not in a
  session yet, the roll ids dealt with, what was seen per item and which drops in the
  loot history already stood for one of our rolls, one table per character; rolls still
  up are picked up again. Saved drops wait up to 30 s for the roster to say we lead again. Lost: a roll the server registered but we
  had not found in the history before the reload, a word that was not heard, and unsaved
  data after a crash or disconnect. Those go by hand.
- Losing the lead or switching off stops rolling and posting at once; drops won
  and not in a session are reported in chat.
- `/tk loot add [item link] [count]` (council with lead or assist) opens a
  session for items they hold.

### Loot from the bags

`RoomForty_Loot/Bags.lua`, `/tk loot bags` (council with lead or assist). It only reads
the bags; the sessions it opens are like any other.

- Lists every bound epic with a trade time in its tooltip, one row a copy, the least time
  first. All are ticked, except what isn't council loot (a recipe) or was put up before
  and nobody got.
- Copies in one of our own sessions of the last 2 hours aren't listed while they wait for
  an award or a trade: same item, level and difficulty, closest in time, and dropped before
  that session was opened (5 minutes of slack). Closed or skipped without a winner, they are
  listed again. [VERIFY] whether the trade time stands still while logged out: then a drop
  we already asked about is listed again after a longer break.
- One click opens a session per boss (`loot.items[id].encounterId`, else 0) and difficulty
  (from the item link, else the raid's), so the ledger has them as they dropped.
- `t` is when the raid was asked, so everyone gets the full time to answer. `e` is when the
  first of the session's drops can no longer be traded; without it that is `t` + 2 h.

### Council window

`RoomForty_Loot/Council.lua`. It sends nothing of its own: votes, awards,
"Ask again", "Skip item", "Close loot" and "Hand over" go through the session
actions above, so their sender checks apply.

- Opens by itself for characters on the council list (assist or not) when a
  session with drops appears, and for a session under 12 hours old still open
  after a `/reload`. Never for anyone else; a test session opens for whoever
  started it. `/tk loot open` or `/tk loot council` opens it again; for a raider `open`
  brings back the window to answer in.
- Hides during a boss pull, when nothing can be sent, then comes back. It stays
  open on trash: that is when loot is decided.
- Open sessions come first in the switcher, then those closed in the last 12
  hours, marked "(closed)"; their awards can still be changed.
- "Skip" stays while a copy is free; with some given it skips the rest. Undoing
  an award already handed over asks first.
- Rows: everyone whose answer isn't Pass, by the answer's place in
  `loot.setup.answers`, then votes, then items won this season (fewer first:
  `bis`, `upgrade`, `tier`, `catalyst`, `offspec` from `ledger.byKind`), then
  name. While you hide votes, votes don't order the list.
- "Waiting for": raid members whose class can use the drop, plus anyone who
  answered. "Ready to award" once all of them who are online have. Whoever can't use
  it is listed apart ("who can't wear it", or "use it" for tokens, trinkets, rings and necks): nobody waits for them, but they can be
  awarded it like anyone else, after a question.
- Personal, never sent: `loot.hideVotes` (profile), and
  `RoomFortyDB.lootBossNames[encounterId]`, remembered at the pull for titles.

### Trades

Whoever opened a session holds its drops and hands them over (`/tk loot trades`).
Nothing is sent for it beyond `L_GIVEN`.

- The holder's addon finds each owed copy by item id and item level in bags 0–5 (the reagent bag too),
  one bag slot per copy, and reads the time left from the tooltip
  (`BIND_TRADE_TIME_REMAINING`). Without a readable time it shows the session's
  `e`, or its opening time + 2 h, as "about".
- The loot leader also sees, read-only, what others hold, always with that
  estimate.
- On `TRADE_SHOW` with a winner, up to 6 of their items go in, looked at again after 0.5
  and 1.5 s for one the game refused, and so does one they win while it is open. Nothing
  is added while someone has accepted: a new award then waits for the next trade. An item
  shows in its trade slot only once the server has it; until then its locked bag item counts
  as put in. Nobody's trade is accepted for them. A copy counts as handed over on `ERR_TRADE_COMPLETE`, or,
  without it, when it has left the bags after the trade closed.
- Warnings at 30 and 10 minutes are chat lines on the holder's and the loot
  leader's own screens, never in combat.
- **Raid chat** (`loot.announce`, on): whoever makes an award says "Loot: [item] goes to
  Name." 2 s later, once it stands, and again when it changes hands or is taken back.
  Never the answer or a note, never a test. Instance groups use instance chat. While the
  game locks addon chat (a pull) it waits; a `/reload` meanwhile drops it.
- A test session is listed (marked "test") with the estimate, without warnings.
- Kept in `RoomFortyDB`: `lootWarned`, `lootOffered`,
  `lootTimerSeen`.

## In-game personal layer and interop

- **Pasted notes** (`/tk paste`) are the raider's own entries in
  `RoomFortyDB.personalReminders["<encounterId>-<difficultyId>"].custom[]`:
  `{ id, source: "paste", kind: "reminder" | "line" | "assign", at, baseRev, … }`.
  They add to the guild plan and never replace it; a pasted reminder that repeats
  a plan line (same phase, same spell or text within 1.5 s, and for teammates' lines
  the same target) is dropped. It is compared with the plan's own values, so moving,
  renaming or hiding a plan line never brings the pasted copy back, and with what a
  shown line plays now, so moving a line onto the copy gives one cue. A new paste replaces
  the last one for that boss. `/tk paste clear` removes them; `/tk push clear`
  removes them and live pushes. 0.1.0's `pastedNotes` are moved over at login.
- **Note fields** on top of the timed ones: `glowunit:<names>` glows those raid
  frames while the reminder is up, `colors:r g b a` (0–1 or 0–255) colors it, and
  an untimed `assign:<text>;tag:<who>` line shows on the ready check.
- **Untagged paste** (`0-16`, a note with no `EncounterID` header): on a boss with
  no guild plan and no paste of its own, its pasted lines play beside your own
  lines for that boss.
- **Your own entries** may carry `hidden` / `muted`. `/tk boss` lists every boss
  that holds lines of your own, plan or not.
- **Retimes before the pull:** an `offset` on a line the plan has before the pull
  (`t < 0`) is not clamped. The line may move to 0:00 or later and then plays
  like any pull-timed line. A line from 0:00 on still stops at 0 (a phase line at
  its phase start).
- **Missing phase:** a line whose phase the boss timeline doesn't have is placed at
  its stored `t`; it still fires on `ph` / `pt`.
- **Added lines** (the `/tk timeline` model) sit in the same `custom[]` with
  `source: "added"`, `kind: "reminder"` and ids `own:<epoch s>:<n>`. Hiding or
  muting an added or pasted line sets `hidden` / `muted` on the entry itself;
  `overrides` are for plan lines. An edited pasted line gets `edited: true` and is
  never dropped as a repeat; hiding or muting one is not an edit. In the model,
  pasted lines that aren't yours are read only, and a copy of a pasted line has no
  `tag`.
- **Moving in the model:** a line keeps its phase when the timeline doesn't list it
  (a wipe lists only the phases it reached), and an untagged pasted line edited
  from another boss keeps its `timer` / `ph`; both move by the distance dragged and
  stop at the phase start.
- **Breaks:** `/tk break <minutes>` (`cancel` ends it) goes out over `RF40` and as the break message
  BigWigs and DBM share (prefix `D5`, `\t1\tBT\t<seconds>`, 0 = cancel), and the
  same message from a leader or assistant starts our bar.
- **`/pull` and `/break`** do what `/tk pull` and `/tk break` do. They are ours only
  when no boss mod is loaded and no other addon has the word (checked just after
  login); a boss mod that registers it later still gets it.
- **Combat log** (`qol.autoCombatLog`, on by default): turned on on entering a kind
  of place chosen in `qol.combatLogIn` (ids with commas between; Heroic and Mythic
  raids by default) and off 5 s after leaving it, or after the choice is taken away.
  `advancedCombatLogging` is set to 1 out of combat. Only a log we started is
  stopped; a corpse run is not leaving. A log turned off by hand inside stays off
  until the next pull. "Mythic+ Dungeons" starts in the Mythic dungeon, before the
  key does. `qol.combatLogChat`: the line in chat.
- **Quality of life** (`RoomForty_QoL`, settings `qol.*`): auto-repair, the battle
  res tracker and the combat timer are off by default. Battle res reads the shared
  charges of spell 20484; secret values only ever reach widgets. A module adds its
  display to Move on screen with `RF.Preview.RegisterGroup` (see its comment for the
  fields), not with a case in `Preview.lua`.
- **Pace** (`qol.pace`, off by default) draws the boss's health against
  `RoomForty_Data.pace`; the game does the sum, the addon never learns the number.

## The `/tk` window

- `Profile.PAGES` (`Profile.lua`) is the whole window: the menu, each page's groups and
  settings, its buttons and the feature's own switch (`master`, shown in the header).
  `Settings.lua` only draws it. Add a setting there, on exactly one page; a test fails
  for one that has none, or two.
- The menu always shows every page, in the same place. "Off" beside a page means its
  feature is off.
- Rename a label freely, but keep the name it had in `old`: the search finds both.
- Overview, Reminders, Version check and Profiles draw content of their own above the
  settings: `CONTENT` in `Settings.lua`, by page id. Reminders has a still picture of the
  picked style (`Preview.PaintStill`), drawn again on a change only. Overview's cards are its page's `cards`; the
  version check draws itself in `ReadyCheck.lua` and again on `VERSION_CHECK_CHANGED`.
- **Move on screen** (`Preview.lua`; the button, `/tk move`, and still `/tk preview` and
  `/tk unlock`): everything we show in a fight, as a sample in a box to drag, with one bar
  for the picked one: arrows, X and Y, snap, Size and look, Put it back, Done. The window
  steps aside and comes back on its page with Done or Escape; a fight ends it and opens
  nothing. What is switched off shows only when you come from its page. Live displays hide
  between `PREVIEW_ENTERED` and `PREVIEW_EXITED`, so nothing is drawn twice.
  `Mover.lua` keeps the positions. The loot windows are not in it: drag them by the title.
- "Changed by me" lists what differs from the guild (typing "overrides" finds it too).
  A row, or a page's header, offers Reset, or Keep and Accept after a guild change.
- `Settings.Open("timers")` opens a page by its `id`.
- The icons are our own: `Media/Icons.tga`, drawn by `tools/addon/build-icons.mjs`. The
  game sees a new file only after a full restart; until then icons are green or blank.

## Fonts and windows

- `core.hudFont` ("On screen") is for what shows in a
  fight, `core.font` ("In windows") for our windows; both are Outfit by default. A font
  picked before there were two stays on both.
- Eighteen open-license fonts ship in `RoomForty/Media/Fonts` (`OFL.txt` lists them and
  what was changed). `Theme.ListFonts` offers ours, the game's, then SharedMedia's; a
  file the game can't find falls back to Friz Quadrata. Never add a commercial font.
  Outfit has no Cyrillic: such text needs another font, e.g. PT Sans Narrow.
- `Theme.StyleFontString` remembers every text of our windows, so another font reaches
  all of them at once (`Theme.CheckWindowFont`). Don't call `SetFont` on one yourself.
- A raider's font can be much wider than ours. `Widgets.CreateButton` takes `width` as the
  least and grows with its words: hang the next control on its `RIGHT`, not on a number.
  `fixed = true` is for a button that fills its place (a list row, a column).
- What lies under a window or an open list must not show through: `bgShell`, `bgSidebar`
  and the header colors are solid. Lines are one `Theme.Pixel` thick, or they look uneven
  at most UI scales.
- Settings, the timeline and the paste window can be dragged off
  the screen. Opening them again, or a `/reload`, brings them home; `/tk` on moved
  settings brings them back before it closes them. The loot windows remember their
  place, so they stay on the screen.
- A loot test left open doesn't open windows by itself after a `/reload`
  (`Loot.MayPopUp`); `/tk loot test`, `answer` and `council` still find it.

## `/tk timeline`

`/tk timeline [test|boss id [14|15|16|17]]` shows one boss: a lane per boss ability
(a cast with a cast time is a bar; what it lasts after it lands is a lighter part, with
a line for each tick once they are 6 px apart), your reminders, and everyone else (folded).
"My reminders" holds the plan's lines for you and the ones you added or pasted, in
the same lanes: green is added, beige pasted, the rest is the plan's. The
mouse wheel zooms, the wheel over the names (or with Shift) scrolls,
right-dragging moves, and hovering explains a line.

- It reads the plan with `SelectActivePlan` and never loads a boss into the
  engine, so looking around can't change what a ready check pushes.
- The boss list is planned bosses, then bosses with only your own lines, then
  the newest Encounter Journal tier that has raids (the current season can be empty).
  Reading it (`RF.WithJournalRaids`, also for the boss timers) selects that tier for a
  moment and puts yours back, with the raid and boss it was on; an open journal is left
  alone.
- It doesn't open in combat or during an encounter, and closes when either
  starts. Boss, zoom and scroll are kept until you log out or `/reload`.
- Drag the bottom-right corner to resize it (`RoomFortyDB.timelineWindow`, one size
  per account, kept inside the screen); double-click the corner for the usual
  1160 x 660. A fitted view stays fitted, a zoomed one keeps its time and zoom.
- `/tk timeline test`, also last in the boss list, is a practice fight
  (`TimelinePractice.lua`): a made-up boss with a plan for whoever looks, some
  changes already made to it, and Simulate. Its lines and every edit are in a table
  of their own, gone on `/reload`: never in `RoomFortyDB`, never sent.
- The recharge tail and the red "still recharging" mark use the planner's rule
  and `SpellCooldowns.lua` (generated from `tools/plan-spells/catalog.tsv` by
  `tools/addon/build-spell-cooldowns.mjs`). Only your own lines and plan rows of
  one character count; notes, group tags, hidden lines and lines in a missing
  phase don't.

- Under each raider every spell and item has its own lane, by name, with text-only
  lines last. A click on the raider's name folds them into one lane.

Editing (out of combat, `TimelineEdit.lua`):

- Click a line for Hide, Mute and Reset to plan; drag your own to retime it
  (0.5 s grid or a nearby cast, Shift for 0.1 s). Teammates' lines and pushed
  notes are view only.
- Each finished action writes the personal layer once and reloads the engine
  once; a canceled drag writes nothing. Ctrl+Z / Ctrl+Y undo and redo, per boss,
  until you log out or `/reload`. Edits to lines a plan no longer has are listed
  in the toolbar to dismiss.
- The keyboard is taken only while the window is shown, and every key but those
  combos (and Escape during a drag) goes on to the game.
- Escape cancels a drag first, then closes one layer at a time: a dropdown or the
  spell list, the editor (one with changes asks first; Escape again discards
  them), the selection, the window.
- Alt-drag copies a line into one of your own; middle-click deletes your own or
  pasted line. A delete from there, the strip or the editor shows "Deleted. Undo"
  for 6 s.

Reminder editor (`TimelineEditor.lua`):

- Double-click an empty lane spot to add a reminder, or a line (or Edit in the
  strip) to change it. View-only lines don't open. Nothing is stored until Save,
  which is one model edit: one write, one undo step, one engine reload.
- Your own and pasted lines change everything the engine plays, and only the
  fields you touched are written. "Only on this spec" stores `tag` = your spec ID
  (not offered on pasted lines). Glow names are stored as a list, a color as
  `{ r, g, b, 1 }`: from the game's color wheel or a class color, none = white.
- A line of your own is about a spell (`spellId`) or an item (`itemId`), never
  both. An item is picked from what you carry (usable consumables, on-use gear,
  and always a healthstone); its name is saved as `text`, so the Toolkit and other
  clients can show it. The server stores it like any other field. An addon from
  before `itemId` shows the text with the note icon.
- `displayType`: `icontext` (Big Text with the spell's or item's icon in front, the
  default), `text`, `icon`, `bar`, `circle`. An addon that doesn't know `icontext`
  uses its own default.
- A plan line has the same form as a line of your own. What you change is an
  override: `offset` from the time, and any of `text`, `spellId` or `itemId`,
  `displayType`, `colors`, `duration`, `countdown`, `soundName`, `ttsText`,
  `ttsDisabled`, `ttsTimer`, `glowUnits` and `tag` (your spec ID, for "This spec
  only"). It is yours alone; the plan and the raid don't change. An emptied field
  goes back to the plan's. A line without a note follows its new spell's name.
  A guild server from before these fields drops them when it saves, so they stay
  on this PC until it is updated: release the server before the addon.
- Closing a changed draft yourself asks first, and so do the toolbar's boss and
  difficulty, the window's X, Simulate, another line, and deleting the line or
  undoing it away.
- A close you didn't choose loses nothing: combat, an encounter, a pull timer or
  `/tk timeline` on another boss keep one changed draft in memory (never in saved
  variables, gone on `/reload`). It reopens with its boss and difficulty, or when
  the pull timer is called off, and fields you hadn't touched follow the line. It
  is dropped if the line is gone, or for a newer draft put away the same way (said
  in chat).
- Play stops only its own speech and sound, so a real callout waiting behind it
  is still said.
- Alt-Z closes nothing for good: a changed draft comes back with the interface,
  silently. An unchanged editor comes back closed.
- The time field stops where a drag does (-1:00, the pull or the line's phase
  start) and says so instead of moving what you typed.
- It doesn't open while a pull timer runs. It says when the chosen style is turned
  off in `/tk`, when the countdown is silent and when the line is muted or hidden.
- A dropdown with more than 12 choices (sounds, the boss list, the sound, font and
  bar pickers in `/tk`) has a search box: every word typed must be in the name, in
  any order and case. Enter takes the first match, Escape closes the list.
- Everything you hear is in one Audio section: sound, voice, words, how early it
  plays ("Play it 5 seconds before it's due", `ttsTimer`, for a sound as much as
  for the voice) and the countdown, with a sentence that says what it comes to.
- Spoken countdowns are off unless a line has a `countdown` of its own (yours or
  the plan's), or `audio.countdownEvery` ("Count down every reminder") is on.
  `audio.countdownEnabled` off still silences them all, and warning with "One
  sound" still plays before every line. The numbers on screen don't depend on any
  of these.
- Our voice clips are at the end of the editor's sound list ("Rally -Toolkit voice").
- The spell list (`TimelineSpellbook.lua`) is read from your spellbook when the
  editor opens. If that fails, type the spell ID.

Simulate:

- Click the time ruler to set a start point (by default just before your first
  line), then Simulate plays your compiled lines of the shown boss with the real
  on-screen reminders, drawn above the window.
- Speed 1x, 2x, 5x or 10x, also while it runs (`Engine.Clock` is the clock reminders
  run on). The voice speaks up to 2x and countdown numbers only at 1x, because they
  would fall behind; sound files always play.
- It never counts as the loaded plan, so nothing is pushed while it runs. Stop,
  a pull timer, a ready check, combat, an encounter, closing the window,
  switching boss and Move on screen all end it and restore the loaded boss.

## Our sounds

`RoomForty_Sounds` is a folder of its own (voice clips, alert sounds and an index)
that comes with the Toolkit app, not with addon releases. `RoomForty/Sounds.lua`
reads its index. Without the folder everything sounds as it did before.

- **Countdowns** always use our recorded numbers, whatever the voice settings.
- **Sound at zero** (`audio.countdownEnd`, default "Target (low) -Toolkit", or None)
  plays 0.15 s before the line, together with its callout, and only after a
  countdown that was heard (a callout more than 0.3 s early ends it without a 0).
- **Callout voice** (`audio.voice`): Windows speech (default), or the Toolkit voice:
  then a callout one of our clips says word for word plays that clip, and Windows
  speech reads the rest.
- A voice clip can also be picked as the sound of one line. A clip waits its turn
  like speech, so callouts and numbers don't talk over each other.
- The alert sounds are in every sound list, by kind from quiet to loud, and in
  SharedMedia for other addons. The voice clips are not. A name is the sound, then
  `-Toolkit` or `-Toolkit voice`; lists show ours in gold, plans and settings save
  the plain name.

## Boss timers

`RoomForty_Timers` (its own folder, so installing it needs a full WoW restart) is
off by default (`modules.Timers.enabled`). On, it follows Blizzard's encounter
timeline, draws boss bars, big text and boss warnings, plays sounds and countdowns
and says how a pull went. Off, it changes no game setting and shows and plays
nothing; it still listens for "Timer lengths" below.

Timers come from, in this order: Blizzard's timeline; our saved boss timeline
(`bossTimelines`), only if Blizzard has sent nothing 3 s into a pull, marked as
estimates and never spoken; and the pull timer.

### Commands

- `/tk timers` (status), `/tk timers on`, `/tk timers off`
- `/tk timers test` (25 s of made-up timers, big text and a warning; works while off), `test blizzard`
  (Blizzard's Edit Mode samples), `test cancel` (or Escape, or the Stop bar)
- `/tk timers check` (what works here, and the last boss pull), `check guesses`
  (the guesses of that pull; the game never says whether one was right, so compare
  them with the pull's log in the Toolkit)
- `/tk timers stats [boss id]`

### Settings

| Key | Default | |
| --- | --- | --- |
| `modules.Timers.enabled` | off | |
| `modules.Timers.muted` | off | |
| `timers.estimates` | on | Saved times when Blizzard sends nothing |
| `timers.useGuesses` | off | Name a timer by comparing its length with the saved timeline |
| `timers.collect` | on | Save how long boss timers were |
| `timers.useLearned` | on | Names and phase starts from `timerLengths` |
| `timers.hideBlizzard` | on | Make Blizzard's timeline and warnings invisible |
| `timers.soonAt` | 5 | Seconds left at which a timer is "soon" |
| `timers.pullCount` | on | Count the pull aloud (never with BigWigs or DBM) |
| `timers.resultLines` | on | Kill and wipe lines (never with BigWigs or DBM) |
| `timers.barWidth`, `barHeight`, `barSpacing`, `barFontSize` | 260, 22, 4, 12 | |
| `timers.barGrowth` | `UP` | `UP`: soonest at the bottom; `DOWN`: at the top |
| `timers.maxBars` | 8 | |
| `timers.decimalsThreshold` | 3 | Tenths below this |
| `timers.roleIcons` | on | Blizzard's role and effect marks |
| `timers.big`, `timers.bigFontSize` | on, 26 | |
| `timers.warnings`, `timers.warningFontSize` | on, 24 | |

### On screen

Anchors `timersBars`, `timersBig` and `timersWarnings` (`/tk move`).

- **Bars:** every timer, soonest first. Estimates are dimmer with `~`, a paused
  one is held, one waiting for its cast shows "now" and pulses. The pull bar is
  left out with BigWigs or DBM, which draw their own.
- **Big text:** the last `soonAt` seconds. By default only abilities Blizzard
  marks at its highest level, plus your `emphasize = true` ones; unreadable
  levels show. The level is applied by making the last-seconds color of the
  others transparent, so it only happens while Blizzard's displays are hidden.
  With BigWigs or DBM: only picked abilities that we can name.
- **Warnings:** Blizzard's text, three at most, for the warning's own duration.

A bar or line Blizzard hides (a transparent color) still takes its place: the
addon can't read that it is hidden. So there are six places for big text.
| `timers.victorySound`, `timers.wipeSound` | None | Played after a kill or a wipe (never with BigWigs or DBM) |

Choices per ability are per profile and the same on all difficulties:
`profile.timerChoices["<encounterId>"][spellId] = { color={r,g,b}, bar,
emphasize, message, countdown, name, soundWarn, soundCast, soundSoon }`. Only
changed fields are stored. `bar` and `message` default to on, `countdown` to off,
and `emphasize` (big text) to unset, which follows Blizzard's level. Sounds must be SharedMedia files: the built-in names are
sound kits, which Blizzard can't play for a timer. Statistics are per account:
`RoomFortyDB.bossStats["<encounterId>-<difficultyId>"] = { name, kills, wipes,
best, bestAt, firstKillAt, lastAt }`.

### What Blizzard hides

In a fight, addon code can't read which ability a timer is: its spell, name,
icon, severity, "approximate" flag and colors, and a warning's text, names, icon
and color. They can only be handed to a widget, and only `Sealed.lua` does that.
Time left, state, duration and a warning's severity are readable. So a choice for
one ability works in one of two ways:

- **Exact:** colors and sound files are given to Blizzard before the pull, and
  the game applies them. "Don't show" is a transparent color.
- **Guessed:** countdown and rename need the ability, so they work only with
  `timers.useGuesses`, and only when every timer that arrived together matches
  exactly one saved ability.

With BigWigs or DBM loaded we leave Blizzard's colors, sounds, displays and
settings alone. Otherwise colors and sounds change out of combat only, the game
settings we raise (`combatWarningsEnabled`, and with hiding
`encounterTimelineEnabled` and `encounterWarningsEnabled`) are remembered in
`RoomFortyDB.timersCvars` and put back, and Blizzard's displays are made
transparent, never removed. Its timers would still show a tooltip under the mouse, so
theirs is off meanwhile. After a `/reload` in a fight the timeline goes transparent at
once, the rest after the fight. Colors and sounds go back at logout and `/reload`
too, since Blizzard may keep them; what can't, as in a fight, waits in
`RoomFortyDB.timersEvents` for the next session.

### For the display code

`RF.Timers`: `IsOn()`, `Refresh()`, `HasBossMod()`, `Engine.List()` (soonest
first; read only), `Engine.Get(key)`, `Choices.Get/Set/Reset`,
`Sealed.PutName/PutIcon/PutBar/PutColor/PutShown/PutWarning`, `Results.Get`.

Record: `{ key, kind = "boss"|"estimate"|"pull"|"test", id, duration, queue,
endsAt, remaining, state = "active"|"paused"|"queued"|"finished"|"canceled",
blocked, soon, ability, guess, label, icon, sealed }`. `queued` means time is up
and the cast hasn't been seen. `sealed` is opened only by `Sealed.lua` and never
saved, printed or copied.

Callbacks (`RF.RegisterCallback`): `TIMERS_STARTED(rec)`, `TIMERS_UPDATED(rec)`
(paused, resumed, blocked, color, queued, moved, or named by a guess),
`TIMERS_SOON(rec)` once, `TIMERS_ENDED(rec, "cast"|"canceled"|"cleared")` (the
record is dead after it), `TIMERS_WARNING({ duration, severity, sealed })` and
`TIMERS_RESULT(result)` with `{ encounterId, difficultyId, name, kill, seconds,
best, previousBest, newBest }`.

## Auras

`RoomForty_Auras` (its own folder, so installing it needs a full WoW restart) is off
by default (`modules.Auras.enabled`). It shows debuffs on me, debuffs on my co-tank
(while I tank in a raid with another tank) and defensives on me, in raids unless
`auras.where` says otherwise. Blizzard's `AuraContainer` frames read and draw the
auras; the addon reads none. Their buttons are locked while auras are secret, so a
changed look is applied when the lock lifts.

**For healers** (`Healers.lua`): two displays, each with its own switch, both off by
default and shown only in a healer spec unless `auras.healWho` is `everyone`.

- `auras.glow`: a glow on the raid frame of everyone with a debuff I can dispel (filter
  `HARMFUL|RAID`), in Blizzard's color for its type. Raid frames are found by `RF.Glow`.
- `auras.overview`: a row per raider, tanks first, then healers and damage dealers by
  name, with their debuff as a bar (`auras.overviewWhich`, default boss and role ones).
  The addon never knows which rows are empty: a dimmed plain row stands under each bar.

How it works, and what to keep when changing it:

- One container per raider, with an aura slot (one button) for each of the two, and up to
  four for the guild's glows ([Pictures](#pictures)). Auras makes at most 30
  containers, so there is room for 27 people next to the three displays, or for 25 when
  the guild has pictures on me and on my co-tank; in a bigger raid the last raid groups
  get none (said on the `/tk` page).
- A container belongs to a person, not to `raidN`. When numbers move, also in a fight, it
  gets the new unit and reads everything again.
- A locked button can't be moved or renamed. It hangs on a plain frame of ours, and that
  one is moved when raid frames are sorted. Nothing is parented to a raid frame or
  written to it. A row whose button has another raider's name stays off until the fight
  is over.
- The game can hide names in a fight. Then everyone keeps their seat. When the group's
  size changes meanwhile, `raidN` can be someone else: glows stay (they go by the number),
  rows are off until names can be read, and who joins gets a glow only then.
- In a fight nobody changes place: who leaves leaves a gap and gets it back on returning,
  who comes goes to the end.

**Guild sounds** (`Sounds.lua`, `auras.guildSounds`, on by default, only with the module
on) come from `RoomForty_Data.auraRules`: one exact spell on me, my co-tank, anyone in
the raid or a boss. The addon registers them with `C_UnitAuras.AddAuraSound` and the
game plays them; the addon never reads the aura. Every boss's rules are registered at
once. A rule with `diffs` needs that raid difficulty (flex Mythic, 233, counts as
Mythic); one without also plays outside a raid. Nothing is added or removed during an
encounter or while auras are secret; it waits for the restriction to end, looking again
every 3 s for a minute, then at the next event. At most 200 registrations: `always`
first, then this week's planned bosses, then the other bosses, highest encounter id
first; within each on me, co-tank, boss, raid. Raiders
mute single rules on the `/tk` Auras page (`auras.mutedSounds`).

**Playable sound names** (the game takes a file, not a SOUNDKIT id), so a rule's `sound`
should be one of: `Raid Warning`, `Ready Check`, or one of our sounds (`... -Toolkit`,
`... -Toolkit voice`). The Toolkit page offers only these. `Alarm Clock`, `PvP Queue
Ready` and unknown names play the raider's warning sound instead (the page says so).
A SharedMedia name plays for raiders who have that pack.

### Pictures

A rule in `RoomForty_Data.auraRules` can show a picture, beside its sound or instead of
it. Addons up to 0.2.14 play the sounds and skip the rest. The values and a sample are in
`tools/addon/aura-rules-contract.json` (`pictures`).

```text
{ id, spellId, name, on, unit,       // always there
  sound?,                            // absent: only a picture
  show?: { as, text? },              // with `look`, or neither
  look?: { maxDur?, dispel?, boss? },   // at least one
  who?, diffs?, every? }
```

| Field | Value | For the game's `candidateFilters` |
| --- | --- | --- |
| `show.as` | `icon`, `bar`, `text` (big) or `ring` when `unit` is `me` or `cotank`; `glow` (raid frames) when it is `raid`; no picture on `boss` | |
| `show.text` | optional, 1 to 24 characters: what a `text` says instead of `name`. Can be left over with another `as` | |
| `look.maxDur` | 1 to 600 seconds, can have a decimal | `maxDuration`: the aura's whole length, this number included. An aura without an end never passes |
| `look.dispel` | `Magic`, `Curse`, `Disease`, `Poison` or `Bleed` | `includeDispelTypes = { [dispel] = true }` |
| `look.boss` | `true` or absent | `isBossOrRoleAura = true` |

- **The traits pick the aura**, all of them together. `spellId` and `name` don't: the
  game refuses to pick a debuff on a raider by ID (`Blizzard_AuraContainerUtil.lua`,
  `CanApplyIdentityCandidateFilters`), so a picture also shows for look-alikes. The
  Toolkit page names them.
- **Never one a player put on:** `isFromPlayerOrPlayerPet = false` on top of `look`, as
  in the other displays. The page counts on it.
- **When:** as long as the aura lasts. `on` and `every` are only for the sound; `who`
  (who sees it) and `diffs` are for both, and read the same way.
- **Fits:** the server never sends a picture that isn't allowed for its `unit`, nor a
  `show` or `look` on its own.
- **At most 30** picture rules show on one boss: the `always` ones get a place first,
  then the boss's; within each on me, then co-tank, then raid, then by id. The server
  sends all of them and the page warns.
- **Order:** each list is sorted by `id`, and keys come in the order above, so the
  bundle hash only changes with the rules.

**In the addon** (`Pictures.lua`, `auras.pictures`, on by default, only with the module on
and where `auras.where` says). The ones on me and my co-tank have one place on the screen
for each kind, with a size and samples in Move on screen; a co-tank's says so on it. The
glows are drawn by `Healers.lua`, on the same containers as the healers' glow but for
everyone the rule is for, in amber and inside the healers' glow. A raider hides single
pictures on the `/tk` Auras page (`auras.hiddenPictures`).

- **Filter:** `HARMFUL` with the traits above. Debuffs from players or their pets and the
  harmless ones the displays skip are left out too; nobody picks those.
- **A rule we can't read** (an unknown trait, kind or unit) has no picture, so it never
  shows for more than the officers asked.
- **Made before the pull.** The next boss can't be known, so the buttons for every boss are
  made outside fights, and a fight never touches a button. After a `/reload` in a fight
  they are made right away.
  - **On me and my co-tank:** each has its own button, with its words and filters. When a
    boss fight starts or ends they are only switched on and off, and the plain frames they
    hang on are moved side by side. What changes in a fight waits for the lock to end,
    except a hidden picture: that goes at once.
  - **Glows:** a button for each on every raider would be too many, so the bosses share
    them. At the pull they get that boss's filters with `SetAuraSlotCandidateFilters`,
    then they are switched on. The game allows that in a fight, as for a group: both go
    through secure delegates, and only the buttons are locked
    (`Blizzard_CustomAuraContainer.lua` and `.xml`, `Blizzard_AuraContainerFrameProviders.lua`,
    12.1.7 and 12.2). The ones for every boss have the first buttons and stay on between
    pulls, like the other pictures. The rest are off then, and after the fight their
    filters are replaced by ones that no aura passes. So when the game refuses a boss's
    filters, that one glow stays off, and the last boss's never shows.
- **One button for one look.** Two rules, or two bosses, with the same unit, kind, words
  and traits share it.
- **Who goes first** when 30 containers and 150 buttons are not enough:
  1. the three displays (3 containers, 40 buttons);
  2. pictures on me and my co-tank (a container each, 32 buttons together): the `always`
     ones, this week's planned bosses, then the other bosses, newest first;
  3. a button on every raider for the healers' glow and one for their list, when switched
     on;
  4. the glows: each takes a button on every raider, so 3 or 4 fit on one boss, less the
     ones of 3. The `always` ones first, then the boss's.

  What doesn't fit is said once in chat, and on its row on the Auras page. Buttons can't
  be taken down again, so a healers' switch turned on later can need a `/reload`.

## Timer lengths

Shapes: `tools/addon/timer-lengths.contract.{sv.lua,json}`.

**Recorder** (`Recorder.lua`, `timers.collect`, also with the module off and beside
BigWigs or DBM). Saves `RoomFortyDB.timerLog = { v = 1, pulls }`, a pull being
`{ id, encounterId, difficultyId, startedAt, seconds, kill, build, bossMod, timers }`
and a timer `{ at, duration, ended, how }`: seconds from the pull; `how` 1 cast,
2 canceled or removed, 3 still running at the end (also what Blizzard closes on that
frame). Boss timers of raid difficulties 14 to 17 only, from up to 1 s before the
pull. Not kept: pulls under 20 s or with no timers, a pull joined by a `/reload`,
and single timers outside what the server accepts (over 900 s, or begun more than
5 s before the pull). At most 300 timers a pull and the 40 newest pulls.

**Learned** (`Learned.lua`, `timers.useLearned`) reads `timerLengths`, `sure` rows
only, length within 0.06 s. A length names a timer if one spell has it (the
phase's rows before the any-phase ones). Timers that arrive within 0.3 s and hold
every length of a `phases` row start that phase (`EncounterBus` source `"timers"`,
also with the module off). Never with BigWigs or DBM loaded: phases then come from
it, or from the saved pull's times until it reports, as before. After a learned start, the saved times
count on from it and stop before the next phase that was learned.

## Personal layer (server)

Each signed-in user has one personal doc: their own muted / hidden / retimed
reminders and pasted notes, kept apart from the guild plan. Wire shape:
[`tools/addon/personal-contract.json`](../tools/addon/personal-contract.json)
(`{ rev, owner, buckets: { "<encId>-<diffId>": { rev, overrides, custom } } }`;
`rev` is epoch milliseconds). Server: `guild-cloud-server/personal.mjs`, stored
at `<storage>/personal/<discordId>.json`.

- `GET /api/guild/:guild/addon/personal` (member): `{ personal: { rev, owner, buckets } }`.
- `PUT /api/guild/:guild/addon/personal` (member): body `{ buckets }`, answers `{ personal }`
  with the merged doc. A bad shape is `400` with a readable message.
- `GET /addon/bundle` adds `personal` (same shape) for the caller only, empty
  buckets included so the addon can stamp `owner`. Never a teammate's, and "view
  as" a role does not change whose it is. The bundle ETag changes with the doc.
- **Newest bucket wins**: per bucket, an incoming bucket replaces the stored one
  only when its `rev` is higher. An empty bucket (no overrides, no custom) is a
  tombstone and is kept, so a clear reaches the user's other machines. A `rev`
  more than 24 h ahead of the server clock is refused.
- **512 KB cap** per user. Over it the PUT answers `413` with a plain message and
  saves nothing (nothing is truncated).
- A change sends the `addonBundle` hint (`reason: "personal"`) to that user's
  connected Toolkits only; a PUT that changes nothing sends none.

### My personal edits (Toolkit, main process)

`src/main/addon/personalEdits.ts` (pure) and `WowAddonSync` serve the data behind
the "My personal edits" view from the server copy the Toolkit already holds.

- `personalEdits` answers `PersonalEditsView`: each boss's overrides labelled from
  its current plan (this raid week's highest `planRev`, else the highest of the
  rest, as the addon picks it). An override whose `cd:` / `note:` id is not in
  that plan is an **orphan**, computed on read and never stored; bosses with no
  plan (including `0-16`, an untagged paste) have none. Tombstones are left out.
- `personalDismiss`, `personalClearBoss` and `personalClearPastes` PUT only the
  changed buckets with `rev = max(Date.now(), prevRev + 1)`; clearing a boss
  writes an empty bucket (a tombstone), which is how it reaches the game. Game
  edits not yet uploaded are flushed first, then a forced sync writes the next
  `Data.lua`. The Toolkit never writes SavedVariables.
- Signed out, or a server without a personal layer: `available: false`, and the
  three change actions answer a readable error.

### Popup

`Popup.lua` is the raider's side of a session. It only reads the session and
writes through `Loot.Answer`.

- **Opens by itself** for an item you can answer, in an open session, that you
  haven't answered, for 5 minutes (`Popup.ANSWER_SECONDS`) from the session
  opening, or from "ask again". `/tk loot answer` opens it until the session is
  closed, for up to a day (`Popup.OPEN_SECONDS`) from the opening or "ask again".
  A stamp ahead of the raider's clock counts from when it was first seen.
- **Lists** every such drop from all open sessions, newest boss first. Skipped and
  fully awarded ones leave; one awarded to you says so for 60 s. Gear your class can't
  wear stands below the rest with Tmog and Pass only, and opens the popup too. Tokens
  for other classes, and trinkets, rings and necks no spec of your class can use (no look
  to collect), are counted on one line and listed on request.
- **Closed by hand** (X or Escape) it stays closed until a new drop, an "ask
  again" or the command. Saved in `RoomFortyDB.lootPopupHidden`.
- **Fights:** open on trash, where answers go out as usual; combat only takes the
  keyboard back from a note being typed. Hidden during a boss pull, back 1 s later if
  there is something to answer or a changed note is still unsent. While the game still
  reports a pull it tries again every second. A typed note and the scroll
  position are kept.
- **Notes** are only sent with an answer, or on Enter once you have answered. A
  change keeps the worn item levels first sent. "Ask again" keeps the old note
  as a draft.
- **Not in a group:** an answer can't be sent, so it isn't saved; the raider is
  told and the card stays open.
- A test session works with the module off; its made-up items are open to every
  class.
- With the module off nothing is saved except for a test session.

## Timer lengths: server

The game hides which ability a boss timer belongs to, but not its length. Shapes:
[`timer-lengths.contract.json`](../tools/addon/timer-lengths.contract.json) and
[`.sv.lua`](../tools/addon/timer-lengths.contract.sv.lua). Older servers have no
route and no `timerLengths`; both sides carry on without it.

**Toolkit** (`src/main/addon/timerLog.ts`): when SavedVariables change, any
signed-in member with auto-sync on sends the pulls of `RoomFortyDB.timerLog` not
yet sent this session, 20 to a post. Broken pulls are left out. After a `404` it
waits for the next bundle sync.

**`POST /api/guild/:guild/timers/lengths`** (member), `{ v: 1, pulls }` with at
most 20 pulls and 1 MB, answers `{ saved, known, skipped }`. A pull that fails
validation is skipped. Stored per boss and difficulty at
`<storage>/addon/timer-lengths/<enc>-<diff>.json`, the 80 newest pulls, with no
names or Discord ids. The same pull from several raiders (start within 5 s,
length within 3 s) is kept once: the record with the most timers that ended in a
cast, the first one on a tie.

**Learning** (`timer-lengths-learn.mjs`):

- A stored pull is matched to one of the guild's recorded pulls: same boss and
  difficulty, both a kill or both a wipe, length within 2 s, start within 120 s;
  where two fit, on either side, none match. Its boss timeline gives the casts. A
  wipe with a full log and no timeline gets one built in the background. A pull
  with no recording or no full log yet is looked for again for a day. The server learns at start, so the
  first bundle doesn't wait for it.
- A timer that ended in a cast may be any boss cast or cast start within 1.5 s.
  Per length and phase, the winner is the spell that explains the most timers at
  a steady offset (within 0.5 s of its median). Two spell ids of one name are one
  ability; a tie between two names gives no row. Two or more phases that are each
  `sure` of the same winner, with no phase that has another one or explains fewer
  than 9 of 10 timers, give one row with stage `0` (any phase) if that row is
  `sure` as well; otherwise each
  phase has its own row and counts only there.
- `seen` counts the timers, `right` those explained by a winner learned without
  that pull. `sure` needs 2 or more pulls, `seen` of 3 or more and `right`/`seen`
  of 0.9. From one pull `right` is the winner's hits and `sure` is `0`.
- A phase's signature is the lengths common to the batches that arrived with its
  start (within 4 s of the timeline's). Those timers count as the new phase.
  `sure` needs 2 or more pulls, 9 of 10 that got there, and the same set never
  arriving earlier in any pull.

**Bundle:** `timerLengths` (needs `planView`, else `{}`) covers every boss with
something learned, planned or not: the 40 raided last, at most 200 rows each,
`lengths: [[duration, spellId, stage, seen, right, sure]]` and
`phases: [[stage, [durations], seen, sure]]`. A change sends the `addonBundle`
hint (`reason: "timers"`).

