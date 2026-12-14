import fs from 'fs';
import path from 'path';
import {
  backupContent,
  backupFileName,
  applyCorrection,
  backupsToPrune,
  CONFIG_VERSION,
  correctionAfterWrite,
  correctionNote,
  isBackupName,
  parseCorrection,
  describeChanges,
  Migration,
  MIGRATIONS,
  planStartup,
  planWrites,
  readValue,
  renameKey,
  RETIRED_KEYS,
  sanitizeValue,
  Schema,
} from '../../config/configLogic';
import { configSchema } from '../../config/configSchema';
import { isSecretKey, rendererMayWrite } from '../../config/secretKeys';

const schema = configSchema as Schema;

/**
 * Every key that has shipped. Append new keys; never remove one. A key that
 * leaves the schema must go in RETIRED_KEYS (after a migration moved its
 * value, if it was renamed), so no setting is dropped by accident.
 */
const SHIPPED_KEYS = [
  'storagePath',
  'separateBufferPath',
  'bufferStoragePath',
  'retailLogPath',
  'retailPtrLogPath',
  'maxStorage',
  'monitorIndex',
  'selectedCategory',
  'audioSources',
  'minEncounterDuration',
  'startUp',
  'startMinimized',
  'obsOutputResolution',
  'obsFPS',
  'obsForceMono',
  'obsQuality',
  'obsCaptureMode',
  'obsRecEncoder',
  'recordRetail',
  'recordRetailPtr',
  'recordRaids',
  'recordDungeons',
  'captureCursor',
  'minKeystoneLevel',
  'minRaidDifficulty',
  'minimizeOnQuit',
  'minimizeToTray',
  'chatOverlayEnabled',
  'chatOverlayOwnImage',
  'chatOverlayOwnImagePath',
  'chatOverlayScale',
  'chatOverlayXPosition',
  'chatOverlayYPosition',
  'chatOverlayCropX',
  'chatOverlayCropY',
  'deathMarkers',
  'encounterMarkers',
  'pushToTalk',
  'pushToTalkKey',
  'pushToTalkMouseButton',
  'pushToTalkModifiers',
  'pushToTalkReleaseDelay',
  'obsAudioSuppression',
  'raidOverrun',
  'dungeonOverrun',
  'cloudStorage',
  'cloudUpload',
  'cloudUploadRetail',
  'cloudUploadRateLimit',
  'cloudUploadRateLimitMbps',
  'cloudSessionToken',
  'cloudSessionTokenEnc',
  'liveResolution',
  'liveFps',
  'liveBitrate',
  'pullDeskUpload',
  'cloudDiscordName',
  'cloudUploadDungeons',
  'cloudUploadRaids',
  'cloudUploadRaidMinDifficulty',
  'cloudUploadDungeonMinLevel',
  'cloudUploadClips',
  'language',
  'hideEmptyCategories',
  'hardwareAcceleration',
  'recordCurrentRaidEncountersOnly',
  'uploadCurrentRaidEncountersOnly',
  'forceSdr',
  'videoSourceScale',
  'videoSourceXPosition',
  'videoSourceYPosition',
  'manualRecord',
  'manualRecordHotKey',
  'manualRecordHotKeyModifiers',
  'manualRecordSoundAlert',
  'manualRecordUpload',
  'firstTimeSetup',
  'chatUserNameAgreed',
  'validateLogPaths',
  'validateNtfs',
  'characterUploadFilters',
  'addonAutoSync',
  'wowRetailPath',
  'configVersion',
];

