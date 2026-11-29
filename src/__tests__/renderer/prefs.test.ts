/** @jest-environment jsdom */

import fs from 'fs';
import path from 'path';
import {
  createPrefStore,
  isString,
  isStringArray,
  local,
  newestEntries,
  PREF,
  PREF_REGISTRY,
  session,
} from '../../renderer/prefs';

const RENDERER = path.join(__dirname, '../../renderer');

const K = PREF.logsMode;
const J = PREF.logsQueries;
const M = PREF.pulldeskNightLeftOut;

/** A storage whose every call throws (disabled, or the quota is full). */
const throwing = (): Storage => {
  const boom = () => {
    throw new Error('SecurityError / QuotaExceededError');
  };
  return {
    getItem: boom,
    setItem: boom,
    removeItem: boom,
    clear: boom,
    key: boom,
    length: 0,
  } as unknown as Storage;
};

const memory = (): Storage => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  } as unknown as Storage;
};

describe('a storage that throws', () => {
  const stores = [
    ['every call throws', createPrefStore(throwing)],
    [
      'storage itself throws on access',
      createPrefStore(() => {
        throw new Error('blocked');
      }),
    ],
    ['no storage', createPrefStore(() => undefined)],
  ] as const;

  test.each(stores)(
    '%s: reads give the fallback, writes return false',
    (_n, s) => {
      expect(s.getString(K, 'x')).toBe('x');
      expect(s.getFlag(K, true)).toBe(true);
      expect(s.getJson(J, [1], Array.isArray)).toEqual([1]);
      expect(s.getBoundedMap(M, isStringArray, 5)).toEqual({});
      expect(s.setString(K, 'a')).toBe(false);
      expect(s.setFlag(K, true)).toBe(false);
      expect(s.setJson(J, { a: 1 })).toBe(false);
      expect(s.setBoundedMap(M, { a: ['b'] }, 5)).toBe(false);
      expect(s.remove(K)).toBe(false);
    },
  );

  test('a value JSON cannot save (circular) returns false', () => {
    const s = createPrefStore(memory);
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(s.setJson(J, loop)).toBe(false);
    expect(s.setBoundedMap(M, loop, 5)).toBe(false);
  });

  test('the real local and session stores work in jsdom', () => {
    expect(local.setString(K, 'trends')).toBe(true);
    expect(local.getString(K, '')).toBe('trends');
    expect(session.getString(K, 'none')).toBe('none');
    local.remove(K);
    expect(local.getString(K, 'd')).toBe('d');
  });
});

describe('formats on disk', () => {
  test('flags are "1" / "0"; a missing key gives the fallback', () => {
    const storage = memory();
    const s = createPrefStore(() => storage);
    expect(s.getFlag(K, true)).toBe(true);
    s.setFlag(K, true);
    expect(storage.getItem(K)).toBe('1');
    s.setFlag(K, false);
    expect(storage.getItem(K)).toBe('0');
    expect(s.getFlag(K, true)).toBe(false);
  });

  test('JSON stays JSON', () => {
    const storage = memory();
    const s = createPrefStore(() => storage);
    s.setJson(J, [{ name: 'a', expr: 'b' }]);
    expect(storage.getItem(J)).toBe('[{"name":"a","expr":"b"}]');
  });
});

describe('JSON shape check', () => {
  const storage = memory();
  const s = createPrefStore(() => storage);

  test('corrupt text, a wrong shape or null fall back', () => {
    storage.setItem(J, '{not json');
    expect(s.getJson(J, ['d'], isStringArray)).toEqual(['d']);
    storage.setItem(J, '{"a":1}');
    expect(s.getJson(J, ['d'], isStringArray)).toEqual(['d']);
    storage.setItem(J, '[1,2]');
    expect(s.getJson(J, ['d'], isStringArray)).toEqual(['d']);
    storage.setItem(J, 'null');
    expect(s.getJson(J, ['d'], isStringArray)).toEqual(['d']);
  });

  test('a valid value is returned', () => {
    storage.setItem(J, '["a","b"]');
    expect(s.getJson(J, [], isStringArray)).toEqual(['a', 'b']);
  });
});

describe('bounded map', () => {
  test('newestEntries keeps the last N in order', () => {
    expect(newestEntries({ a: 1, b: 2, c: 3 }, 2)).toEqual({ b: 2, c: 3 });
    expect(Object.keys(newestEntries({ a: 1, b: 2, c: 3 }, 2))).toEqual([
      'b',
      'c',
    ]);
    expect(newestEntries({ a: 1 }, 5)).toEqual({ a: 1 });
    expect(newestEntries({ a: 1 }, 0)).toEqual({});
  });

  test('setBoundedMap saves only the newest N', () => {
    const storage = memory();
    const s = createPrefStore(() => storage);
    const map: Record<string, string[]> = {};
    for (let i = 0; i < 80; i += 1) map[`2026-01-${i}x`] = ['r'];
    expect(s.setBoundedMap(M, map, 60)).toBe(true);
    const saved = s.getBoundedMap(M, isStringArray, 60);
    const keys = Object.keys(saved);
    expect(keys).toHaveLength(60);
    expect(keys[0]).toBe('2026-01-20x');
    expect(keys[59]).toBe('2026-01-79x');
  });

  test('reading also trims, and drops entries of the wrong shape', () => {
    const storage = memory();
    const s = createPrefStore(() => storage);
    storage.setItem(
      M,
      JSON.stringify({ a: ['x'], b: 'bad', c: ['y'], d: ['z'] }),
    );
    expect(s.getBoundedMap(M, isStringArray, 2)).toEqual({
      c: ['y'],
      d: ['z'],
    });
    storage.setItem(M, '[1,2]');
    expect(s.getBoundedMap(M, isStringArray, 2)).toEqual({});
    storage.setItem(M, '"text"');
    expect(s.getBoundedMap(M, isString, 2)).toEqual({});
  });

  test('a __proto__ key is ignored', () => {
    const storage = memory();
    const s = createPrefStore(() => storage);
    storage.setItem(M, '{"__proto__":["x"],"a":["y"]}');
    const got = s.getBoundedMap(M, isStringArray, 5);
    expect(Object.keys(got)).toEqual(['a']);
  });
});

