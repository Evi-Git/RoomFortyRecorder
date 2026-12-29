/**
 * [RoomFortyRecorder] Boss timer lengths the addon saved in
 * `RoomFortyDB.timerLog`, sent to `POST /api/guild/:guild/timers/lengths`
 * (shapes: tools/addon/timer-lengths.contract.json, docs/AddonSync.md).
 */
import axios from 'axios';
import fs from 'fs';
import { parseSavedVariables } from './luaFormat';

export const PULLS_PER_POST = 20;
const MAX_TIMERS = 300;
const MAX_SENT_IDS = 5_000;
const PULL_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type TimerPull = {
  id: string;
  encounterId: number;
  difficultyId: number;
  startedAt: number;
  seconds: number;
  kill: boolean;
  build: string;
  bossMod: boolean;
  /** `[at, duration, ended, how]`: how 1 = cast, 2 = canceled, 3 = running. */
  timers: number[][];
};

/** A Lua list, which may parse as an array or as an object keyed 1..n. */
const listOf = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value)
    .filter(([key]) => /^\d+$/.test(key))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, item]) => item);
};

const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

const timerOf = (value: unknown): number[] | null => {
  const [at, duration, ended, how] = listOf(value);
  return within(at, -5, 3700) &&
    within(duration, 0, 900) &&
    duration > 0 &&
    within(ended, -5, 3700) &&
    (how === 1 || how === 2 || how === 3)
    ? [at, duration, ended, how]
    : null;
};

const pullOf = (value: unknown): TimerPull | null => {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const { encounterId, difficultyId, startedAt, seconds } = row;
  if (
    !within(encounterId, 1, 9_999_999) ||
    !Number.isInteger(encounterId) ||
    !within(difficultyId, 14, 17) ||
    !Number.isInteger(difficultyId) ||
    !within(startedAt, 1.6e9, 1e10) ||
    !within(seconds, 20, 3600)
  ) {
    return null;
  }
  const raw = listOf(row.timers);
  const timers = raw.map(timerOf).filter((t): t is number[] => t !== null);
  if (!timers.length || timers.length !== raw.length) return null;
  if (timers.length > MAX_TIMERS) return null;
  return {
    id:
      typeof row.id === 'string' && PULL_ID.test(row.id)
        ? row.id
        : `${encounterId}-${difficultyId}-${Math.floor(startedAt)}`,
    encounterId,
    difficultyId,
    startedAt,
    seconds,
    kill: row.kill === true,
    build: typeof row.build === 'string' ? row.build.slice(0, 32) : '',
    bossMod: row.bossMod === true,
    timers,
  };
};

/** The usable pulls of a parsed `RoomFortyDB`; broken ones are left out. */
export const extractTimerPulls = (
  db: Record<string, unknown> | null,
): TimerPull[] => {
  const log = db?.timerLog as Record<string, unknown> | undefined;
  if (!log || log.v !== 1) return [];
  return listOf(log.pulls)
    .map(pullOf)
    .filter((p): p is TimerPull => p !== null);
};

export type TimerLogIo = {
  post: (body: { v: 1; pulls: TimerPull[] }) => Promise<unknown>;
  /** Signed out or another account since the call: stop, remember nothing. */
  stale: () => boolean;
};

export class TimerLogSender {
  private sent = new Set<string>();

  /** The server has no such route (older server): wait for the next bundle sync. */
  private unsupported = false;

  private running = false;

  private again: { files: string[]; io: TimerLogIo } | null = null;

  reset(): void {
    this.sent.clear();
    this.unsupported = false;
    this.again = null;
  }

  /** The server answered a bundle sync and may have been updated: try again. */
  retry(): void {
    this.unsupported = false;
  }

  /** Sends the pulls not sent yet. Never throws. */
  async send(files: string[], io: TimerLogIo): Promise<void> {
    if (this.running) {
      this.again = { files, io };
      return;
    }
    this.running = true;
    try {
      let next: { files: string[]; io: TimerLogIo } | null = { files, io };
      while (next) {
        await this.run(next.files, next.io);
        next = this.again;
        this.again = null;
      }
    } finally {
      this.running = false;
    }
  }

  private async run(files: string[], io: TimerLogIo): Promise<void> {
    if (this.unsupported) return;
    const fresh = new Map<string, TimerPull>();
    for (const file of files) {
      try {
        const raw = await fs.promises.readFile(file, 'utf8');
        for (const pull of extractTimerPulls(
          parseSavedVariables(raw, 'RoomFortyDB'),
        )) {
          if (!this.sent.has(pull.id)) fresh.set(pull.id, pull);
        }
      } catch {
        // Unreadable file: the next change tries again.
      }
    }

    const pulls = [...fresh.values()];
    for (let i = 0; i < pulls.length; i += PULLS_PER_POST) {
      if (io.stale()) return;
      const batch = pulls.slice(i, i + PULLS_PER_POST);
      try {
        await io.post({ v: 1, pulls: batch });
      } catch (error) {
        if (io.stale()) return;
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          this.unsupported = true;
        } else {
          console.warn('[TimerLog] Timer lengths not sent:', String(error));
        }
        return;
      }
      if (io.stale()) return;
      for (const pull of batch) {
        if (this.sent.size >= MAX_SENT_IDS) {
          this.sent.delete(this.sent.values().next().value as string);
        }
        this.sent.add(pull.id);
      }
    }
  }
}