describe('config schema rules', () => {
  test('every default passes its own rules unchanged', () => {
    Object.entries(schema).forEach(([key, entry]) => {
      const result = sanitizeValue(entry, entry.default);
      expect({ key, result }).toEqual({
        key,
        result: { ok: true, value: entry.default },
      });
    });
  });

  test('every type is one the checker knows', () => {
    Object.entries(schema).forEach(([key, entry]) => {
      expect({ key, type: entry.type }).toEqual({
        key,
        type: expect.stringMatching(/^(string|boolean|integer|number|array)$/),
      });
    });
  });

  test('a shipped key is in the schema or retired', () => {
    SHIPPED_KEYS.forEach((key) => {
      expect({
        key,
        known: key in schema || RETIRED_KEYS.includes(key),
      }).toEqual({ key, known: true });
    });
    Object.keys(schema).forEach((key) => {
      expect({ key, listed: SHIPPED_KEYS.includes(key) }).toEqual({
        key,
        listed: true,
      });
    });
  });

  test('retired keys are not in the schema', () => {
    RETIRED_KEYS.forEach((key) => expect(key in schema).toBe(false));
  });

  test('migrations are ordered and CONFIG_VERSION matches the last one', () => {
    const versions = MIGRATIONS.map((m) => m.version);
    expect([...versions].sort((a, b) => a - b)).toEqual(versions);
    expect(new Set(versions).size).toBe(versions.length);
    versions.forEach((v) => expect(v).toBeGreaterThan(1));
    expect(CONFIG_VERSION).toBe(Math.max(1, ...versions));
  });

  test('monitorIndex counts from 0', () => {
    expect(sanitizeValue(schema.monitorIndex, 0)).toEqual({
      ok: true,
      value: 0,
    });
    expect(sanitizeValue(schema.monitorIndex, 5)).toEqual({
      ok: true,
      value: 5,
    });
  });

  test('every choice the settings pages offer fits the rules unchanged', () => {
    const src = (file: string) =>
      fs.readFileSync(path.join(__dirname, '../../renderer', file), 'utf8');
    const list = (text: string, name: string) => {
      const m = text.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
      if (!m) throw new Error(`${name} not found`);
      return m[1].split(',').map((v) => Number(v.trim()));
    };
    const fps = list(src('VideoBaseControls.tsx'), 'fpsOptions');
    const bitrates = list(src('LiveSettingsDialog.tsx'), 'BITRATES');
    expect(fps.length).toBeGreaterThan(0);
    expect(bitrates.length).toBeGreaterThan(0);
    fps.forEach((v) =>
      expect(sanitizeValue(schema.obsFPS, v)).toEqual({ ok: true, value: v }),
    );
    bitrates.forEach((v) =>
      expect(sanitizeValue(schema.liveBitrate, v)).toEqual({
        ok: true,
        value: v,
      }),
    );
  });

  test('the renderer may not write configVersion', () => {
    expect(rendererMayWrite('configVersion')).toBe(false);
    expect(rendererMayWrite('obsFPS')).toBe(true);
  });
});

describe('sanitizeValue', () => {
  const int = { type: 'integer', default: 5, minimum: 0, maximum: 60 };

  test('numbers: text converted, out of range clamped, never rounded', () => {
    expect(sanitizeValue(int, 30)).toEqual({ ok: true, value: 30 });
    expect(sanitizeValue(int, ' 30 ')).toEqual({
      ok: true,
      value: 30,
      fixed: 'was text',
    });
    expect(sanitizeValue(int, 120)).toEqual({
      ok: true,
      value: 60,
      fixed: 'above the maximum 60',
    });
    expect(sanitizeValue(int, -1)).toEqual({
      ok: true,
      value: 0,
      fixed: 'below the minimum 0',
    });
    expect(sanitizeValue(int, 1.5)).toEqual({ ok: true, value: 1.5 });
    expect(sanitizeValue(schema.chatOverlayScale, 0.75)).toEqual({
      ok: true,
      value: 0.75,
    });
  });

  test('numbers: unusable values are refused', () => {
    [NaN, Infinity, '', 'abc', '0x1F', '1e3', true, [], {}, null].forEach((v) =>
      expect(sanitizeValue(int, v).ok).toBe(false),
    );
  });

  test('booleans, strings and lists', () => {
    const bool = { type: 'boolean', default: false };
    expect(sanitizeValue(bool, true)).toEqual({ ok: true, value: true });
    expect(sanitizeValue(bool, 'false')).toEqual({
      ok: true,
      value: false,
      fixed: 'was text',
    });
    expect(sanitizeValue(bool, 1).ok).toBe(false);

    const str = { type: 'string', default: '' };
    expect(sanitizeValue(str, 'x')).toEqual({ ok: true, value: 'x' });
    expect(sanitizeValue(str, 7)).toEqual({
      ok: true,
      value: '7',
      fixed: 'was a number',
    });
    expect(sanitizeValue(str, {}).ok).toBe(false);

    const list = { type: 'array', default: [] };
    expect(sanitizeValue(list, [1])).toEqual({ ok: true, value: [1] });
    expect(sanitizeValue(list, 'a').ok).toBe(false);
  });

  test('an unknown schema type leaves the value alone', () => {
    expect(sanitizeValue({ type: 'object', default: {} }, 3)).toEqual({
      ok: true,
      value: 3,
    });
  });
});

