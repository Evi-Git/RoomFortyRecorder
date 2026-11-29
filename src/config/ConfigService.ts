import ElectronStore from 'electron-store';
import { app, ipcMain } from 'electron';
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'stream';
import { configSchema, ConfigurationSchema } from './configSchema';
import _ from 'lodash';
import {
  isSecretKey,
  redactForLog,
  rendererMayWrite,
  valueForRenderer,
} from './secretKeys';
import {
  backupFileName,
  describeChanges,
  planStartup,
  planWrites,
  readValue,
  sanitizeValue,
  Schema,
} from './configLogic';

const STORE_NAME = 'config-v3';
const schema = configSchema as Schema;

/**
 * Interface for the ConfigService class.
 */
export interface IConfigService extends EventEmitter {
  /**
   * Check if a specific configuration key exists.
   * @param key - The configuration key to check.
   */
  has(key: keyof ConfigurationSchema): boolean;

  /**
   * Get the value of a specific configuration key.
   * @param key - The configuration key to retrieve.
   */
  get<T>(key: keyof ConfigurationSchema): T;

  /**
   * Set the value of a specific configuration key.
   * @param key - The configuration key to set.
   * @param value - The value to set for the key.
   */
  set(key: keyof ConfigurationSchema, value: unknown): void;

  /**
   * Get the value of a configuration key as a number.
   * @param key - The configuration key to retrieve.
   */
  getNumber(key: keyof ConfigurationSchema): number;

  /**
   * Get the value of a configuration key as a string.
   * @param key - The configuration key to retrieve.
   */
  getString(key: keyof ConfigurationSchema): string;

  /**
   * Get the value of a configuration key formatted as a file path.
   * @param key - The configuration key to retrieve.
   */
  getPath(key: keyof ConfigurationSchema): string;
}

