# Guild aura sounds and pictures

A sound for one exact spell on one unit, a picture for a debuff, or both, set by
officers for the whole guild. The server stores the rules
(`guild-cloud-server/aura-rules.mjs`) and puts them into each raider's addon bundle
([AddonSync.md](AddonSync.md)). Valid and invalid values are in
[`tools/addon/aura-rules-contract.json`](../tools/addon/aura-rules-contract.json).

## The document

A shared document of type `auras`, one per boss with all difficulties together:
id `always` or `<encounterId>`. Data:
`{ rules: { <ruleId>: Rule }, pictures?: { <ruleId>: Rule } }`, rule ids
`u` + 6 to 20 of `a-z0-9`, at most 60 rules in a document, both sections together.

**Two sections.** A rule with a sound is in `rules`, one with only a picture in
`pictures`. Toolkits up to 1.9.202 read only `rules` and their page can't draw a
rule without a sound; a server of that version leaves `pictures` alone and still
sends every sound. Taking a sound off or putting one on moves the rule in one batch
(`del` in one section, `set` in the other) and keeps its id.

**After a rollback to server 1.9.202** every sound still plays and the pictures wait in
the file for the next update. Two things to know there: a rule with a picture that is
deleted does not come back with Ctrl+Z, sound included (that server refuses it), and
`unit` can change under a picture. Should an id end up in both sections, the rule with
the sound wins, in the bundle and on the page.

| Field | Value |
| --- | --- |
| `spellId` | 1 to 9999999 |
| `name` | the debuff's name, for people; 1 to 80 characters |
| `on` | `gain`, `stack` or `fade` |
| `unit` | whose aura: `me`, `cotank`, `raid` or `boss` |
| `sound` | only in `rules`, required there: 1 to 100 characters, the same names as a plan line's `soundName`; not `None` (any case) |
| `show`, `look` | the picture and what it goes by, both or neither ([AddonSync.md](AddonSync.md#pictures)); required in `pictures` |
| `who` | optional, 1 to 10 of a plan note's groups (not `row:`); absent: everyone |
| `diffs` | optional, from 14, 15, 16, 17, each once; absent: all |
| `every` | optional, 0 to 5 seconds between two plays |
| `off` | optional; the rule is kept but not sent |

Text has no control characters.

- **Ops:** `set` / `del` a whole rule, `set` one field, `del` an optional field.
  No `inc`. One refused op refuses the whole batch.
- **A picture must fit** after each op: `look` is set before `show` and removed
  after it, and a `unit` the picture can't be on is refused. To change both, `del`
  the `show` first and set a new one last; without a sound `show` can't go, so `set`
  the whole rule. So an older Toolkit can't break or drop a picture by editing the
  rule's other fields. A `look` without `show` is allowed and not sent. Neither is a
  picture that doesn't fit, which only a rollback to an older server can leave behind;
  the rule stays editable and the page says nobody sees it.
- **Two officers on one rule.** The page sends single fields, so two people can change
  different ones, and Ctrl+Z only takes back one's own. Two changes write the whole
  rule: taking a sound off or putting one on, and, without a sound, going to or from
  "anyone in the raid". What someone else changed in that moment is lost, and Ctrl+Z
  puts the whole rule back, also when they deleted it since.
- **Who:** `planView` may open a document; every change needs `planEditAll`.

## List

`GET /api/guild/:guild/auras` (`planView`) →
`{ docs: [{ id, rules, pictures, updatedAt }], pictures: true }`: the documents that
exist, `always` first, with the number of rules in each section, `off` ones too. The
outer `pictures` says this server knows them: an older one leaves it out and refuses
them, so the page offers none.
A document that can't be read is `{ id, broken: true }`; until it is repaired or
restored it also fails every bundle. The server log names it.

## Bundle

`auraRules: { "<always|encounterId>": [ { id, spellId, name, on, unit, sound?, show?, look?, who?, diffs?, every? } ] }`,
both sections in one list sorted by id, `off` rules and empty documents left out, and
a rule that has neither a sound nor a picture that fits.
Addons up to 0.2.14 skip a rule without `sound`. Without `planView`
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
- **Picture** is an icon, bar, big text or ring on me or my co-tank, or a glow on
  raid frames for anyone in the raid. The boss can only have a sound. With a picture
  on, the sound can be taken off.
- **What a picture goes by.** It starts with the length our pulls saw, rounded up, if
  the debuff ended after the same time again and again. One that ends at different
  times may have no length of its own, and then never shows with a length set. "Boss
  debuffs only" is not ticked on top: a debuff from an add or the ground may not count
  as one, and would never show (the card says so while it is ticked). Without a steady
  length it is what a picture starts with. Only the rule's own difficulties count, and
  a debuff renewed while it was on never has a steady length: each one is shorter than
  what we saw.
- **Who else it shows for** (`plans/auras/mixUps.ts`): the page names the boss's
  other debuffs that fit too, for each of the rule's difficulties. One that ends after
  the same time again and again counts as that long, another as long as its longest. A
  debuff our pulls never saw end, or that was renewed for longer, is listed as "length
  not known". Our logs hold no dispel type and not which debuffs are the boss's own, so
  with one of those set the line says "may", and never "only this one". Debuffs that
  players put on aren't looked at: the addon leaves them out.
- At most 30 picture rules show on one boss, the ones for every boss included; the
  page says when there are more.
- The game takes 200 sounds in all. A rule with a sound takes one for each unit it watches
  (30 for anyone in the raid, 5 for the boss, else 1); the page warns when the
  guild's rules together need more.
- Pictures need an addon newer than 0.2.14; the page says so.
- Raiders need the Auras module in `/tk` on. Sounds don't know phases and are cut
  off after 5 seconds.
