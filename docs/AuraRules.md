# Guild aura sounds

One sound for one exact spell on one unit, set by officers for the whole guild.
The server stores the rules (`guild-cloud-server/aura-rules.mjs`) and puts them
into each raider's addon bundle ([AddonSync.md](AddonSync.md)). Valid and invalid
values are in [`tools/addon/aura-rules-contract.json`](../tools/addon/aura-rules-contract.json).

## The document

A shared document of type `auras`, one per boss with all difficulties together:
id `always` or `<encounterId>`. Data: `{ rules: { <ruleId>: Rule } }`, rule ids
`u` + 6 to 20 of `a-z0-9`, at most 60 rules in a document.

| Field | Value |
| --- | --- |
| `spellId` | 1 to 9999999 |
| `name` | the debuff's name, for people; 1 to 80 characters |
| `on` | `gain`, `stack` or `fade` |
| `unit` | whose aura: `me`, `cotank`, `raid` or `boss` |
| `sound` | 1 to 100 characters, the same names as a plan line's `soundName`; not `None` (any case) |
| `who` | optional, 1 to 10 of a plan note's groups (not `row:`); absent: everyone |
| `diffs` | optional, from 14, 15, 16, 17, each once; absent: all |
| `every` | optional, 0 to 5 seconds between two plays |
| `off` | optional; the rule is kept but not sent |

Text has no control characters.

- **Ops:** `set` / `del` a whole rule, `set` one field, `del` an optional field.
  No `inc`. One refused op refuses the whole batch.
- **Who:** `planView` may open a document; every change needs `planEditAll`.

## List

`GET /api/guild/:guild/auras` (`planView`) → `{ docs: [{ id, rules, updatedAt }] }`:
the documents that exist, `always` first, `rules` counting the `off` ones too.
A document that can't be read is `{ id, broken: true }`; until it is repaired or
restored it also fails every bundle. The server log names it.

## Bundle

`auraRules: { "<always|encounterId>": [ { id, spellId, name, on, unit, sound, who?, diffs?, every? } ] }`,
rules sorted by id, `off` rules and empty documents left out. Without `planView`
it is `{}`. An older server sends no `auraRules`; read that as none. A document
that can't be read fails the bundle, so the Toolkit keeps its `Data.lua`.

A change to a document sends the `addonBundle` hint (`reason: "auras"`) to
everyone. Toolkits from before aura sounds don't read the reason and copy the
new key into `Data.lua` as it is.

## The page

Cooldown plans > **Aura sounds** (also in Ctrl+K). Everyone with `planView` can
read and play; `planEditAll` edits, live between officers, with Undo (Ctrl+Z).

- One list per boss, or **Every boss**.
- **Add** lists the debuffs our pulls saw on the boss, all difficulties merged
  (`GET plans/debuffs`, [PullDesk.md](PullDesk.md#boss-debuffs)). One click makes
  a rule: on me, when it lands, everyone, every difficulty, with the voice clip
  that says the debuff's name or else `Target -Toolkit`. Any spell can also be
  added by ID.
- **Play** works for sound pack sounds only.
- The game takes 200 sounds in all. A rule takes one for each unit it watches
  (30 for anyone in the raid, 5 for the boss, else 1); the page warns when the
  guild's rules together need more.
- Raiders need the Auras module in `/tk` on. Sounds don't know phases and are cut
  off after 5 seconds.
