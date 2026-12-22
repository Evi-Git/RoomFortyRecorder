#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Writes the addon's spell cooldown table from the
 * planner's catalog (`tools/plan-spells/catalog.tsv`), so `/rf timeline` marks
 * recharges by the same numbers as the Toolkit.
 *
 * Usage:
 *   node tools/addon/build-spell-cooldowns.mjs          # write the Lua file
 *   node tools/addon/build-spell-cooldowns.mjs --check  # exit 1 if it differs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATALOG = path.join(ROOT, 'tools', 'plan-spells', 'catalog.tsv');
const OUT = path.join(ROOT, 'assets', 'addon', 'RoomForty_Reminders', 'SpellCooldowns.lua');

const number = (raw, what, line) => {
  const n = Number(raw);
  if (raw === '' || !Number.isFinite(n) || n < 0) {
    throw new Error(`catalog.tsv line ${line}: bad ${what} "${raw}"`);
  }
  return n;
};

const spells = new Map();
fs.readFileSync(CATALOG, 'utf8')
  .split('\n')
  .forEach((raw, i) => {
    const row = raw.replace(/\r$/, '');
    if (row === '' || row.startsWith('#')) return;
    // class, id, name, specs, cat, cd, dur, charges, abbr, note
    const [, id, name, , , cd, dur, charges] = row.split('\t');
    const spellId = number(id, 'id', i + 1);
    if (spells.has(spellId)) {
      throw new Error(`catalog.tsv line ${i + 1}: spell ${spellId} is listed twice`);
    }
    spells.set(spellId, {
      name,
      cd: number(cd, 'cd', i + 1),
      dur: number(dur, 'dur', i + 1),
      charges: charges ? number(charges, 'charges', i + 1) : 1,
    });
  });

const rows = [...spells.entries()]
  .sort(([a], [b]) => a - b)
  .map(([spellId, s]) => {
    const charges = s.charges > 1 ? `, charges = ${s.charges}` : '';
    return `  [${spellId}] = { cd = ${s.cd}, dur = ${s.dur}${charges} }, -- ${s.name}`;
  });

const lua = `-- [RoomForty_Reminders] Cooldowns for the recharge tail and the "still recharging"
-- warning in \`/rf timeline\`.
--
-- GENERATED from tools/plan-spells/catalog.tsv by tools/addon/build-spell-cooldowns.mjs.
-- Edit the .tsv, not this file.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})

-- spellId -> seconds of cooldown and active time; \`charges\` only when more than one.
Reminders.SpellCooldowns = {
${rows.join('\n')}
}
`;

if (process.argv.includes('--check')) {
  const actual = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (actual !== lua) {
    console.error(
      'SpellCooldowns.lua is out of date. Run: node tools/addon/build-spell-cooldowns.mjs, then node tools/addon/build-manifest.mjs',
    );
    process.exit(1);
  }
  console.log(`SpellCooldowns.lua OK (${rows.length} spells)`);
} else {
  fs.writeFileSync(OUT, lua, 'utf8');
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${rows.length} spells)`);
}