export default class ConfigService
  extends EventEmitter
  implements IConfigService
{
  /**
   * Singleton instance of class.
   */
  private static instance: ConfigService;

  // No `schema` option on purpose: electron-store throws on any saved value
  // that breaks a rule, which would stop the app from starting. configLogic
  // checks values instead (at start, on every read and on every write).
  private _store = new ElectronStore<ConfigurationSchema>({
    name: STORE_NAME,
  });

  /**
   * Get the instance of the class as a singleton.
   * There should only ever be one instance created and this method facilitates that.
   */
  static getInstance(): ConfigService {
    if (!this.instance) this.instance = new this();
    return this.instance;
  }

  private constructor() {
    super();

    this.checkStore();

    const loggable = redactForLog({ ...this._store.store });

    console.info('[Config Service] Using configuration', loggable);

    this._store.onDidAnyChange((newValue: unknown, oldValue: unknown) => {
      this.emit('configChanged', oldValue, newValue);
    });

    /**
     * Getter and setter config listeners.
     */
    ipcMain.on('config', (event, args) => {
      switch (args[0]) {
        case 'get': {
          // Secrets never go to the renderer.
          const value = valueForRenderer(args[1], this.get(args[1]));
          event.returnValue = value;
          return;
        }

        case 'set': {
          const [key, value] = [args[1], args[2]];

          if (!rendererMayWrite(key)) {
            console.warn(
              '[ConfigService] Ignored renderer write to a main-only key',
            );
            return;
          }

          if (!this.configValueChanged(key, value)) {
            return;
          }

          if (!this.trySet(key, value)) return;
          const stored = this.get(key);
          this.emit('change', key, stored);
          ConfigService.logConfigChanged({ [key]: stored });
          return;
        }

        case 'set_values': {
          const configObject = args[1];
          const configKeys = Object.keys(configObject);
          const newConfigValues: { [key: string]: unknown } = {};

          configKeys.forEach((key: string) => {
            if (!rendererMayWrite(key)) {
              console.warn(
                '[ConfigService] Ignored renderer write to a main-only key',
              );
              return;
            }

            if (!this.configValueChanged(key, configObject[key])) {
              return;
            }

            newConfigValues[key] = configObject[key];
          });

          const applied: { [key: string]: unknown } = {};

          Object.keys(newConfigValues).forEach((key) => {
            const configKey = key as keyof ConfigurationSchema;
            if (!this.trySet(configKey, newConfigValues[key])) return;
            applied[key] = this.get(configKey);
            this.emit('change', key, applied[key]);
          });

          if (Object.keys(applied).length) {
            ConfigService.logConfigChanged(applied);
          }

          return;
        }

        default: {
          console.error(
            '[ConfigService] Unrecognised config call, should be one of get, set or set_values',
          );
        }
      }
    });
  }

  has(key: keyof ConfigurationSchema): boolean {
    return this._store.has(key);
  }

  get<T>(key: keyof ConfigurationSchema): T {
    if (!configSchema[key]) {
      throw Error(
        `[Config Service] Attempted to get invalid configuration key '${key}'`,
      );
    }

    // The saved value if usable, else the default (configLogic.readValue).
    return readValue(schema[key], this._store.get(key)) as T;
  }

  set(key: keyof ConfigurationSchema, value: unknown): void {
    this.trySet(key, value);
  }

  /**
   * Write one value after checking it. A value that can be fixed (a number
   * sent as text, out of range) is stored fixed; one that can't is refused
   * and the old value kept. Returns whether anything was written.
   */
  private trySet(key: keyof ConfigurationSchema, value: unknown): boolean {
    if (!configSchema[key]) {
      throw Error(
        `[Config Service] Attempted to set invalid configuration key '${key}'`,
      );
    }

    if (value === null || value === undefined) {
      this._store.delete(key);
      return true;
    }

    const result = sanitizeValue(schema[key], value);
    const shown = isSecretKey(key) ? '**********' : JSON.stringify(value);

    if (!result.ok) {
      console.warn(
        `[Config Service] Refused ${key} = ${shown} (${result.reason}); kept the old value`,
      );
      return false;
    }

    if (result.fixed) {
      console.warn(
        `[Config Service] Stored ${key} = ${JSON.stringify(isSecretKey(key) ? '**********' : result.value)} instead of ${shown} (${result.fixed})`,
      );
    }

    this._store.set(key, result.value);
    return true;
  }

  getPath(key: keyof ConfigurationSchema): string {
    const value = this.getString(key);

    if (!value) {
      return '';
    }

    return path.join(value, path.sep);
  }

  getNumber(key: keyof ConfigurationSchema): number {
    return this.has(key) ? parseInt(this.get(key), 10) : NaN;
  }

  getString(key: keyof ConfigurationSchema): string {
    return this.has(key) ? (this.get(key) as string) : '';
  }

  /**
   * Startup check (audit M13): run pending migrations, fix or drop bad
   * values and retired keys. The file is copied to
   * `config-v3.backup-<app version>.json` before anything is written; if
   * that copy fails, nothing is written (reads still use safe values).
   */
  private checkStore(): void {
    let plan;
    try {
      plan = planStartup({ ...this._store.store }, schema);
    } catch (error) {
      console.error('[Config Service] Startup check failed', error);
      return;
    }

    if (plan.newerStore) {
      console.warn(
        `[Config Service] Settings were saved by a newer version (config version ${plan.fromVersion}); left as they are`,
      );
    }

    if (plan.migrationError) {
      const e = plan.migrationError;
      console.error(
        `[Config Service] Migration ${e.version} (${e.name}) failed: ${e.message}. Later migrations wait for the next start.`,
      );
    }

    if (!planWrites(plan)) return;

    if (!this.backupStore()) {
      console.warn(
        '[Config Service] Could not back up the settings file; left it unchanged',
      );
      return;
    }

    this._store.store = plan.next as ConfigurationSchema;

    if (plan.toVersion !== plan.fromVersion) {
      console.info(
        `[Config Service] Config version ${plan.fromVersion} -> ${plan.toVersion}`,
      );
    }

    describeChanges(plan.changes, isSecretKey).forEach((line) =>
      console.warn(`[Config Service] Changed ${line}`),
    );
  }

  /**
   * Copy the settings file beside itself, once per app version. True when a
   * backup exists afterwards (or there is no file yet to back up).
   */
  private backupStore(): boolean {
    const source = this._store.path;
    const target = path.join(
      path.dirname(source),
      backupFileName(STORE_NAME, app.getVersion()),
    );

    try {
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      console.info('[Config Service] Backed up settings to', target);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST' || code === 'ENOENT') return true;
      console.error('[Config Service] Settings backup failed', error);
      return false;
    }
  }

  /**
   * Determine whether a configuration value has changed.
   */
  private configValueChanged(key: string, value: unknown): boolean {
    // We're checking for null here because we don't allow storing
    // null values and as such if we get one, it's because it's empty/shouldn't
    // be saved.
    if (value === null) return false;

    // Lodash handles deep array equality checks here, which is nice for more
    // complex config (i.e. audio sources).
    return !_.isEqual(this._store.get(key), value);
  }

  private static logConfigChanged(newConfig: { [key: string]: unknown }): void {
    console.info(
      '[Config Service] Configuration changed:',
      redactForLog(newConfig),
    );
  }
}
