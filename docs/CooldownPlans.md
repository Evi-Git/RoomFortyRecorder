# Cooldown plans

A cooldown plan says which raider uses which cooldown when, on one boss's
timeline. The guild server keeps one plan per boss, difficulty and raid week
as a shared document that every open app edits live (`collab.mjs` is the
engine; see `docs/GuildCloudServer.md`).

Code: `guild-cloud-server/plans.mjs` (the `plan` document type and the plan
list), `src/renderer/plans/model.ts` (types, ids, who-may-edit and op
builders for the app; it mirrors the server, keep the two in step).

## Which plan

Doc id `<encounterId>-<difficultyId>-<yyyy>-<mm>-<dd>`, for example
`3182-16-2026-12-01`. Difficulty is 14 Normal, 15 Heroic, 16 Mythic or 17
LFR. The date is the raid week: the US weekly reset, Tuesday 15:00 UTC, as a
UTC calendar date (`weekOf`). A date that is not a Tuesday is not a plan id,
and any other id is refused ("Not a cooldown plan").

`GET /api/guild/:guild/plans` lists the plans that exist, newest week first,
at most 200, with row and cooldown counts and who changed it last. Pass both
`encounterId` and `difficultyId`, or neither.

## What a plan holds

```
v: 1
timeline: { pullId }   which pull's boss timeline to lay the plan on (null = the newest kill)
rows:     raiders, one per character: name, realm, class, spec, order, inactive
cds:      cooldowns: row (a row id), spellId, t (seconds from the pull start, 0 to 1800),
          optional ph/pt (phase and seconds from its start, for NSRT), note, anchor
          (the boss cast it covers: spellId and which cast), timer ('pull' or
          'phase': which clock the time is shown and sent on), countdown (0 to 10
          seconds, 0 = none), optional itemId, showSpellId and the look fields
          (below). Timer 'phase' (the default when the timeline has
          phases) makes ph/pt the cast's real time: on another reference pull it
          sits at that pull's phase start plus pt, like WoWUtils' "Dynamic Timer
          from Phase"; t is where it was placed. Timer 'pull' keeps t.
notes:    free notes on the timeline: t, text, optional ph/pt, who (who it is for),
          timer, countdown, spellId or itemId (its icon), and the look fields
abilities: boss abilities by spell id: kind (raid, tank, soak, debuff, move or
          other, for colours and filters), optional hidden. Missing until an
          officer sets one.
```

