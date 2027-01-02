import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import {
  escapeLuaString,
  extractLootAwards,
  extractUndoneAwardIds,
  formatDataLua,
  formatDataToc,
  parseSavedVariables,
  serializeLuaValue,
} from '../../main/addon/luaFormat';
import type { AddonBundle } from '../../main/addon/types';

describe('luaFormat serializer', () => {
  test('keeps loot.setup arrays in order: answers are the button order', () => {
    const lua = formatDataLua({
      schemaVersion: 1,
      bundleHash: 'h',
      generatedAt: 1,
      loot: {
        scope: 'self',
        setup: {
          v: 1,
          answers: [
            { id: 'zz-first' },
            { id: 'aa-second' },
            { id: 'mm-third' },
          ],
          council: ['zed-area52', 'amy-area52'],
        },
        chars: { habc1234: { name: 'Zed' } },
      },
    });
    const at = (text: string) => {
      expect(lua).toContain(text);
      return lua.indexOf(text);
    };
    expect(at('"zz-first"')).toBeLessThan(at('"aa-second"'));
    expect(at('"aa-second"')).toBeLessThan(at('"mm-third"'));
    expect(at('"zed-area52"')).toBeLessThan(at('"amy-area52"'));
  });

  test('escapes backslashes, quotes, newlines, tabs, and control chars safely', () => {
    expect(escapeLuaString('plain text')).toBe('"plain text"');
    expect(escapeLuaString('a\\b"c\nd\re\tf')).toBe('"a\\\\b\\"c\\nd\\re\\tf"');
    // Control char before a digit must be 3-digit zero-padded so Lua does not eat '5'.
    expect(escapeLuaString('\x005\x079')).toBe('"\\0005\\0079"');
  });

  test('serializes primitives, NaN/Infinity, arrays, and sorted object keys deterministically', () => {
    expect(serializeLuaValue(null)).toBe('nil');
    expect(serializeLuaValue(undefined)).toBe('nil');
    expect(serializeLuaValue(Number.NaN)).toBe('nil');
    expect(serializeLuaValue(Number.POSITIVE_INFINITY)).toBe('nil');
    expect(serializeLuaValue(-0)).toBe('0');
    expect(serializeLuaValue(true)).toBe('true');
    expect(serializeLuaValue(false)).toBe('false');
    expect(serializeLuaValue(42.5)).toBe('42.5');
    expect(serializeLuaValue([])).toBe('{}');
    expect(serializeLuaValue({})).toBe('{}');

    // Lua reserved keywords and keys with hyphens must be bracket-quoted,
    // while canonical integer keys emit numeric brackets `[12345]` (C5).
    const lua = serializeLuaValue({
      z: 1,
      end: 'keyword',
      'Kith-ix': true,
      a: [10, 'two'],
      skip: undefined,
      '0': 'zero',
      '249367': 'item',
      '007': 'leading-zero-string',
      '500000000000000001': 'snowflake-stays-string',
    });
    expect(lua).toBe(
      [
        '{',
        '  [0] = "zero",',
        '  ["007"] = "leading-zero-string",',
        '  [249367] = "item",',
        '  ["500000000000000001"] = "snowflake-stays-string",',
        '  ["Kith-ix"] = true,',
        '  a = {',
        '    10,',
        '    "two",',
        '  },',
        '  ["end"] = "keyword",',
        '  z = 1,',
        '}',
      ].join('\n'),
    );
  });

  test('formatDataLua splits sections into IIFE chunks and round-trips every section cleanly (C5, C9)', () => {
    const bundle: AddonBundle = {
      schemaVersion: 1,
      bundleHash: 'abc123def456',
      generatedAt: 1765670000000,
      guild: 'RoomForty',
      week: '2026-12-08',
      plans: [
        {
          planId: '3513-16-2026-12-08',
          encounterId: 3513,
          difficultyId: 16,
          planRev: 12,
          notes: [{ text: 'Stack "left"\\now', t: 30 }],
          abilities: { 444001: { kind: 'raid' } },
        },
      ],
      bossTimelines: {
        '3513-16': {
          encounterId: 3513,
          difficultyId: 16,
          pullId: 'p1',
          casts: [[10, 444001]],
        },
      },
      roster: {
        byCharacterKey: { 'aldra-zuljin': 'paldra01' },
      },
      loot: {
        scope: 'guild',
        items: { 900001: { name: 'Synthetic Idol', slot: 'TRINKET' } },
        chars: {
          haldra01: {
            name: 'Aldra',
            sims: { 257: { 'raid-myth': { st: { 900001: [1200, 1.5] } } } },
          },
        },
      },
    };

    const lua = formatDataLua(bundle);
    expect(lua).toContain('RoomForty_Data = {');
    expect(lua).toContain('RoomForty_Data.plans = {}');
    expect(lua).toContain('RoomForty_Data.plans[1] = (function()');
    expect(lua).toContain('RoomForty_Data.bossTimelines = {}');
    expect(lua).toContain(
      'RoomForty_Data.bossTimelines["3513-16"] = (function()',
    );
    expect(lua).toContain('RoomForty_Data.loot = (function()');
    expect(lua).toContain('RoomForty_Data.loot.chars.haldra01 = (function()');
    // Numeric IDs emit numeric Lua table keys `[900001]`, `[444001]`, `[257]`.
    expect(lua).toContain('[900001] = {');
    expect(lua).toContain('[444001] = {');
    expect(lua).toContain('[257] = {');

    // Parse each emitted IIFE chunk via parseSavedVariables to confirm valid Lua syntax and data.
    const iifeChunks = [
      ...lua.matchAll(/\(function\(\)\n {2}return ([\s\S]*?)\nend\)\(\)/g),
    ];
    expect(iifeChunks.length).toBeGreaterThanOrEqual(5);
    for (const m of iifeChunks) {
      const parsed = parseSavedVariables(`Chunk = { v = ${m[1]} }`, 'Chunk');
      expect(parsed).not.toBeNull();
      expect(parsed?.v).toBeDefined();
    }
  });

  test('formatDataLua keeps every Lua 5.1 function chunk far below the 262,143 constant limit on a full guild bundle (C9)', () => {
    const chars: Record<string, unknown> = {};
    for (let c = 0; c < 30; c += 1) {
      const sims: Record<string, unknown> = {};
      for (const specId of [66, 70]) {
        const diffMap: Record<string, unknown> = {};
        for (const content of ['raid-myth', 'raid-heroic']) {
          const targetMap: Record<string, unknown> = {};
          for (const targets of ['st', '2t', 'aoe']) {
            const items: Record<string, [number, number]> = {};
            for (let it = 0; it < 150; it += 1) {
              const base = c * 10000 + specId * 10 + it;
              items[String(900000 + it)] = [
                base + 0.123,
                Number(((it + 1) * 0.017).toFixed(3)),
              ];
            }
            targetMap[targets] = items;
          }
          diffMap[content] = targetMap;
        }
        sims[String(specId)] = diffMap;
      }
      chars[`hchar${String(c).padStart(2, '0')}`] = {
        name: `Raider${c}`,
        realm: 'Zuljin',
        sims,
      };
    }

    const casts = Array.from({ length: 2000 }, (_, i) => [
      Number((i * 0.37).toFixed(2)),
      440000 + (i % 25),
    ]);
    const bundle: AddonBundle = {
      schemaVersion: 1,
      bundleHash: 'big-guild-hash',
      generatedAt: 1765670000000,
      bossTimelines: {
        '3001-16': { pullId: 'p1', casts },
        '3002-16': { pullId: 'p2', casts },
      },
      loot: { scope: 'guild', items: {}, chars },
    };

    const lua = formatDataLua(bundle);
    const chunks = [
      ...lua.matchAll(/\(function\(\)\n([\s\S]*?)\nend\)\(\)/g),
    ].map((m) => m[1]);
    expect(chunks.length).toBe(33); // 2 boss timelines + 1 loot base + 30 chars

    // Count unique number and string literals inside each function prototype.
    const LUA51_MAX_CONSTANTS = 262_143;
    let maxConstants = 0;
    for (const body of chunks) {
      const literals = new Set<string>();
      for (const m of body.matchAll(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?/g)) {
        literals.add(m[0]);
      }
      if (literals.size > maxConstants) maxConstants = literals.size;
    }
    expect(maxConstants).toBeGreaterThan(100);
    expect(maxConstants).toBeLessThan(LUA51_MAX_CONSTANTS / 10);
  });

  test('formatDataToc names the same game versions as the addon by default', () => {
    const line = (toc: string) => /^## Interface: .*$/m.exec(toc)?.[0];
    const core = fs.readFileSync(
      path.join(__dirname, '../../../assets/addon/RoomForty/RoomForty.toc'),
      'utf8',
    );
    expect(line(formatDataToc())).toBe(line(core));
    expect(line(core)).toContain('120200');
  });

  test('formatDataToc strips newlines and emits a valid TOC', () => {
    const toc = formatDataToc('1.2.3\nEvil', '120107, 120105');
    expect(toc).toContain('## Interface: 120107, 120105');
    expect(toc).toContain('## Version: 1.2.3Evil');
    expect(toc).toContain('\nData.lua\n');
  });
});

