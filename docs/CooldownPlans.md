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
          (the boss cast it covers: spellId and which cast)
notes:    free notes on the timeline: t, text, optional ph/pt
```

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
- Rows, notes and the timeline pull are officers only.
- Viewing needs `planView`.
- Only officers can start a plan: a raider's batch on a plan that has no edits yet is refused, even one that changes nothing.
- A plan for a week more than 4 weeks after the current one is refused for everyone (past weeks stay editable).
- Cooldowns must point at a row that exists. The timeline `t` and `pt` stay
  between 0 and 1800, also after an increment.
- A plan holds at most 40 rows, 600 cooldowns and 200 notes.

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
