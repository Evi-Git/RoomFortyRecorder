/**
 * ConfigService wiring (audit M13): startup check, backup, checked writes.
 * electron and electron-store are faked; the store is a JSON file in a temp
 * folder, like electron-store's.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-config-'));
const file = path.join(dir, 'config-v3.json');
const ipcHandlers: Record<string, (...args: unknown[]) => void> = {};

jest.mock('electron', () => ({
  app: { getVersion: () => '1.9.171' },
  ipcMain: {
    on: (channel: string, handler: (...args: unknown[]) => void) => {
      ipcHandlers[channel] = handler;
    },
  },
}));

jest.mock('electron-store', () => {
  class FakeStore {
    path = file;

    get store(): Record<string, unknown> {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        return {};
      }
    }

    set store(value: Record<string, unknown>) {
      fs.writeFileSync(file, JSON.stringify(value));
    }

    get(key: string) {
      return this.store[key];
    }

    has(key: string) {
      return key in this.store;
    }

    set(key: string, value: unknown) {
      this.store = { ...this.store, [key]: value };
    }

    delete(key: string) {
      const next = { ...this.store };
      delete next[key];
      this.store = next;
    }

    onDidAnyChange() {
      return () => {};
    }
  }
  return { __esModule: true, default: FakeStore };
});

const load = () => {
  let service: typeof import('../../config/ConfigService').default;
  jest.isolateModules(() => {
    service = require('../../config/ConfigService').default;
  });
  // @ts-expect-error assigned in isolateModules
  return service.getInstance();
};

const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const backup = path.join(dir, 'config-v3.backup-1.9.171.json');

beforeEach(() => {
  fs.rmSync(file, { force: true });
  fs.rmSync(backup, { force: true });
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test('startup backs up the old file, then fixes it', () => {
  const original = { obsFPS: 120, monitorIndex: 0, startUp: 'yes', other: 1 };
  fs.writeFileSync(file, JSON.stringify(original));

  const cfg = load();

  expect(JSON.parse(fs.readFileSync(backup, 'utf8'))).toEqual(original);
  expect(read()).toEqual({
    obsFPS: 60,
    monitorIndex: 0,
    other: 1,
    configVersion: 1,
  });
  expect(cfg.get('obsFPS')).toBe(60);
  expect(cfg.get('startUp')).toBe(false);
});

test('an existing backup for this version is kept, not overwritten', () => {
  fs.writeFileSync(backup, '{"first":true}');
  fs.writeFileSync(file, JSON.stringify({ obsFPS: 120 }));

  load();

  expect(JSON.parse(fs.readFileSync(backup, 'utf8'))).toEqual({ first: true });
  expect(read().obsFPS).toBe(60);
});

test('a checked store is not rewritten or backed up again', () => {
  fs.writeFileSync(file, JSON.stringify({ obsFPS: 30, configVersion: 1 }));
  const before = fs.statSync(file).mtimeMs;

  load();

  expect(fs.existsSync(backup)).toBe(false);
  expect(fs.statSync(file).mtimeMs).toBe(before);
});

test('reads never return a broken value', () => {
  fs.writeFileSync(file, JSON.stringify({ configVersion: 99, obsFPS: 'x' }));

  const cfg = load();

  // Newer store: left untouched on disk, but reads are still safe.
  expect(read().obsFPS).toBe('x');
  expect(cfg.get('obsFPS')).toBe(60);
});

test('writes are checked: fixed when possible, refused otherwise', () => {
  const cfg = load();

  cfg.set('obsFPS', '30');
  expect(read().obsFPS).toBe(30);

  cfg.set('obsFPS', 'abc');
  expect(read().obsFPS).toBe(30);

  cfg.set('chatOverlayScale', 0.75);
  expect(read().chatOverlayScale).toBe(0.75);
});

test('the renderer cannot write configVersion or secrets, and sees stored values', () => {
  const cfg = load();
  const changes: unknown[][] = [];
  cfg.on('change', (...args: unknown[]) => changes.push(args));

  ipcHandlers.config({}, ['set', 'configVersion', 7]);
  ipcHandlers.config({}, ['set', 'cloudSessionToken', 'stolen']);
  ipcHandlers.config({}, ['set_values', { obsFPS: 999, startUp: 'nope' }]);

  expect(read().configVersion).toBe(1);
  expect(read().cloudSessionToken).toBeUndefined();
  expect(read().obsFPS).toBe(60);
  expect(read().startUp).toBeUndefined();
  expect(changes).toEqual([['obsFPS', 60]]);
});
