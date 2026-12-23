import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUTES } from './routes.mjs';
import { LOCK_MS, RESULT_MAX_AGE_MS, RESULT_MAX_BYTES, TASK_NAME, createServerUpdate } from './server-update.mjs';

// The owner's "Update server" button. Windows is a fake `execFile`; the real
// schtasks call and the task itself can only be checked on the server PC.

const dir = path.dirname(fileURLToPath(import.meta.url));
const OWNER = '100000000000000001';
const T0 = Date.parse('2026-12-22T20:00:00Z');
const EXE = 'C:\\Windows\\System32\\schtasks.exe';
const QUERY = ['/Query', '/TN', TASK_NAME];
const RUN = ['/Run', '/TN', TASK_NAME];
const OK = [null, 'SUCCESS', ''];
const exit1 = (stderr) => [Object.assign(new Error('Command failed'), { code: 1, killed: false }), '', stderr];
const TIMED_OUT = [Object.assign(new Error('timed out'), { code: null, killed: true, signal: 'SIGTERM' }), '', ''];

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-server-update-'));

/** One server process: `disk` is shared by several to play a restart. */
const boot = (options = {}, disk = { serverDir: temp(), storage: temp(), clock: { at: T0 } }) => {
  const runs = [];
  const audits = [];
  const answers = { query: OK, run: OK, ...options.answers };
  const update = createServerUpdate({
    serverDir: disk.serverDir,
    storage: disk.storage,
    version: 'v1.9.197',
    audit: { append: (entry) => audits.push(entry) },
    activeWork: async () => ({ live: ['Evi'], uploads: [], analyses: [] }),
    isOwner: (id) => id === OWNER,
    platform: 'win32',
    systemRoot: 'C:\\Windows',
    now: () => disk.clock.at,
    log: () => {},
    execFile: (exe, args, opts, done) => {
      runs.push({ exe, args, opts });
      const answer = args[0] === '/Run' ? answers.run : answers.query;
      setImmediate(() => done(...answer));
    },
    ...options.over,
  });
  const call = async (method = 'GET', { who = OWNER, headers = {}, body } = {}) => {
    const res = {};
    const io = {
      json: (r, status, b) => Object.assign(r, { status, body: b }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
    };
    await update.handle({ method, cloudUserId: who, cloudUserName: 'Owner', headers: { 'x-app-version': '1.9.198', ...headers }, body }, res, io);
    return res;
  };
  const started = () => runs.filter((r) => r.args[0] === '/Run');
  return { call, runs, started, audits, disk, answers };
};

const iso = (ms) => new Date(ms).toISOString();
const goodResult = (at, over = {}) => ({ from: 'v1.9.197', to: 'v1.9.198', ok: true, reason: '', startedAt: iso(at - 20000), finishedAt: iso(at), ...over });
const writeResult = (disk, content) =>
  fs.writeFileSync(path.join(disk.serverDir, 'update-result.json'), typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));

// ---- Who ------------------------------------------------------------------------

test('the handler itself refuses everyone but the owner, and the owner in "view as"', async () => {
  const s = boot();
  for (const method of ['GET', 'POST']) {
    for (const options of [{ who: '2' }, { who: null }, { headers: { 'x-view-as-role': 'officer' } }]) {
      const r = await s.call(method, options);
      assert.equal(r.status, 403, `${method} ${JSON.stringify(options)}`);
      assert.equal(r.body.error, 'Only the owner can update the server');
    }
  }
  assert.equal(s.runs.length, 0);
  assert.equal(s.audits.length, 0);
});

test("the routes are 'owner', not 'ownerAlways' (which view-as passes)", () => {
  const found = ROUTES.filter((route) => route.path.includes('server-update'));
  assert.deepEqual(found.map((route) => [route.method, route.access]), [['GET', 'owner'], ['POST', 'owner']]);
});

test('the owner sees the state', async () => {
  const s = boot();
  const r = await s.call();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    now: T0,
    current: 'v1.9.197',
    target: 'v1.9.198',
    task: 'ready',
    result: null,
    running: null,
    work: { live: ['Evi'], uploads: [], analyses: [] },
  });
  assert.equal(s.started().length, 0, 'looking starts nothing');
  assert.equal(s.audits.length, 0);
});

