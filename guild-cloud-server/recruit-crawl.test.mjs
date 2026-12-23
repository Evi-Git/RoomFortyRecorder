// One recruiting crawl at a time: Stop returns at once, but the old crawl is
// still waiting on a request. Starting again in that window must not run a
// second crawl, and the old crawl must not write results or status after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRecruitCrawler } from './recruit-crawl.mjs';
import { roleForSpec } from './recruit-analyze.mjs';

// Raider.IO stand-in. While `hold` is set, requests wait until released.
const startRio = async () => {
  const state = { hold: false, held: [], requests: 0 };
  const server = http.createServer((req, res) => {
    state.requests += 1;
    const answer = () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ raidRankings: [] }));
    };
    if (state.hold) state.held.push(answer);
    else answer();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${server.address().port}`;
  state.release = () => state.held.splice(0).forEach((answer) => answer());
  state.close = () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); });
  return state;
};

// Warcraft Logs stand-in: only the zone lookup is needed. `usage.queries`
// records which crawl made the call, so results.json says who wrote it.
const fakeWcl = () => {
  const wcl = {
    configured: true,
    usage: { queries: 0, spentByUs: 0, limitPerHour: null, spentThisHour: 0, resetIn: 0 },
    runs: 0,
    resumed: 0,
    stopped: 0,
    resume() { this.resumed += 1; },
    stop() { this.stopped += 1; },
    async query() {
      this.runs += 1;
      this.usage.queries = this.runs;
      return {
        worldData: {
          zones: [{ id: 1, name: 'The Venomous Abyss', encounters: [{ id: 11, name: 'The Coiled Altar' }, { id: 12, name: "Ula'tek" }] }],
        },
      };
    },
  };
  return wcl;
};

const setup = async (t) => {
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'rf-recruit-crawl-'));
  const rio = await startRio();
  const wcl = fakeWcl();
  const crawler = createRecruitCrawler({ storage, wcl, rioBaseUrl: rio.url, log: () => {} });
  t.after(async () => {
    rio.hold = false;
    rio.release();
    await rio.close();
    await fs.rm(storage, { recursive: true, force: true });
  });
  const readResults = () => crawler.results();
  const tick = () => new Promise((resolve) => setTimeout(resolve, 25));
  const waitFor = async (check) => {
    for (let i = 0; i < 200 && !check(); i += 1) await tick(); // eslint-disable-line no-await-in-loop
    assert.ok(check(), 'condition not reached');
  };
  return { crawler, rio, wcl, readResults, waitFor };
};

test('a crawl runs to the end and writes results once', async (t) => {
  const { crawler, readResults } = await setup(t);
  assert.equal(await crawler.run(), true);
  assert.equal(crawler.status.running, false);
  assert.equal(crawler.status.stopping, false);
  assert.equal(crawler.status.phase, 'done');
  assert.equal((await readResults()).points.queries, 1);
});

test('a second start while one is running is refused', async (t) => {
  const { crawler, rio, waitFor } = await setup(t);
  rio.hold = true;
  const first = crawler.run();
  await waitFor(() => rio.held.length === 1);
  assert.equal(await crawler.run(), false);
  rio.hold = false;
  rio.release();
  assert.equal(await first, true);
});

test('start after Stop while the old crawl is still in flight is refused, and the old crawl writes nothing', async (t) => {
  const { crawler, rio, wcl, readResults, waitFor } = await setup(t);
  rio.hold = true;
  const first = crawler.run();
  await waitFor(() => rio.held.length === 1);

  crawler.stop();
  assert.equal(crawler.status.running, false);
  assert.equal(crawler.status.stopping, true);
  assert.equal(wcl.stopped, 1);

  // Still winding down: a new start is refused and never touches the old one.
  await assert.rejects(() => crawler.run(), /Still stopping the last crawl/);
  assert.equal(wcl.resumed, 1, 'the refused start must not resume the old crawl');
  assert.equal(rio.requests, 1, 'no second crawl started');
  assert.equal(crawler.status.stopping, true);

  // Release the old request: it ends as stopped and writes no results.
  rio.hold = false;
  rio.release();
  assert.equal(await first, false);
  assert.equal(crawler.status.stopping, false);
  assert.equal(crawler.status.running, false);
  assert.equal(crawler.status.phase, 'stopped');
  assert.equal(await readResults(), null);
  assert.equal((await crawler.lastRun()).phase, 'stopped');
});

test('after the old crawl has ended, a new crawl runs alone and its results stand', async (t) => {
  const { crawler, rio, readResults, waitFor } = await setup(t);
  rio.hold = true;
  const first = crawler.run();
  await waitFor(() => rio.held.length === 1);
  crawler.stop();
  rio.hold = false;
  rio.release();
  await first;

  assert.equal(await crawler.run(), true);
  assert.equal(crawler.status.phase, 'done');
  assert.equal(crawler.status.error, null);
  const results = await readResults();
  assert.equal(results.points.queries, 2, 'written by the second crawl');
  assert.equal((await crawler.lastRun()).phase, 'done');
});

test('a new crawl held open is not touched when an older request answers late', async (t) => {
  const { crawler, rio, readResults, waitFor } = await setup(t);
  rio.hold = true;
  const first = crawler.run();
  await waitFor(() => rio.held.length === 1);
  crawler.stop();
  rio.hold = false;
  rio.release();
  await first;

  rio.hold = true;
  const second = crawler.run();
  await waitFor(() => rio.held.length === 1);
  assert.equal(crawler.status.running, true);
  assert.equal(crawler.status.phase, 'guilds');
  assert.equal(await readResults(), null);
  rio.hold = false;
  rio.release();
  assert.equal(await second, true);
  assert.equal((await readResults()).points.queries, 2);
});

test('report cache stores all boss fights so adding a boss later finds its pulls without losing them', async (t) => {
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'rf-recruit-cache-'));
  const rioServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        raidRankings: [
          {
            rank: 100,
            regionRank: 40,
            guild: { name: 'Alpha', realm: { name: 'Illidan', slug: 'illidan' }, region: { slug: 'us' }, path: '/g/alpha' },
            encountersDefeated: [],
            encountersPulled: [],
          },
        ],
      }),
    );
  });
  await new Promise((r) => rioServer.listen(0, '127.0.0.1', r));
  const rioUrl = `http://127.0.0.1:${rioServer.address().port}`;
  t.after(async () => {
    await new Promise((r) => { rioServer.closeAllConnections?.(); rioServer.close(r); });
    await fs.rm(storage, { recursive: true, force: true });
  });

  let reportFightQueries = 0;
  const oldEnd = Date.now() - 3 * 24 * 60 * 60 * 1000;
  const wcl = {
    configured: true,
    usage: { queries: 0, spentByUs: 0, limitPerHour: null, spentThisHour: 0, resetIn: 0 },
    resume() {},
    stop() {},
    async query(text) {
      if (text.includes('worldData')) {
        return {
          worldData: {
            zones: [{ id: 1, name: 'The Venomous Abyss', encounters: [{ id: 11, name: 'Boss One' }, { id: 12, name: 'Boss Two' }] }],
          },
        };
      }
      if (text.includes('guildData')) return { guildData: { guild: { id: 77, name: 'Alpha' } } };
      if (text.includes('reports(')) {
        return {
          reportData: {
            reports: {
              has_more_pages: false,
              data: [{ code: 'REP001', startTime: oldEnd - 3600000, endTime: oldEnd, zone: { id: 1, name: 'The Venomous Abyss' } }],
            },
          },
        };
      }
      if (text.includes('fights(difficulty:')) {
        reportFightQueries += 1;
        return {
          reportData: {
            report: {
              startTime: oldEnd - 3600000,
              fights: [
                { id: 1, encounterID: 11, startTime: 0, endTime: 180000, kill: false, friendlyPlayers: [1] },
                { id: 2, encounterID: 12, startTime: 200000, endTime: 380000, kill: false, friendlyPlayers: [1] },
              ],
            },
          },
        };
      }
      if (text.includes('masterData')) {
        return { reportData: { report: { masterData: { actors: [{ id: 1, name: 'Tester', server: 'Illidan', subType: 'Mage' }], abilities: [] } } } };
      }
      if (text.includes('table(')) return { reportData: { report: { table: { data: { playerDetails: { dps: [{ id: 1, specs: [{ spec: 'Fire', count: 1 }] }] } } } } } };
      return { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
    },
  };

  const crawler = createRecruitCrawler({ storage, wcl, rioBaseUrl: rioUrl, log: () => {} });
  // First crawl only asks for Boss One.
  await crawler.saveSettings({
    zoneName: 'The Venomous Abyss',
    difficulty: 5,
    minRank: 1,
    maxRank: 200,
    bosses: [{ name: 'Boss One', rioSlug: 'boss-one', mechanics: [] }],
  });
  assert.equal(await crawler.run(), true);
  assert.equal(reportFightQueries, 1);
  assert.equal((await crawler.results()).guilds[0].bosses['Boss One'].pulls, 1);

  // Second crawl adds Boss Two: cached final report must still hold Boss Two's fight without re-querying WCL.
  await crawler.saveSettings({
    bosses: [
      { name: 'Boss One', rioSlug: 'boss-one', mechanics: [] },
      { name: 'Boss Two', rioSlug: 'boss-two', mechanics: [] },
    ],
  });
  assert.equal(await crawler.run(), true);
  assert.equal(reportFightQueries, 1, 'reused cached final report with all boss fights');
  assert.equal((await crawler.results()).guilds[0].bosses['Boss Two'].pulls, 1);
});