describe('registry', () => {
  test('no duplicate keys or prefixes, and every note is filled in', () => {
    const keys = PREF_REGISTRY.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    PREF_REGISTRY.forEach((e) => {
      expect(e.key).toMatch(/^rf-[a-z0-9-]+$/);
      expect(e.note.trim().length).toBeGreaterThan(5);
    });
  });

  test('no exact key sits under a family prefix', () => {
    const families = PREF_REGISTRY.filter((e) => e.family).map((e) => e.key);
    PREF_REGISTRY.filter((e) => !e.family).forEach((e) => {
      families.forEach((f) => expect(e.key.startsWith(f)).toBe(false));
    });
  });

  test('keys people already have on disk keep their names', () => {
    // Renaming one resets everyone's preference: add to this list, never edit.
    const existing = [
      'rf-analyze-raider',
      'rf-analyze-layout-',
      'rf-coach-last-channel',
      'rf-dashboard-seen',
      'rf-live-lipsync',
      'rf-live-muted',
      'rf-live-volume',
      'rf-logs-mode',
      'rf-logs-night-difficulty',
      'rf-logs-night-view',
      'rf-logs-night-zoom',
      'rf-logs-queries',
      'rf-logs-split',
      'rf-logs-tab',
      'rf-logs-view',
      'rf-logs-zoom',
      'rf-menu-fold-',
      'rf-page',
      'rf-pulldesk-difficulty',
      'rf-pulldesk-journal-boss',
      'rf-pulldesk-night-leftout',
      'rf-pulldesk-progression-boss',
      'rf-pulldesk-progression-filters',
      'rf-pulldesk-section',
      'rf-pulldesk-view',
      'rf-pulls-folded',
      'rf-pulls-folded-b',
      'rf-server-notice-dismissed',
      'rf-show-resets',
      'rf-sidebar-rail',
      'rf-sidebar-rail-narrow',
      'rf-timeline-height',
      'rf-timeline-hidden',
      'rf-timeline-hidden-spells',
      'rf-timeline-open',
      'rf-toplogs',
      'rf-trial-character',
      'rf-trial-line-up',
      'rf-wcl-report',
      'rf-logs-night',
      'rf-logs-night-b',
      'rf-logs-boss',
      'rf-logs-boss-b',
      'rf-logs-pull',
      'rf-logs-pull-b',
      'rf-logs-picked',
      'rf-logs-picked-b',
    ];
    const keys = PREF_REGISTRY.map((e) => e.key);
    existing.forEach((k) => expect(keys).toContain(k));
  });

  test('family keys are the prefix plus the rest', () => {
    expect(String(PREF.menuFold('nav'))).toBe('rf-menu-fold-nav');
    expect(String(PREF.analyzeLayout(262))).toBe('rf-analyze-layout-262');
  });
});

describe('static guard: storage only through prefs.ts', () => {
  // Until the PullDeskPage split lands; then migrate.
  const ALLOWED = (rel: string) =>
    rel === 'PullDeskPage.tsx' || rel.startsWith('pulldesk/');

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return walk(full);
      return /\.(ts|tsx)$/.test(e.name) ? [full] : [];
    });

  // Comments may mention storage; code may not.
  const code = (text: string) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

  const files = walk(RENDERER)
    .map((full) => ({
      rel: path.relative(RENDERER, full).split(path.sep).join('/'),
      text: code(fs.readFileSync(full, 'utf8')),
    }))
    .filter((f) => f.rel !== 'prefs.ts' && !f.rel.includes('__tests__'));

  test('it scans the renderer', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  test('no direct localStorage / sessionStorage use', () => {
    const bad = files
      .filter((f) => !ALLOWED(f.rel))
      .filter((f) => /\b(localStorage|sessionStorage)\b/.test(f.text))
      .map((f) => f.rel);
    expect(bad).toEqual([]);
  });

  test('no "rf-" key written as a string outside the registry', () => {
    const bad = files
      .filter((f) => !ALLOWED(f.rel))
      .filter((f) => /['"`]rf-[a-z0-9-]+(['"`]|\$\{)/.test(f.text))
      .map((f) => f.rel);
    expect(bad).toEqual([]);
  });

  test('helpers are never called with a string literal key', () => {
    const bad = files
      .filter((f) => /\b(local|session)\.\w+\(\s*['"`]/.test(f.text))
      .map((f) => f.rel);
    expect(bad).toEqual([]);
  });

  test('the allow-listed Pull Desk keys are still in the registry', () => {
    const keys = PREF_REGISTRY.map((e) => e.key);
    const page = fs.readFileSync(
      path.join(RENDERER, 'PullDeskPage.tsx'),
      'utf8',
    );
    const used = [...page.matchAll(/['"`](rf-[a-z0-9-]+)['"`]/g)].map(
      (m) => m[1],
    );
    expect(used.length).toBeGreaterThan(0);
    used.forEach((k) => expect(keys).toContain(k));
    expect(keys).toContain('rf-pulldesk-section');
    expect(keys).toContain('rf-pulldesk-view');
    expect(keys).toContain('rf-pulldesk-difficulty');
  });
});