`who` is one of `all`, `tank`, `healer`, `dps`, `melee`, `ranged`, `g1` to `g8`,
`class:<TOKEN>` (`class:SHAMAN`), `spec:<spec id>` or `row:<row id>`; missing
means everyone (`WHO_PATTERN` in `model.ts` is the same pattern). Ability keys
are decimal spell ids (`^[1-9][0-9]{0,6}$`); an ability is set whole or by
`kind` / `hidden`, and removed whole or by `hidden`. `ph`, `pt`, `note`,
`anchor`, `timer`, `countdown`, `itemId`, `showSpellId` and every look field
can be removed from a cooldown (its `spellId` can't), `ph`, `pt`, `who`,
`timer`, `countdown`, `spellId`, `itemId` and every look field from a note.
There is no increment for them.

### How a line looks and sounds

All optional, on a cooldown or a note, directly on the line. A missing field is
the raider's own default. A list is always set whole. The limits and good and
bad values are pinned in `tools/addon/plan-look-contract.json`.

| Field | Value | In game |
| --- | --- | --- |
| `displayType` | `icontext`, `text`, `icon`, `bar`, `circle` | style |
| `colors` | 4 numbers, each 0 to 1 | text, bar and glow color |
| `duration` | 1 to 60 | seconds on screen before its time |
| `ttsDisabled` | boolean | voice off |
| `ttsText` | 1 to 200 characters | spoken instead of the shown text |
| `ttsTimer` | 0 to 30 | voice or sound this many seconds early |
| `soundName` | 1 to 100 characters | built-in or SharedMedia sound |
| `glowUnits` | 1 to 10 names (1 to 64, no spaces, control characters or `; : , \|`) | raid frames that glow for the line's raider |
| `countdown` | whole number 0 to 10 | 0 = no countdown |
| `itemId` | 1 to 9999999 | the item it is about |
| `showSpellId` | 1 to 9999999, cooldowns only | that spell's icon and name instead |
| `spellId` | 1 to 9999999, on a note | its icon |

A cooldown about an item has both `itemId` and `spellId`, the item's use spell:
the lanes, coverage, recharge marks and the Dashboard check all read
`spellId`. It shows `showSpellId`, else `itemId`, else `spellId`.

Ids are a letter and lower-case letters or digits: `r...` rows, `c...`
cooldowns, `n...` notes (`newId` makes them). Texts hold no control
characters. The server checks every field and refuses anything that is not
part of a plan; the app shows its message as it is.

## Who may change what

- Officers (`planEditAll`) change anything.
- Everyone else with `planEditOwn` changes cooldowns on their own rows only:
  a row is theirs when its name and realm match one of their linked
  characters. Moving a cooldown to someone else's row, or taking one from
  them, is refused.
- Rows, notes, boss abilities (`abilities`) and the timeline pull are officers only. A cooldown's `timer` and `countdown` follow the cooldown's rule.
- Viewing needs `planView`.
- Only officers can start a plan: a raider's batch on a plan that has no edits yet is refused, even one that changes nothing.
- A plan for a week more than 4 weeks after the current one is refused for everyone (past weeks stay editable).
- Cooldowns must point at a row that exists. The timeline `t` and `pt` stay
  between 0 and 1800, also after an increment.
- A plan holds at most 40 rows, 600 cooldowns, 200 notes and 200 boss abilities.

## Things to know

- A batch of ops is all or nothing. At most 200 ops per request: `splitOps`
  cuts longer lists.
- The server does not cascade. Removing a raider means deleting their
  cooldowns and then the row, in one go (`removeRow`, cooldowns first).
  Cooldowns left behind (a row removed by someone else meanwhile) are ignored
  when reading, and only officers can delete them.
- Changing a field of a raider, cooldown or note that is not on the plan is
  refused ("That cooldown isn't on this plan"); removing something that is
  already gone is not an error.

## Bosses and roster

Two routes (`plan-info.mjs`, `planView`) tell the planner what the guild has
pulled, for people who may see plans but not the Dashboard:

- `GET /api/guild/:guild/plans/bosses` answers `{ bosses: [{ encounterId,
  encounterName, difficultyId, pulls, kills, lastPullAt, hasTimeline }] }`:
  every boss and difficulty with pulls (resets, pulls under 10 s, left out;
  imported pulls never count; flex Mythic counts as Mythic), newest
  `lastPullAt` (ms) first. `hasTimeline` is true when a kill has its full log,
  or a boss timeline saved from it (kept after the log is cleaned up).
  The answer also has `planLook: true`: this server takes the look fields. The
  app offers them only then, since an older server refuses the whole batch.
- `GET /api/guild/:guild/plans/roster?encounterId=&difficultyId=` answers
  `{ players: [{ name, realm, class, specId, pulls, lastSeenAt, member }] }`:
  the raiders in that boss and difficulty's newest 10 pulls that have a report
  (at most 40 people, newest seen first). `name` is the short name from the
  report, `specId` the newest known spec (0 if none), `class` a class token
  from it ('' without one; the table is copied from `src/main/constants.ts`
  and a test keeps them equal), `pulls` how many of those pulls they were in.
  `realm` and `member` (`{ discordId, userName }`) come from the guild
  members' linked characters when exactly one character has that name
  (ignoring case); with none or several they are `''` and `null`. A bad or
  missing id is 400 "Pick a boss and difficulty".

## The Dashboard

The Dashboard's Cooldown plan check reads that week's plan automatically
instead of the boss's pasted note when the plan has cooldowns on active
raiders, and checks again 30 seconds after the plan changes. See
`docs/PullDesk.md` ("Where the plan check gets its assignments").
