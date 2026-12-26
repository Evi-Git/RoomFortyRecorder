import fs from 'fs';
import path from 'path';
import { parseSavedVariables } from '../../main/addon/luaFormat';
import {
  bucketsToUpload,
  extractPersonal,
  mergeFiles,
  mergeNewest,
  normalizeBuckets,
} from '../../main/addon/personalSync';

const dir = path.resolve(__dirname, '../../../tools/addon');
const json = JSON.parse(
  fs.readFileSync(path.join(dir, 'personal-contract.json'), 'utf8'),
);
const svDb = parseSavedVariables(
  fs.readFileSync(path.join(dir, 'personal-contract.sv.lua'), 'utf8'),
  'RoomFortyDB',
);

describe('personalSync', () => {
  const sv = extractPersonal(svDb);
  const wire = normalizeBuckets(json.buckets);

  test('SavedVariables and server JSON normalize equal for shared keys', () => {
    expect(sv.owner).toBe(json.owner);
    expect(sv.buckets['3009-16']).toEqual(wire['3009-16']);
    expect(sv.buckets['3010-15']).toEqual(wire['3010-15']);
    // A line with every field the addon's timeline editor saves.
    expect(sv.buckets['3011-16']).toEqual(wire['3011-16']);
  });

  test('no sound ("") and no glow are read from SavedVariables as written', () => {
    expect(sv.buckets['3011-16'].overrides['cd:cquiet0']).toEqual({
      soundName: '',
      glowOff: true,
    });
  });

  test('tombstone bucket is kept with empty overrides and custom', () => {
    expect(sv.buckets['3010-15']).toEqual({
      rev: 1766260000003,
      overrides: {},
      custom: [],
    });
  });

  test('legacy bucket without rev counts as max(op.at) * 1000, or 1 with no ops', () => {
    expect(sv.buckets['0-16'].rev).toBe(1766200000000);
    expect(
      normalizeBuckets({ '5-15': { overrides: [], custom: [] } })['5-15'].rev,
    ).toBe(1);
  });

  test('a fractional rev is floored like PlanMerge.lua and the server', () => {
    const b = normalizeBuckets({
      '5-15': { rev: 1766260000003.7, overrides: {}, custom: [] },
    });
    expect(b['5-15'].rev).toBe(1766260000003);
  });

  test('drops keys that are not <enc>-<diff> and tolerates odd table shapes', () => {
    const out = normalizeBuckets({
      nope: { rev: 5 },
      '1-2': { rev: 5, overrides: [], custom: { 2: { at: 2 }, 1: { at: 1 } } },
      '3-4': 'junk',
    });
    expect(Object.keys(out)).toEqual(['1-2']);
    expect(out['1-2'].overrides).toEqual({});
    expect(out['1-2'].custom).toEqual([{ at: 1 }, { at: 2 }]);
    expect(normalizeBuckets(null)).toEqual({});
  });

  test('mergeNewest: higher rev wins, ties keep the first', () => {
    const a = { '1-1': { rev: 5, overrides: { a: 1 }, custom: [] } };
    const b = {
      '1-1': { rev: 5, overrides: { b: 1 }, custom: [] },
      '2-2': { rev: 1, overrides: {}, custom: [] },
    };
    const m = mergeNewest(a, b);
    expect(m['1-1'].overrides).toEqual({ a: 1 });
    expect(m['2-2']).toBeDefined();
    const c = { '1-1': { rev: 6, overrides: { c: 1 }, custom: [] } };
    expect(mergeNewest(a, c)['1-1'].overrides).toEqual({ c: 1 });
  });

  test('bucketsToUpload picks only newer or missing buckets', () => {
    const server = {
      '3009-16': wire['3009-16'],
      '3010-15': { ...wire['3010-15'], rev: wire['3010-15'].rev + 1 },
      '3011-16': wire['3011-16'],
    };
    expect(Object.keys(bucketsToUpload(sv.buckets, server))).toEqual(['0-16']);
    expect(Object.keys(bucketsToUpload(sv.buckets, {})).sort()).toEqual([
      '0-16',
      '3009-16',
      '3010-15',
      '3011-16',
    ]);
  });

  test('mergeFiles skips other-owner files and keeps unstamped ones', () => {
    const other = {
      personalRemindersOwner: 'aaaaaaaaaaaa',
      personalReminders: { '9-9': { rev: 9, overrides: {}, custom: [] } },
    };
    const unstamped = {
      personalReminders: { '8-8': { rev: 8, overrides: {}, custom: [] } },
    };
    const merged = mergeFiles([svDb, other, unstamped, null], json.owner);
    expect(Object.keys(merged).sort()).toEqual([
      '0-16',
      '3009-16',
      '3010-15',
      '3011-16',
      '8-8',
    ]);
  });
});