describe('parseSavedVariables & extractLootAwards', () => {
  test('parses WoW SavedVariables with BOM, comments, long strings, escapes, dense arrays, and numeric responseId (C6)', () => {
    const raw = `\uFEFF-- WoW SavedVariables\nRoomFortyDB = {\n  --[[ block comment ]]\n  ["version"] = "1.0.0",\n  ["enabled"] = true,\n  ["offset"] = -12.5,\n  ["hex"] = 0x10,\n  ["note"] = [[line1\nline2]],\n  ["escaped"] = "a\\nb\\065c",\n  ["lootAwards"] = {\n    [1] = {\n      ["rfAwardId"] = "award-0001",\n      ["itemId"] = 249367,\n      ["itemName"] = "Chiming Void Curio",\n      ["ilvl"] = 341,\n      ["player"] = "Aldra-Zuljin",\n      ["response"] = "BiS",\n      ["responseId"] = "bis",\n      ["encounterId"] = 3513,\n      ["difficultyId"] = 16,\n      ["at"] = 1765670400,\n      ["bossName"] = "Synthetic Boss",\n      ["instance"] = "Synthetic Raid",\n      ["note"] = "4pc",\n    },\n    [2] = {\n      ["itemID"] = 249351,\n      ["winner"] = "Bram-Zuljin",\n      ["responseId"] = 1,\n      ["difficultyId"] = 99,\n      ["timestamp"] = 1765670500000,\n    },\n  },\n}\n`;

    const parsed = parseSavedVariables(raw, 'RoomFortyDB');
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('1.0.0');
    expect(parsed?.enabled).toBe(true);
    expect(parsed?.offset).toBe(-12.5);
    expect(parsed?.hex).toBe(16);
    expect(parsed?.note).toBe('line1\nline2');
    expect(parsed?.escaped).toBe('a\nbAc');

    const awards = extractLootAwards(parsed);
    expect(awards).toHaveLength(2);
    expect(awards[0]).toEqual({
      rfAwardId: 'award-0001',
      at: 1765670400000,
      player: 'Aldra-Zuljin',
      itemId: 249367,
      itemName: 'Chiming Void Curio',
      ilvl: 341,
      response: 'BiS',
      responseId: 'bis',
      encounterId: 3513,
      difficultyId: 16,
      bossName: 'Synthetic Boss',
      instance: 'Synthetic Raid',
      note: '4pc',
    });
    expect(awards[1]).toEqual({
      rfAwardId: '0_1765670500_249351_bram-zuljin',
      at: 1765670500000,
      player: 'Bram-Zuljin',
      itemId: 249351,
      response: 'Awarded',
      responseId: '1',
    });
  });

  test('extractLootAwards supports keyed maps, dedupes ids, enforces 8-61 char rfAwardId, and skips malformed entries', () => {
    const parsed = parseSavedVariables(
      `RoomFortyDB = {
        lootAwards = {
          ["award_key_1"] = { itemId = 1001, player = "Cora-Zuljin", response = "Upgrade", responseID = 0, at = 1765670400 },
          ["award_key_2"] = { rfAwardId = "award_key_1", itemId = 1001, player = "Cora-Zuljin", at = 1765670400 },
          ["bad1"] = { itemId = 0, player = "Cora-Zuljin", at = 1765670400 },
          ["bad2"] = { itemId = 1002, player = "", at = 1765670400 },
        }
      }`,
      'RoomFortyDB',
    );
    const awards = extractLootAwards(parsed);
    expect(awards).toHaveLength(1);
    expect(awards[0].rfAwardId).toBe('award_key_1');
    expect(awards[0].responseId).toBe('0');
  });

  test('reads a RoomForty_Loot award row and skips the tombstone of an undone one', () => {
    const awards = extractLootAwards(
      parseSavedVariables(
        `RoomFortyDB = {
          ["lootAwards"] = {
            ["rf-abc-1-1-x1"] = { ["rfAwardId"] = "rf-abc-1-1-x1", ["at"] = 1800000000, ["player"] = "Cora-Zuljin",
              ["winner"] = "cora-zuljin", ["sid"] = "abc", ["i"] = 1, ["k"] = 1, ["itemId"] = 1001,
              ["response"] = "Major Upgrade", ["responseId"] = "major-upgrade" },
            ["rf-abc-2-1-x2"] = { ["rfAwardId"] = "rf-abc-2-1-x2", ["undone"] = true, ["at"] = 1800000100 },
          },
        }`,
        'RoomFortyDB',
      ),
    );
    expect(awards).toEqual([
      {
        rfAwardId: 'rf-abc-1-1-x1',
        at: 1800000000000,
        player: 'Cora-Zuljin',
        itemId: 1001,
        response: 'Major Upgrade',
        responseId: 'major-upgrade',
      },
    ]);
  });

  test('undone entries are read apart from awards, with bad ids skipped', () => {
    const parsed = parseSavedVariables(
      `RoomFortyDB = {
        lootAwards = {
          ["award-kept-1"] = { rfAwardId = "award-kept-1", itemId = 1001, player = "Cora-Zuljin", at = 1765670400 },
          ["award-gone-1"] = { rfAwardId = "award-gone-1", undone = true, at = 1765670400 },
          ["award-gone-2"] = { undone = true, at = 1765670400 },
          ["award-gone-3"] = { undone = true, itemId = 1001, player = "Cora-Zuljin", at = 1765670400 },
          ["bad"] = { rfAwardId = "bad", undone = true, at = 1765670400 },
          ["award-kept-2"] = { rfAwardId = "award-kept-2", undone = false, at = 1765670400 },
        }
      }`,
      'RoomFortyDB',
    );
    expect(extractUndoneAwardIds(parsed).sort()).toEqual([
      'award-gone-1',
      'award-gone-2',
      'award-gone-3',
    ]);
    expect(extractLootAwards(parsed).map((a) => a.rfAwardId)).toEqual([
      'award-kept-1',
    ]);
    expect(extractUndoneAwardIds(null)).toEqual([]);
  });

  test('returns null on missing var, invalid syntax, or excessive nesting', () => {
    expect(
      parseSavedVariables('OtherDB = { a = 1 }', 'RoomFortyDB'),
    ).toBeNull();
    expect(
      parseSavedVariables('RoomFortyDB = { broken', 'RoomFortyDB'),
    ).toBeNull();
    const deep = `${'RoomFortyDB = '}${'{'.repeat(30)}${'}'.repeat(30)}`;
    expect(parseSavedVariables(deep, 'RoomFortyDB')).toBeNull();
  });
});

