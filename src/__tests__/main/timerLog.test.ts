import axios from 'axios';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseSavedVariables } from '../../main/addon/luaFormat';
import {
  extractTimerPulls,
  TimerLogSender,
  type TimerLogIo,
} from '../../main/addon/timerLog';

const tools = path.resolve(__dirname, '../../../tools/addon');
const sv = path.join(tools, 'timer-lengths.contract.sv.lua');
const contract = JSON.parse(
  fs.readFileSync(path.join(tools, 'timer-lengths.contract.json'), 'utf8'),
);

const pulls = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `3010-15-${1767657600 + i}`,
    encounterId: 3010,
    difficultyId: 15,
    startedAt: 1767657600 + i,
    seconds: 90,
    kill: false,
    build: 'x',
    bossMod: false,
    timers: [[0, 20, 20, 1]],
  }));

/** SavedVariables text holding `list` as the timer log. */
const luaOf = (list: ReturnType<typeof pulls>) =>
  `RoomFortyDB = { timerLog = { v = 1, pulls = { ${list
    .map(
      (p) =>
        `{ id = "${p.id}", encounterId = 3010, difficultyId = 15, startedAt = ${p.startedAt}, seconds = 90, kill = false, build = "x", bossMod = false, timers = { { 0, 20, 20, 1 } } }`,
    )
    .join(', ')} } } }`;

describe('timer lengths, Toolkit side', () => {
  let dir: string;
  let file: string;
  let posted: number[];
  let gone: boolean;
  let io: TimerLogIo;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-timerlog-'));
    file = path.join(dir, 'RoomForty.lua');
    posted = [];
    gone = false;
    io = {
      post: async (body) => {
        posted.push(body.pulls.length);
      },
      stale: () => gone,
    };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('turns the contract SavedVariables into the contract request', () => {
    const db = parseSavedVariables(fs.readFileSync(sv, 'utf8'));
    expect({ v: 1, pulls: extractTimerPulls(db) }).toEqual(contract.request);
  });

  it('reads Lua lists keyed 1..n and drops broken pulls', () => {
    const [good] = contract.request.pulls;
    const keyed = {
      ...good,
      timers: { '2': [1, 30, 31, 1], '1': { 1: 0, 2: 20, 3: 20, 4: 1 } },
    };
    const db = {
      timerLog: {
        v: 1,
        pulls: {
          '1': keyed,
          '2': { ...good, seconds: 10 },
          '3': { ...good, difficultyId: 8 },
          '4': { ...good, timers: [[0, 0, 1, 1]] },
          '5': { ...good, timers: [] },
          '6': 'x',
          '7': { ...good, timers: Array(301).fill([0, 20, 20, 1]) },
        },
      },
    };
    const out = extractTimerPulls(db);
    expect(out).toHaveLength(1);
    expect(out[0].timers).toEqual([
      [0, 20, 20, 1],
      [1, 30, 31, 1],
    ]);
    expect(extractTimerPulls({ timerLog: { v: 2, pulls: [good] } })).toEqual(
      [],
    );
    expect(extractTimerPulls(null)).toEqual([]);
  });

  it('posts in groups of 20, each pull once until reset', async () => {
    fs.writeFileSync(file, luaOf(pulls(45)));
    const sender = new TimerLogSender();
    await sender.send([file, path.join(dir, 'missing.lua')], io);
    await sender.send([file], io);
    expect(posted).toEqual([20, 20, 5]);
    fs.writeFileSync(file, luaOf(pulls(46)));
    await sender.send([file], io);
    expect(posted).toEqual([20, 20, 5, 1]);
    sender.reset();
    await sender.send([file], io);
    expect(posted.slice(4)).toEqual([20, 20, 6]);
  });

  it('tries again after a failure, but after a 404 only when told to', async () => {
    fs.writeFileSync(file, luaOf(pulls(1)));
    const sender = new TimerLogSender();
    let status = 500;
    let calls = 0;
    const failing: TimerLogIo = {
      stale: () => false,
      post: async () => {
        calls += 1;
        const error = new axios.AxiosError('no');
        error.response = { status } as never;
        throw error;
      },
    };
    await sender.send([file], failing);
    await sender.send([file], failing);
    expect(calls).toBe(2);
    status = 404;
    await sender.send([file], failing);
    await sender.send([file], io);
    expect(calls).toBe(3);
    expect(posted).toEqual([]);
    sender.retry();
    await sender.send([file], failing);
    expect(calls).toBe(4);
    await sender.send([file], io);
    expect(posted).toEqual([]);
    sender.reset();
    await sender.send([file], io);
    expect(posted).toEqual([1]);
    // What was sent stays sent.
    sender.retry();
    await sender.send([file], io);
    expect(posted).toEqual([1]);
  });

  it('remembers nothing once the account changed', async () => {
    fs.writeFileSync(file, luaOf(pulls(25)));
    const sender = new TimerLogSender();
    await sender.send([file], {
      stale: () => gone,
      post: async (body) => {
        posted.push(body.pulls.length);
        gone = true;
      },
    });
    expect(posted).toEqual([20]);
    gone = false;
    await sender.send([file], io);
    expect(posted).toEqual([20, 20, 5]);
  });

  it('runs again for a change that arrives while sending', async () => {
    fs.writeFileSync(file, luaOf(pulls(1)));
    const sender = new TimerLogSender();
    let second: Promise<void> | null = null;
    await sender.send([file], {
      stale: () => false,
      post: async (body) => {
        posted.push(body.pulls.length);
        if (second) return;
        fs.writeFileSync(file, luaOf(pulls(2)));
        second = sender.send([file], io);
      },
    });
    await second;
    expect(posted).toEqual([1, 1]);
  });
});
