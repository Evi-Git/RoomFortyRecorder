# plan-spells: how the planner's spell catalog was built

`src/renderer/plans/spellsData.ts` is generated from `catalog.tsv` (the source of truth). Edit the .tsv and rebuild:

```
python3 -I tools/plan-spells/build.py
npx eslint --fix src/renderer/plans/spellsData.ts
npx jest src/__tests__/renderer/PlansSpells
```

Columns: class token, spell id (the SPELL_CAST_SUCCESS id), name, specs (comma list of spec ids, `*` = every spec of the class), category, cd (s), duration (s), charges (only when more than one), abbr (1-3 letters, unique per class, case-insensitively), note (becomes a comment).

## Sources
- WoWAnalyzer (github.com/WoWAnalyzer/WoWAnalyzer), commit `19e94d2d9cc265035fb7b33bcb7fdd4a52e5aa3a` (2026-11-16): `src/common/TALENTS/*.ts`, `src/common/SPELLS/*.ts` (ids, names) and `src/analysis/retail/*/*/modules/**/Abilities.ts*` (cooldowns, charges). Clone: `git clone --depth 1 --filter=blob:none --sparse https://github.com/WoWAnalyzer/WoWAnalyzer.git`, then `git sparse-checkout set src/common src/analysis/retail`.
- Real combat logs: `scan-casts.py` lists every player SPELL_CAST_SUCCESS (id, name, casting specs) in the given logs (`tests/logs/retail/*.txt`, or the gz copies). The Midnight-client logs are beloren_boss_hp, coiled_altar_boss_hp, kithix_calibration.
- `src/renderer/logs/specPresets.ts` and `defensives.ts` as cross-checks (disagreements are listed in check.md).

## Refreshing
1. Pull WoWAnalyzer, note the commit here and in check.md.
2. `python3 -I scan-casts.py /tmp/casts-mid.json <Midnight logs>` and the same for older logs into `/tmp/casts-old.json`.
3. `python3 -I tools/plan-spells/check.py <WoWAnalyzer>/src /tmp/casts-mid.json /tmp/casts-old.json > /tmp/table.md`, replace the table in check.md. Look for "not found by id" and for ids that vanished from the talent data (removed spells).
4. Edit catalog.tsv, rebuild.
`candidates.tsv` is the longer first-pass list (id and name only) the entries were picked from.