describe('readValue', () => {
  test('missing or unusable reads the default; out of range reads clamped', () => {
    expect(readValue(schema.obsFPS, undefined)).toBe(60);
    expect(readValue(schema.obsFPS, null)).toBe(60);
    expect(readValue(schema.obsFPS, 'abc')).toBe(60);
    expect(readValue(schema.obsFPS, 120)).toBe(60);
    expect(readValue(schema.obsFPS, '30')).toBe(30);
    expect(readValue(schema.encounterMarkers, false)).toBe(false);
  });
});

describe('planStartup', () => {
  test('a fresh store only gets the config version', () => {
    const plan = planStartup({}, schema);
    expect(plan.next).toEqual({ configVersion: CONFIG_VERSION });
    expect(plan.changes).toEqual([]);
    expect(plan.fromVersion).toBe(0);
    expect(plan.toVersion).toBe(CONFIG_VERSION);
    expect(planWrites(plan)).toBe(true);
  });

  test('a good store is left alone apart from the version', () => {
    const stored = {
      obsFPS: 30,
      monitorIndex: 0,
      encounterMarkers: true,
      chatOverlayScale: 0.5,
      audioSources: [],
      configVersion: CONFIG_VERSION,
    };
    const plan = planStartup(stored, schema);
    expect(plan.next).toEqual(stored);
    expect(planWrites(plan)).toBe(false);
  });

  test('fixes what it can, drops what it cannot, keeps unknown keys', () => {
    const stored = {
      obsFPS: 120,
      maxStorage: '50',
      startUp: 'yes',
      storagePath: null,
      someOldUpstreamKey: 'x',
    };
    const plan = planStartup(stored, schema, { retiredKeys: [] });
    expect(plan.next).toEqual({
      obsFPS: 60,
      maxStorage: 50,
      someOldUpstreamKey: 'x',
      configVersion: CONFIG_VERSION,
    });
    expect(plan.changes).toEqual([
      { key: 'obsFPS', from: 120, to: 60, reason: 'above the maximum 60' },
      { key: 'maxStorage', from: '50', to: 50, reason: 'was text' },
      {
        key: 'startUp',
        from: 'yes',
        to: undefined,
        reason: 'expected on/off, got a string; using the default',
      },
      { key: 'storagePath', from: null, to: undefined, reason: 'empty value' },
    ]);
  });

  test('drops retired keys', () => {
    const plan = planStartup({ oldKey: 1, obsFPS: 30 }, schema, {
      retiredKeys: ['oldKey'],
    });
    expect(plan.next).toEqual({ obsFPS: 30, configVersion: CONFIG_VERSION });
    expect(plan.changes).toEqual([
      { key: 'oldKey', from: 1, to: undefined, reason: 'retired setting' },
    ]);
  });

  test('a store from a newer app is not touched', () => {
    const stored = { configVersion: 99, obsFPS: 'weird', oldKey: 1 };
    const plan = planStartup(stored, schema, { retiredKeys: ['oldKey'] });
    expect(plan.newerStore).toBe(true);
    expect(plan.next).toEqual(stored);
    expect(planWrites(plan)).toBe(false);
  });

  test('an unreadable config version counts as 0', () => {
    expect(planStartup({ configVersion: 'abc' }, schema).fromVersion).toBe(0);
    expect(planStartup({ configVersion: -3 }, schema).fromVersion).toBe(0);
  });

  describe('migrations', () => {
    const rename: Migration = {
      version: 2,
      name: 'rename oldFps',
      run: (cfg) => renameKey(cfg, 'oldFps', 'obsFPS'),
    };
    const broken: Migration = {
      version: 3,
      name: 'broken',
      run: (cfg) => {
        cfg.obsFPS = 1;
        throw new Error('boom');
      },
    };

    test('a rename moves the value once and the old key can retire', () => {
      const plan = planStartup({ oldFps: 30, configVersion: 1 }, schema, {
        currentVersion: 2,
        migrations: [rename],
        retiredKeys: ['oldFps'],
      });
      expect(plan.next).toEqual({ obsFPS: 30, configVersion: 2 });
      expect(plan.changes).toEqual([
        {
          key: 'oldFps',
          from: 30,
          to: undefined,
          reason: 'migration 2 (rename oldFps)',
        },
        {
          key: 'obsFPS',
          from: undefined,
          to: 30,
          reason: 'migration 2 (rename oldFps)',
        },
      ]);

      const again = planStartup(plan.next, schema, {
        currentVersion: 2,
        migrations: [
          {
            ...rename,
            run: () => {
              throw new Error('ran twice');
            },
          },
        ],
      });
      expect(again.migrationError).toBeUndefined();
      expect(planWrites(again)).toBe(false);
    });

    test('renameKey keeps a value already under the new name', () => {
      const cfg = { oldFps: 30, obsFPS: 45 };
      renameKey(cfg, 'oldFps', 'obsFPS');
      expect(cfg).toEqual({ obsFPS: 45 });
    });

    test('a failing migration keeps earlier steps and stops there', () => {
      const plan = planStartup({ oldFps: 30, configVersion: 1 }, schema, {
        currentVersion: 3,
        migrations: [broken, rename],
        retiredKeys: ['oldFps'],
      });
      expect(plan.migrationError).toEqual({
        version: 3,
        name: 'broken',
        message: 'boom',
      });
      expect(plan.toVersion).toBe(2);
      expect(plan.next).toEqual({ obsFPS: 30, configVersion: 2 });
    });

    test('a failure in the first step keeps the old key for next time', () => {
      const plan = planStartup({ oldFps: 30, configVersion: 1 }, schema, {
        currentVersion: 2,
        migrations: [
          {
            ...rename,
            run: () => {
              throw new Error('no');
            },
          },
        ],
        retiredKeys: ['oldFps'],
      });
      expect(plan.toVersion).toBe(1);
      expect(plan.next).toEqual({ oldFps: 30, configVersion: 1 });
      expect(planWrites(plan)).toBe(false);
    });
  });
});

