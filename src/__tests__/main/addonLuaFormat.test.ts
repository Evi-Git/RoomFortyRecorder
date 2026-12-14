import {
  escapeLuaString,
  extractLootAwards,
  formatDataLua,
  formatDataToc,
  parseSavedVariables,
  serializeLuaValue,
} from '../../main/addon/luaFormat';
import type { AddonBundle } from '../../main/addon/types';

describe('luaFormat serializer', () => {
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

    // Lua reserved keywords and keys with hyphens must be bracket-quoted.
    const lua = serializeLuaValue({
      z: 1,
      end: 'keyword',
      'Kith-ix': true,
      a: [10, 'two'],
      skip: undefined,
    });
    expect(lua).toBe(
      [
        '{',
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

  test('formatDataLua round-trips cleanly through parseSavedVariables', () => {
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
        },
      ],
      roster: {
        'Aldra-Zuljin': { role: 'healer', class: 'PRIEST' },
      },
    };

    const lua = formatDataLua(bundle);
    expect(lua).toContain('RoomForty_Data = {');
    const parsed = parseSavedVariables(lua, 'RoomForty_Data');
    expect(parsed).toEqual(bundle);
  });

  test('formatDataToc strips newlines and emits a valid TOC', () => {
    const toc = formatDataToc('1.2.3\nEvil', '120107, 120105');
    expect(toc).toContain('## Interface: 120107, 120105');
    expect(toc).toContain('## Version: 1.2.3Evil');
    expect(toc).toContain('\nData.lua\n');
  });
});

describe('parseSavedVariables & extractLootAwards', () => {
  test('parses WoW SavedVariables with BOM, comments, long strings, escapes, and dense arrays', () => {
    const raw = `\uFEFF-- WoW SavedVariables\nRoomFortyDB = {\n  --[[ block comment ]]\n  ["version"] = "1.0.0",\n  ["enabled"] = true,\n  ["offset"] = -12.5,\n  ["hex"] = 0x10,\n  ["note"] = [[line1\nline2]],\n  ["escaped"] = "a\\nb\\065c",\n  ["lootAwards"] = {\n    [1] = {\n      ["rfAwardId"] = "award-0001",\n      ["itemId"] = 249367,\n      ["itemName"] = "Chiming Void Curio",\n      ["ilvl"] = 341,\n      ["player"] = "Aldra-Zuljin",\n      ["response"] = "BiS",\n      ["responseId"] = "bis",\n      ["encounterId"] = 3513,\n      ["difficultyId"] = 16,\n      ["at"] = 1765670400,\n      ["bossName"] = "Synthetic Boss",\n      ["instance"] = "Synthetic Raid",\n      ["note"] = "4pc",\n    },\n    [2] = {\n      ["itemID"] = 249351,\n      ["winner"] = "Bram-Zuljin",\n      ["difficultyId"] = 99,\n      ["timestamp"] = 1765670500000,\n    },\n  },\n}\n`;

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
    });
  });

  test('extractLootAwards supports keyed maps, dedupes ids, enforces 8-61 char rfAwardId, and skips malformed entries', () => {
    const parsed = parseSavedVariables(
      `RoomFortyDB = {
        lootAwards = {
          ["award_key_1"] = { itemId = 1001, player = "Cora-Zuljin", response = "Upgrade", at = 1765670400 },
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