// ---- Pressing it ------------------------------------------------------------------

test('a press runs schtasks with constants only, once, whatever the request says', async () => {
  const s = boot();
  const r = await s.call('POST', {
    body: { version: 'v6.6.6', task: 'Other', command: 'calc.exe' },
    headers: { 'x-task': 'Other', 'x-app-version': '1.9.198' },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { now: T0, running: { startedAt: T0, from: 'v1.9.197', to: 'v1.9.198' } });
  assert.deepEqual(s.runs.map((x) => [x.exe, x.args]), [[EXE, QUERY], [EXE, RUN]]);
  for (const { opts } of s.runs) {
    assert.equal(opts.windowsHide, true);
    assert.ok(opts.timeout > 0 && opts.timeout <= 10000);
    assert.ok(!opts.shell, 'no shell');
  }
  assert.deepEqual(s.audits, [
    { at: T0, by: OWNER, byName: 'Owner', action: 'server.update', detail: { from: 'v1.9.197', to: 'v1.9.198', started: true } },
  ]);
});

test('schtasks comes from SystemRoot, or C:\\Windows without one', async () => {
  const other = boot({ over: { systemRoot: 'D:\\WinNT' } });
  await other.call();
  assert.equal(other.runs[0].exe, 'D:\\WinNT\\System32\\schtasks.exe');
  const none = boot({ over: { systemRoot: undefined } });
  await none.call();
  // On Windows the parameter's default (process.env.SystemRoot) fills it in.
  assert.match(none.runs[0].exe, /^[A-Za-z]:\\.+\\schtasks\.exe$/);
});

test('one at a time: 15 minutes, also across a restart, until its result is there', async () => {
  const s = boot();
  assert.equal((await s.call('POST')).status, 200);
  const again = await s.call('POST');
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'An update is already running.');

  // A restarted server (still the old version) reads the press from disk.
  const next = boot({}, s.disk);
  s.disk.clock.at = T0 + LOCK_MS - 1000;
  assert.equal((await next.call('POST')).status, 409);
  assert.deepEqual((await next.call()).body.running, { startedAt: T0, from: 'v1.9.197', to: 'v1.9.198' });
  assert.equal(next.started().length, 0);
  assert.equal(next.audits.length, 1);
  assert.equal(next.audits[0].detail.started, false);

  // No result after 15 minutes: Windows has stopped the task by then.
  s.disk.clock.at = T0 + LOCK_MS + 1000;
  assert.equal((await next.call()).body.running, null);
  assert.equal((await next.call('POST')).status, 200);
  assert.equal(next.started().length, 1);
});

test('a clock that was set back does not lock the button for longer', async () => {
  const s = boot();
  await s.call('POST');
  s.disk.clock.at = T0 - 60 * 60 * 1000;
  assert.equal((await s.call()).body.running, null);
  assert.equal((await s.call('POST')).status, 200);
});

test('a result for the press ends the wait; one from before it does not', async () => {
  const s = boot();
  writeResult(s.disk, goodResult(T0 - 1000, { ok: false, reason: 'Old news.' }));
  assert.equal((await s.call()).body.result.reason, 'Old news.');
  await s.call('POST');
  s.disk.clock.at = T0 + 60000;
  let { body } = await s.call();
  assert.equal(body.result, null, 'the result of an earlier run is not this one\'s');
  assert.ok(body.running);

  writeResult(s.disk, goodResult(T0 + 50000, { ok: false, reason: 'v1.9.198 did not start properly, so the old version is back.' }));
  ({ body } = await s.call());
  assert.equal(body.running, null);
  assert.equal(body.result.ok, false);
  assert.equal(body.result.reason, 'v1.9.198 did not start properly, so the old version is back.');
  assert.equal((await s.call('POST')).status, 200, 'and it can be tried again');
});

test('presses at the same moment start one update', async () => {
  const s = boot();
  const all = await Promise.all([s.call('POST'), s.call('POST'), s.call('POST')]);
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(s.started().length, 1);
  assert.equal(s.audits.length, 3, 'one audit line per press');
});