describe('formatDataLua personal section', () => {
  const contract = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../../../tools/addon/personal-contract.json'),
      'utf8',
    ),
  );
  const bundle: AddonBundle = {
    schemaVersion: 1,
    bundleHash: 'abc',
    generatedAt: 1,
    personal: contract,
  };

  test('emits one line per bucket with sorted keys and empty tables as {}', () => {
    const lua = formatDataLua(bundle);
    const lines = lua.split('\n');
    const idx = lines
      .map((l, i) =>
        l.startsWith('RoomForty_Data.personal.buckets[') ? i : -1,
      )
      .filter((i) => i >= 0);
    expect(idx).toHaveLength(3);
    expect(lines[idx[0]]).toContain('["3009-16"] = (function()');
    expect(lua).toContain('RoomForty_Data.personal = (function()');
    expect(lua).toContain('buckets = {}');
    expect(lua).toMatch(
      /\["3010-15"\] = \(function\(\)\n {2}return \{\n {4}custom = \{\},\n {4}overrides = \{\},/,
    );
  });

  const lua51 = spawnSync('lua5.1', ['-v']);
  (lua51.error ? test.skip : test)('output executes under lua5.1', () => {
    const file = path.join(
      require('os').tmpdir(),
      `rf-personal-${process.pid}.lua`,
    );
    fs.writeFileSync(
      file,
      `${formatDataLua(bundle)}\nassert(RoomForty_Data.personal.owner == "f00dfacecafe")\nassert(RoomForty_Data.personal.buckets["3009-16"].overrides["cd:c7k2m9"].offset == -2)\nassert(next(RoomForty_Data.personal.buckets["3010-15"].custom) == nil)\n` +
        `local e = RoomForty_Data.personal.buckets["3011-16"].custom[1]\n` +
        `assert(e.spellId == 6262 and e.duration == 8 and e.displayType == "circle" and e.tag == "65")\n` +
        `assert(e.colors[1] == 0.973 and e.colors[4] == 1 and e.glowUnits[2] == "Bob-Area52")\n` +
        `assert(e.ttsDisabled == true and e.ttsText == "Use your stone" and e.ttsTimer == 1.5)\n` +
        `assert(e.soundName == "Raid Warning" and e.countdown == 3 and e.prePull == false)\n` +
        `local q = RoomForty_Data.personal.buckets["3011-16"].overrides["cd:cquiet0"]\n` +
        `assert(q.soundName == "" and q.glowOff == true)\n`,
    );
    const r = spawnSync('lua5.1', [file]);
    fs.rmSync(file, { force: true });
    expect(r.stderr.toString()).toBe('');
    expect(r.status).toBe(0);
  });
});

