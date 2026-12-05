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
