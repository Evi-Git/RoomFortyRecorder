#!/usr/bin/env python3
"""catalog.tsv -> src/renderer/plans/spellsData.ts
Run from the repo root:  python3 -I tools/plan-spells/build.py
then:                     npx eslint --fix src/renderer/plans/spellsData.ts
catalog.tsv is the source of truth (edit it, not the .ts)."""
import csv, collections
CATS = ['healing', 'raidDr', 'external', 'personal', 'movement', 'utility']
CLASS_LABEL = {'DEATHKNIGHT': 'Death Knight', 'DEMONHUNTER': 'Demon Hunter'}
rows = []
for r in csv.reader((l for l in open('tools/plan-spells/catalog.tsv') if not l.startswith('#')), delimiter='\t'):
    r += [''] * (10 - len(r))
    rows.append(r)
rows.sort(key=lambda r: (r[0], CATS.index(r[4]), r[2]))
out = ["""// [RoomFortyRecorder] The planner's spell catalog (see spells.ts for the
// shape). Spell ids are the ones the combat log shows for the cast
// (SPELL_CAST_SUCCESS), so the Dashboard's plan check can match them.
// Order: by class, then category, then name; the editor lists them so.
//
// GENERATED from tools/plan-spells/catalog.tsv by tools/plan-spells/build.py
// (sources and how to refresh: tools/plan-spells/README.md). Edit the .tsv,
// not this file. `cd` is the cooldown raiders plan with (common talents
// applied; a comment above says when a talent changes it a lot).
import type { PlanSpell } from './spells';

export const PLAN_SPELLS: PlanSpell[] = ["""]
cur = None
for c, sid, name, specs, cat, cd, dur, ch, abbr, note in rows:
    if c != cur:
        out.append("  // ---- " + CLASS_LABEL.get(c, c.title()))
        cur = c
    sp = 'null' if specs == '*' else '[' + ', '.join(specs.split(',')) + ']'
    n = name.replace("'", "\\'")
    if note:
        out.append("  // " + name + ': ' + note)
    out.append("  { spellId: %s, name: '%s', class: '%s', specs: %s, category: '%s', cd: %s, duration: %s,%s abbr: '%s' }," % (
        sid, n, c, sp, cat, cd, dur, (' charges: %s,' % ch) if ch else '', abbr))
out.append('];\n')
open('src/renderer/plans/spellsData.ts', 'w').write('\n'.join(out))
print(len(rows), 'entries')