describe('helpers', () => {
  test('describeChanges masks secrets and shortens long values', () => {
    const lines = describeChanges(
      [
        { key: 'cloudSessionToken', from: 'abc', to: undefined, reason: 'r' },
        { key: 'storagePath', from: 'x'.repeat(200), to: 'y', reason: 'r' },
      ],
      isSecretKey,
    );
    expect(lines[0]).toBe('cloudSessionToken: ********** -> (unset) (r)');
    expect(lines[1]).toMatch(/^storagePath: "x+\.\.\. -> "y" \(r\)$/);
    expect(lines[1].length).toBeLessThan(150);
  });

  test('backupContent leaves secrets out', () => {
    expect(
      backupContent(
        { obsFPS: 30, cloudSessionToken: 't', cloudSessionTokenEnc: 'e' },
        isSecretKey,
      ),
    ).toEqual({ obsFPS: 30 });
  });

  test('backupsToPrune keeps the newest three of this store only', () => {
    const files = [
      { name: 'config-v3.json', mtimeMs: 9 },
      { name: 'config-v3.backup-1.9.171.json', mtimeMs: 5 },
      { name: 'config-v3.backup-1.9.172.json', mtimeMs: 6 },
      { name: 'config-v3.backup-1.9.173.json', mtimeMs: 7 },
      { name: 'config-v3.backup-1.9.174.json', mtimeMs: 8 },
      { name: 'config-v3.backup-1.9.170.json', mtimeMs: 1 },
      { name: 'other.backup-1.json', mtimeMs: 0 },
    ];
    expect(backupsToPrune('config-v3', files)).toEqual([
      'config-v3.backup-1.9.171.json',
      'config-v3.backup-1.9.170.json',
    ]);
  });

  test('backupFileName', () => {
    expect(backupFileName('config-v3', '1.9.171')).toBe(
      'config-v3.backup-1.9.171.json',
    );
    expect(backupFileName('config-v3', '1.9/../x')).toBe(
      'config-v3.backup-1.9_.._x.json',
    );
  });

  test('isBackupName matches this store only', () => {
    expect(isBackupName('config-v3', 'config-v3.backup-1.9.171.json')).toBe(
      true,
    );
    expect(isBackupName('config-v3', 'config-v3.json')).toBe(false);
    expect(isBackupName('config-v3', 'config-v3.backup-1.9.171.txt')).toBe(
      false,
    );
    expect(isBackupName('config-v3', 'other.backup-1.json')).toBe(false);
    expect(isBackupName('config-v3', 'WoWCombatLog-1.txt')).toBe(false);
  });

  describe('corrections sent to the settings page', () => {
    test('nothing to say when the stored value is what was asked for', () => {
      expect(correctionAfterWrite('obsFPS', 30, 30, false)).toBeNull();
      expect(
        correctionAfterWrite('x', [{ a: 1 }], [{ a: 1 }], false),
      ).toBeNull();
    });

    test('clamped, converted and refused writes send the stored value', () => {
      expect(
        correctionAfterWrite('minEncounterDuration', 20000, 10000, false),
      ).toEqual({
        key: 'minEncounterDuration',
        value: 10000,
        requested: 20000,
        refused: false,
      });
      expect(correctionAfterWrite('obsFPS', '30', 30, false)).toEqual({
        key: 'obsFPS',
        value: 30,
        requested: '30',
        refused: false,
      });
      expect(correctionAfterWrite('obsFPS', 'abc', 60, true)).toEqual({
        key: 'obsFPS',
        value: 60,
        requested: 'abc',
        refused: true,
      });
    });

    test('a refused write always counts, even if the values look alike', () => {
      expect(
        correctionAfterWrite('startUp', false, false, true),
      ).not.toBeNull();
    });

    test('the real minEncounterDuration rule produces a correction', () => {
      const entry = schema.minEncounterDuration;
      const result = sanitizeValue(entry, 20000);
      expect(result.ok && result.value).toBe(10000);
      const correction = correctionAfterWrite(
        'minEncounterDuration',
        20000,
        result.ok ? result.value : undefined,
        false,
      );
      expect(correctionNote(entry, correction!)).toBe(
        'Set to 10000, the most allowed',
      );
    });

    test('notes: limits and refusals get a sentence, quiet fixes do not', () => {
      const entry = { type: 'integer', default: 5, minimum: 1, maximum: 9 };
      const c = (value: unknown, refused = false, requested?: unknown) => ({
        key: 'k',
        value,
        requested,
        refused,
      });
      expect(correctionNote(entry, c(9, false, 20))).toBe(
        'Set to 9, the most allowed',
      );
      // Text converted to a number that happens to be the limit: quiet.
      expect(correctionNote(entry, c(9, false, '9'))).toBeNull();
      expect(correctionNote(entry, c(1, false, '1'))).toBeNull();
      expect(correctionNote(entry, c(1, false, -4))).toBe(
        'Set to 1, the least allowed',
      );
      expect(correctionNote(entry, c(4, false, '4'))).toBeNull();
      expect(correctionNote(undefined, c(9, false, 20))).toBeNull();
      expect(correctionNote(entry, c(5, true))).toBe(
        "That value can't be used; kept 5",
      );
      expect(correctionNote(entry, c('x'.repeat(50), true))).toBe(
        "That value can't be used; the old one is kept",
      );
      expect(correctionNote(entry, c([1], true))).toBe(
        "That value can't be used; the old one is kept",
      );
    });

    test('parseCorrection rejects malformed messages', () => {
      expect(parseCorrection(null)).toBeNull();
      expect(parseCorrection('x')).toBeNull();
      expect(parseCorrection({ value: 1 })).toBeNull();
      expect(parseCorrection({ key: '', value: 1 })).toBeNull();
      expect(parseCorrection({ key: 'a', value: 1 })).toEqual({
        key: 'a',
        value: 1,
        refused: false,
      });
      expect(
        parseCorrection({ key: 'a', value: 1, refused: true })?.refused,
      ).toBe(true);
    });

    test('applyCorrection changes one key and keeps the object if unchanged', () => {
      const config = { a: 1, b: 'x' };
      const next = applyCorrection(config, {
        key: 'a',
        value: 2,
        refused: false,
      });
      expect(next).toEqual({ a: 2, b: 'x' });
      expect(next).not.toBe(config);
      expect(config.a).toBe(1);
      expect(
        applyCorrection(config, { key: 'a', value: 1, refused: false }),
      ).toBe(config);
      expect(
        applyCorrection(config, { key: 'zzz', value: 1, refused: false }),
      ).toBe(config);
    });
  });
});