describe('formatDataLua aura sounds', () => {
  const { sample, pictures } = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../../../tools/addon/aura-rules-contract.json'),
      'utf8',
    ),
  );
  const bundle: AddonBundle = {
    schemaVersion: 1,
    bundleHash: 'abc',
    generatedAt: 1,
    auraRules: sample.auraRules,
  };

  test('writes one chunk per list, encounter ids as number keys', () => {
    const lua = formatDataLua(bundle);
    expect(lua).toContain('RoomForty_Data.auraRules = {}\n');
    expect(lua).toContain('RoomForty_Data.auraRules[3009] = (function()');
    expect(lua).toContain('RoomForty_Data.auraRules.always = (function()');
  });

  const lua51 = spawnSync('lua5.1', ['-v']);
  (lua51.error ? test.skip : test)('output executes under lua5.1', () => {
    const file = path.join(
      require('os').tmpdir(),
      `rf-auras-${process.pid}.lua`,
    );
    fs.writeFileSync(
      file,
      `${formatDataLua(bundle)}\n` +
        `local r = RoomForty_Data.auraRules[3009][1]\n` +
        `assert(r.id == "uaaa000001" and r.spellId == 900101 and r.on == "stack")\n` +
        `assert(r.who[1] == "tank" and r.diffs[2] == 16 and r.every == 2)\n` +
        `assert(RoomForty_Data.auraRules.always[1].sound == "Clear")\n`,
    );
    const r = spawnSync('lua5.1', [file]);
    fs.rmSync(file, { force: true });
    expect(r.stderr.toString()).toBe('');
    expect(r.status).toBe(0);
  });

  (lua51.error ? test.skip : test)('pictures arrive whole in lua5.1', () => {
    const file = path.join(
      require('os').tmpdir(),
      `rf-pictures-${process.pid}.lua`,
    );
    const auraRules = pictures.sample.auraRules;
    fs.writeFileSync(
      file,
      `${formatDataLua({ ...bundle, auraRules })}\n` +
        `local rules = RoomForty_Data.auraRules[3009]\n` +
        `local bar, glow, word = rules[1], rules[2], rules[5]\n` +
        `assert(bar.show.as == "bar" and bar.look.maxDur == 8 and bar.look.boss == true)\n` +
        `assert(glow.sound == nil and glow.show.as == "glow" and glow.look.dispel == "Poison")\n` +
        `assert(word.show.text == "Spread" and word.look.maxDur == 6.5)\n` +
        `assert(RoomForty_Data.auraRules[3010][1].show.as == "ring")\n`,
    );
    const r = spawnSync('lua5.1', [file]);
    fs.rmSync(file, { force: true });
    expect(r.stderr.toString()).toBe('');
    expect(r.status).toBe(0);
  });
});