// One guild, two bosses, one report. `people`: [{ name, cls, one, two, ranks }]
// with pulls per spec on each boss, e.g. one: { Guardian: 6, Balance: 2 }.
// Listed the way Warcraft Logs does: under every role they played.
const crawlPeople = async (t, people, settings = {}) => {
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'rf-recruit-specs-'));
  const rio = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ raidRankings: [{
      rank: 100, regionRank: 40, encountersDefeated: [], encountersPulled: [],
      guild: { name: 'Alpha', realm: { name: 'Illidan', slug: 'illidan' }, region: { slug: 'us' }, path: '/g/alpha' },
    }] }));
  });
  await new Promise((r) => rio.listen(0, '127.0.0.1', r));
  t.after(async () => {
    await new Promise((r) => { rio.closeAllConnections?.(); rio.close(r); });
    await fs.rm(storage, { recursive: true, force: true });
  });
  const end = Date.now() - 3 * 24 * 60 * 60 * 1000;
  const listOf = { tank: 'tanks', healer: 'healers', dps: 'dps' };
  const total = (specs) => Object.values(specs || {}).reduce((a, b) => a + b, 0);
  const details = (boss) => {
    const out = { tanks: [], healers: [], dps: [] };
    people.forEach((p, id) => {
      const specs = Object.entries(p[boss] || {}).map(([spec, count]) => ({ spec, count }));
      new Set(specs.map((s) => listOf[roleForSpec(p.cls, s.spec)])).forEach((list) => out[list].push({ id, specs }));
    });
    return { data: { playerDetails: out } };
  };
  const fightsOf = (boss, encounterID, from) =>
    Array.from({ length: Math.max(...people.map((p) => total(p[boss]))) }, (_, i) => ({
      id: from + i, encounterID, startTime: (from + i) * 1000, endTime: (from + i) * 1000 + 900, kill: false,
      friendlyPlayers: people.flatMap((p, id) => (i < total(p[boss]) ? [id] : [])),
    }));
  const wcl = {
    configured: true,
    usage: { queries: 0, spentByUs: 0, limitPerHour: null, spentThisHour: 0, resetIn: 0 },
    resume() {},
    stop() {},
    async query(text, vars) {
      if (text.includes('worldData')) return { worldData: { zones: [{ id: 1, name: 'The Venomous Abyss', encounters: [{ id: 11, name: 'Boss One' }, { id: 12, name: 'Boss Two' }] }] } };
      if (text.includes('guildData')) return { guildData: { guild: { id: 77, name: 'Alpha' } } };
      if (text.includes('characterData')) {
        const fields = [...text.matchAll(/(c\d+): character\(name: "([^"]+)"/g)];
        return { characterData: Object.fromEntries(fields.map(([, id, name]) => {
          const ranks = people.find((p) => p.name === name).ranks || [[], []];
          return [id, { e0: { ranks: ranks[0] }, e1: { ranks: ranks[1] } }];
        })) };
      }
      if (text.includes('reports(')) return { reportData: { reports: { has_more_pages: false, data: [{ code: 'REP', startTime: end - 3600000, endTime: end, zone: { id: 1 } }] } } };
      if (text.includes('fights(difficulty:')) return { reportData: { report: { startTime: end - 3600000, fights: [...fightsOf('one', 11, 1), ...fightsOf('two', 12, 1000)] } } };
      if (text.includes('masterData')) {
        return { reportData: { report: {
          masterData: { abilities: [], actors: people.map((p, id) => ({ id, name: p.name, server: 'Illidan', subType: p.cls })) },
          playerDetails: details(vars.enc === 11 ? 'one' : 'two'),
        } } };
      }
      return { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
    },
  };
  const crawler = createRecruitCrawler({ storage, wcl, rioBaseUrl: `http://127.0.0.1:${rio.address().port}`, log: () => {} });
  await crawler.saveSettings({
    minRank: 1,
    maxRank: 200,
    bosses: [{ name: 'Boss One', rioSlug: 'boss-one', mechanics: [] }, { name: 'Boss Two', rioSlug: 'boss-two', mechanics: [] }],
    ...settings,
  });
  assert.equal(await crawler.run(), true);
  const { candidates } = await crawler.results();
  assert.equal(new Set(candidates.map((c) => c.name)).size, candidates.length, 'nobody is listed twice');
  return Object.fromEntries(candidates.map((c) => [c.name, c]));
};
const rank = (spec, rankPercent) => ({ spec, rankPercent });
const specsOn = (c, boss) => c.bosses[boss].specs.map((s) => [s.spec, s.pulls, s.parse.median]);

test('a raider on a different spec per boss is one candidate with each spec and its own parses', async (t) => {
  const by = await crawlPeople(t, [
    { name: 'Locky', cls: 'Warlock', one: { Affliction: 15 }, two: { Demonology: 30, Affliction: 10 },
      ranks: [[rank('Affliction', 60)], [rank('Demonology', 92), rank('Affliction', 50)]] },
  ]);
  assert.equal(by.Locky.spec, 'Demonology');
  assert.deepEqual(specsOn(by.Locky, 'Boss One'), [['Affliction', 15, 60]]);
  assert.deepEqual(specsOn(by.Locky, 'Boss Two'), [['Demonology', 30, 92], ['Affliction', 10, 50]]);
  assert.equal(by.Locky.bosses['Boss Two'].parse.median, 71, 'both specs count toward the boss');
});

test('role swaps: listed once, where most pulls were, with every boss kept', async (t) => {
  const by = await crawlPeople(t, [
    { name: 'Bear', cls: 'Druid', one: { Guardian: 38, Balance: 2 }, two: { Guardian: 38, Balance: 2 } },
    { name: 'Offtank', cls: 'Druid', one: { Guardian: 10 }, two: { Balance: 30 } },
    { name: 'Nurse', cls: 'Priest', one: { Holy: 10 }, two: { Shadow: 30 }, ranks: [[rank('Holy', 99)], [rank('Shadow', 40)]] },
    { name: 'Healer', cls: 'Priest', one: { Holy: 40 }, two: { Holy: 40 } },
  ]);
  // Warcraft Logs lists Bear under dps too, for two pulls a boss.
  assert.deepEqual([by.Bear.group, by.Bear.role, by.Bear.spec], ['Tanks', 'tank', 'Guardian']);
  assert.deepEqual([by.Offtank.group, by.Offtank.spec], ['DPS', 'Balance']);
  assert.deepEqual(specsOn(by.Offtank, 'Boss One'), [['Guardian', 10, null]]);
  assert.deepEqual([by.Nurse.group, by.Nurse.spec], ['DPS', 'Shadow']);
  assert.equal(by.Nurse.bosses['Boss One'].parse.median, null, 'a damage parse while healing says nothing');
  assert.equal(by.Healer, undefined, 'no healer group');
});

test('class and spec groups go by the main spec first, and keep the whole player', async (t) => {
  const group = (spec) => ({ label: spec, className: 'Warlock', specs: [spec] });
  const people = [
    { name: 'Demo', cls: 'Warlock', one: { Demonology: 35, Affliction: 5 }, two: { Demonology: 35, Affliction: 5 } },
    { name: 'Swap', cls: 'Warlock', one: { Affliction: 20 }, two: { Demonology: 40 } },
    { name: 'Destro', cls: 'Warlock', one: { Destruction: 40 }, two: { Destruction: 40 } },
  ];
  const both = await crawlPeople(t, people, { specGroups: [group('Affliction'), group('Demonology')] });
  assert.equal(both.Demo.group, 'Demonology');
  assert.equal(both.Swap.group, 'Demonology');
  assert.equal(both.Destro, undefined);
  const one = await crawlPeople(t, people, { specGroups: [group('Affliction')] });
  assert.equal(one.Demo.group, 'Affliction', 'enough Affliction pulls to be listed');
  assert.deepEqual(Object.keys(one.Swap.bosses), ['Boss One', 'Boss Two']);
});