test('refused when no newer release is known', async () => {
  for (const [version, app] of [
    ['v1.9.198', '1.9.198'],
    ['v1.9.198', '1.9.197'],
    ['v1.10.0', '1.9.198'],
    ['v1.9.197', ''],
    ['v1.9.197', '9.9.9; calc.exe'],
    ['v1.9.197', '1.9.198-dev'],
  ]) {
    const s = boot({ over: { version } });
    const headers = { 'x-app-version': app };
    assert.equal((await s.call('GET', { headers })).body.target, null, `${version} / ${app}`);
    const r = await s.call('POST', { headers });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'The server is already on the latest release.');
    assert.equal(s.started().length, 0);
  }
  // Numbers, not text; and a server that doesn't know its own version may update.
  assert.equal((await boot({ over: { version: 'v1.9.99' } }).call('GET', { headers: { 'x-app-version': '1.9.100' } })).body.target, 'v1.9.100');
  const unknown = await boot({ over: { version: null } }).call();
  assert.equal(unknown.body.current, null);
  assert.equal(unknown.body.target, 'v1.9.198');
});

// ---- Windows says no ----------------------------------------------------------------

test('no task, no rights, no answer, no Windows: a clear state and no crash', async () => {
  const enoent = [Object.assign(new Error('spawn schtasks.exe ENOENT'), { code: 'ENOENT' }), '', ''];
  for (const [query, state, words] of [
    [exit1('ERROR: The system cannot find the file specified.'), 'missing', /isn't on the server PC yet. Run update-server\.cmd/],
    [exit1('ERROR: Access is denied.'), 'denied', /Windows doesn't let/],
    [TIMED_OUT, 'unknown', /didn't answer/],
    [enoent, 'unknown', /didn't answer/],
  ]) {
    const s = boot({ answers: { query } });
    assert.equal((await s.call()).body.task, state);
    const r = await s.call('POST');
    assert.equal(r.status, 409);
    assert.match(r.body.error, words);
    assert.equal(s.started().length, 0);
    assert.equal((await s.call()).body.running, null, 'a refused press locks nothing');
  }

  const throws = boot({ over: { execFile: () => { throw new Error('EPERM'); } } });
  assert.equal((await throws.call()).body.task, 'unknown');

  const linux = boot({ over: { platform: 'linux' } });
  assert.equal((await linux.call()).body.task, 'unsupported');
  assert.match((await linux.call('POST')).body.error, /doesn't run on Windows/);
  assert.equal(linux.runs.length, 0, 'nothing is run off Windows');
});

test('Windows refuses to start the task: said so, and it can be pressed again', async () => {
  const s = boot({ answers: { run: exit1('ERROR: Access is denied. C:\\secret') } });
  const r = await s.call('POST');
  assert.equal(r.status, 500);
  assert.equal(r.body.error, "Windows couldn't start the update. Run update-server.cmd on the server PC.");
  assert.equal(s.audits[0].detail.started, false);
  assert.equal((await s.call()).body.running, null);
  s.answers.run = OK;
  assert.equal((await s.call('POST')).status, 200);
});

test('a start that timed out may have worked: it still counts as running', async () => {
  const s = boot({ answers: { run: TIMED_OUT } });
  assert.equal((await s.call('POST')).status, 200);
  assert.equal((await s.call('POST')).status, 409);
  assert.equal(s.started().length, 1);
});

test('a press that cannot be saved starts nothing', async () => {
  const s = boot();
  fs.rmSync(s.disk.storage, { recursive: true });
  fs.writeFileSync(s.disk.storage, 'a file where the folder should be');
  const r = await s.call('POST');
  assert.equal(r.status, 500);
  assert.equal(s.started().length, 0);
});

// ---- update-result.json --------------------------------------------------------------

test('the result file: read with or without a BOM', async () => {
  const s = boot();
  const text = JSON.stringify(goodResult(T0 - 60000));
  const expected = { ok: true, from: 'v1.9.197', to: 'v1.9.198', reason: '', startedAt: T0 - 80000, finishedAt: T0 - 60000 };
  writeResult(s.disk, text);
  assert.deepEqual((await s.call()).body.result, expected);
  writeResult(s.disk, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]));
  assert.deepEqual((await s.call()).body.result, expected);
  // PowerShell's 'o' format has seven decimals.
  writeResult(s.disk, goodResult(T0, { finishedAt: '2026-12-22T19:59:00.1234567Z' }));
  assert.equal((await s.call()).body.result.finishedAt, Date.parse('2026-12-22T19:59:00.123Z'));
});

test('the result file: missing, half-written, old, wrong or huge is no result', async () => {
  const s = boot();
  assert.equal((await s.call()).body.result, null);
  const good = goodResult(T0 - 1000);
  const bad = {
    empty: '',
    'half-written': JSON.stringify(good).slice(0, 40),
    array: '[]',
    null: 'null',
    'ok is text': { ...good, ok: 'true' },
    'no reason': { ...good, reason: undefined },
    'reason is a list': { ...good, reason: ['a'] },
    'no times': { ...good, finishedAt: undefined },
    'bad time': { ...good, finishedAt: 'yesterday' },
    old: goodResult(T0 - RESULT_MAX_AGE_MS - 1000),
    'from the future': goodResult(T0 + 60 * 60 * 1000),
    'too large': { ...good, more: 'x'.repeat(RESULT_MAX_BYTES) },
  };
  for (const [name, content] of Object.entries(bad)) {
    writeResult(s.disk, content);
    const r = await s.call();
    assert.equal(r.status, 200, name);
    assert.equal(r.body.result, null, name);
  }
});

test('no path reaches the app through the reason', async () => {
  const s = boot();
  const reasonOf = async (reason, ok = false) => {
    writeResult(s.disk, goodResult(T0 - 1000, { ok, reason }));
    return (await s.call()).body.result.reason;
  };
  const generic = 'The update failed. Details are in update-server.log on the server PC.';
  assert.equal(await reasonOf("Access to the path 'C:\\Users\\someone\\server.mjs' is denied."), generic);
  assert.equal(await reasonOf('Could not read \\\\nas\\share'), generic);
  assert.equal(await reasonOf(''), generic);
  assert.equal(await reasonOf('', true), '');
  assert.equal(await reasonOf('Two\r\n  lines'), 'Two lines');
  assert.equal((await reasonOf('x'.repeat(5000))).length, 300);
  // A version that isn't one is left out.
  writeResult(s.disk, goodResult(T0 - 1000, { from: '', to: 'C:\\x' }));
  const { from, to } = (await s.call()).body.result;
  assert.deepEqual([from, to], [null, null]);
});

test('the task name and time limit are the ones update-server.ps1 uses', () => {
  const updater = fs.readFileSync(path.join(dir, 'update-server.ps1'), 'utf8');
  assert.ok(updater.includes(`$UpdateTaskName = '${TASK_NAME}'`));
  assert.ok(updater.includes(`-ExecutionTimeLimit (New-TimeSpan -Minutes ${LOCK_MS / 60000})`));
});

// ---- The real server -------------------------------------------------------------------
// Never a press that could work: no newer version is ever named here, so even
// on a PC that has the task nothing is started.

const harness = path.join(dir, '..', 'tools', 'harness');
const SECRET = 'server-update-test-secret-long-enough';
const ADMIN = 'server-update-test-admin-secret';
const GUILD = 'Room Forty';
const RAIDER = '100000000000000003';
const OFFICER = '100000000000000004';
const tokenFor = (discordId) => {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ action: 'session', guild: GUILD, discordId, userName: `U${discordId.slice(-1)}`, iat: now, exp: now + 3600 })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};

test('the real server: only the owner gets through, and /health is what it was', { timeout: 60000 }, async () => {
  const port = await new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port: p } = s.address();
      s.close(() => resolve(p));
    });
  });
  // MediaMTX with one stream; `broken` makes it answer 500.
  let broken = false;
  const media = http.createServer((req, res) => {
    res.writeHead(broken ? 500 : 200, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify({ items: [{ name: 'rf/Fixture-Aldra', ready: true }, { name: 'rf/Gone', ready: false }] }));
  });
  await new Promise((resolve) => media.listen(0, '127.0.0.1', resolve));
  const storage = temp();
  const fixture = path.join(storage, 'discord.json');
  fs.writeFileSync(fixture, JSON.stringify({ roles: [{ id: '1', name: 'Raider' }, { id: '2', name: 'Officer' }], members: { [RAIDER]: ['1'], [OFFICER]: ['2'] } }));
  fs.writeFileSync(
    path.join(storage, 'state.json'),
    JSON.stringify({ uploadReservations: { 'a.mp4': { userId: RAIDER, userName: 'Fixture', bytes: 5, at: Date.now() - 1000, expiresAt: Date.now() + 1e7 } } }),
  );
  const child = spawn(
    process.execPath,
    ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), path.join(dir, 'server.mjs')],
    {
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot ?? '',
        RF_HARNESS_AWS_STUB: '1',
        RF_HARNESS_DISCORD_FIXTURE: fixture,
        GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
        GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
        GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'Raider,Officer',
        GUILD_CLOUD_HOST: '127.0.0.1',
        GUILD_CLOUD_PORT: String(port),
        GUILD_CLOUD_STORAGE_PATH: storage,
        GUILD_CLOUD_SECRET: SECRET,
        GUILD_CLOUD_ADMIN_SECRET: ADMIN,
        GUILD_CLOUD_GUILD: GUILD,
        GUILD_CLOUD_OWNER_IDS: OWNER,
        GUILD_CLOUD_LIVE_URL: 'https://live.example.invalid',
        GUILD_CLOUD_MEDIAMTX_API: `http://127.0.0.1:${media.address().port}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const base = `http://127.0.0.1:${port}`;
  const route = `/api/guild/${encodeURIComponent(GUILD)}/server-update`;
  const call = async (method, url, { who, headers = {} } = {}) => {
    const res = await fetch(`${base}${url}`, { method, headers: { ...(who ? { Authorization: `Bearer ${tokenFor(who)}` } : {}), ...headers } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try {
    await new Promise((resolve, reject) => {
      let out = '';
      const seen = (d) => {
        out += d;
        if (out.includes('Listening on')) resolve();
      };
      child.stdout.on('data', seen);
      child.stderr.on('data', seen);
      child.on('exit', () => reject(new Error(out)));
    });
    for (const method of ['GET', 'POST']) {
      assert.equal((await call(method, route)).status, 401, `${method} signed out`);
      assert.equal((await call(method, route, { headers: { 'x-admin-secret': ADMIN } })).status, 401, `${method} admin secret`);
      for (const [name, options] of Object.entries({
        raider: { who: RAIDER },
        officer: { who: OFFICER },
        'owner in view-as': { who: OWNER, headers: { 'X-View-As-Role': 'officer' } },
        'raider with the admin secret': { who: RAIDER, headers: { 'x-admin-secret': ADMIN } },
      })) {
        const r = await call(method, route, options);
        assert.equal(r.status, 403, `${method} ${name}`);
        assert.equal(r.body.error, 'Only the owner can update the server', `${method} ${name}`);
      }
    }
    const seen = await call('GET', route, { who: OWNER });
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.body.work, { live: ['Fixture-Aldra'], uploads: ['Fixture'], analyses: [] });
    const liveAfter = async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100)); // the list is cached for 2 s
      return (await call('GET', route, { who: OWNER })).body.work.live;
    };
    broken = true;
    assert.equal(await liveAfter(), null, 'no usable answer: unknown');
    await new Promise((resolve) => media.close(resolve));
    assert.deepEqual(await liveAfter(), [], 'not running: nobody can be live');
    assert.equal(seen.body.target, null);
    const press = await call('POST', route, { who: OWNER });
    assert.equal(press.status, 409);
    assert.equal(press.body.error, 'The server is already on the latest release.');
    assert.equal((await call('GET', `${route}/x`, { who: OWNER })).status, 404);

    const audit = await call('GET', `/api/guild/${encodeURIComponent(GUILD)}/audit?action=server.update`, { who: OWNER });
    assert.equal(audit.body.entries.length, 1, 'the refused people left no line');
    assert.equal(audit.body.entries[0].by, OWNER);

    const health = await call('GET', '/health');
    assert.deepEqual(Object.keys(health.body).sort(), ['checks', 'ok', 'uptimeSec', 'version']);
  } finally {
    child.removeAllListeners('exit');
    child.kill();
    media.close();
    fs.rmSync(storage, { recursive: true, force: true });
  }
});
