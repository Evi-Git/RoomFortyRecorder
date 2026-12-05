// Names, not raw ids, in what the pull desk shows and posts: the wrong-boss
// note warning (N9), a missed cooldown in the Discord post (N10) and Boss
// settings' default channel (N11). Real Mythic log from tests/logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPullDesk } from './pulldesk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
const slice = `${lines.slice(start, end + 1).join('\n')}\n`;
const encounterId = 3182;
const CHANNEL = '123456789012345678';
const DISCORD = 'http://discord.test/api';

const setup = async ({ env = {}, botToken = '', journal, channelName } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-names-'));
  const desk = createPullDesk({
    storage,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: journal ?? { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken,
    env: { GUILD_CLOUD_PULLDESK_DISCORD_API: DISCORD, ...env },
    wcl: { configured: false },
    ...(channelName ? { channelName } : {}),
  });
  await desk.ready();
  const call = async (method, rest, body) => {
    const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
    Object.assign(req, { cloudUserId: '1', cloudUserName: 'Raider1' });
    const res = {
      writeHead(status) {
        this.status = status;
      },
      end(data) {
        this.raw = data;
      },
    };
    await desk.handle(req, res, rest, new URL('http://x/'));
    return res;
  };
  const send = async () => {
    const claim = await call('POST', ['backfill'], {
      encounterId,
      encounterName: "Belo'ren, Child of Al'ar",
      difficultyId: 16,
      startedAt: Date.now() - 60000,
      duration: 172,
      result: false,
      bossPercent: 61,
    });
    const put = await call('PUT', ['pulls', claim.body.pullId, 'log'], zlib.gzipSync(slice));
    assert.equal(put.body?.status, 'ready', JSON.stringify(put.body));
    return claim.body.pullId;
  };
  const close = async () => {
    await desk.idle();
    await desk.close();
    await fsp.rm(storage, { recursive: true, force: true });
  };
  return { call, send, close };
};

test('a note saved under the wrong boss is named by boss, not encounter id (N9)', async () => {
  const { call, send, close } = await setup();
  try {
    await send();
    // The note's header is a boss we've pulled; the note is saved under one we haven't.
    const r = await call('PUT', ['bosses', '3176', 'note'], { note: `EncounterID:${encounterId}\n` });
    assert.equal(r.status, 200);
    assert.equal(
      r.body.warning,
      "This note's header says Belo'ren, Child of Al'ar, but it was saved for encounter 3176. Check you picked the right boss.",
    );
  } finally {
    await close();
  }
});

for (const configured of [true, false]) {
test(`the Discord post names a missed cooldown nobody cast, from the journal (N10; Blizzard keys ${configured ? 'set' : 'not set'}, #257 N2)`, async () => {
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith(DISCORD)) {
      posts.push(JSON.parse(options.body));
      return new Response('{}', { status: 200 });
    }
    return realFetch(url, options);
  };
  const asked = [];
  const { call, send, close } = await setup({
    botToken: 'token',
    env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL, GUILD_CLOUD_PULLDESK_POST_PULLS: 'on' },
    journal: {
      configured,
      talents: async () => null,
      spells: async (ids) => {
        asked.push(...ids);
        return { spells: Object.fromEntries(ids.map((id) => [id, { id, name: id === 98008 ? 'Spirit Link Totem' : null }])) };
      },
    },
  });
  try {
    // Nobody in this pull casts Spirit Link Totem, so the log has no name for it.
    await call('PUT', ['bosses', String(encounterId), 'note'], {
      note: `EncounterID:${encounterId}\n{time:0:30} Rubiscomonk {spell:98008}\n`,
    });
    await send();
    for (let i = 0; i < 50 && !posts.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(posts.length, 1);
    const field = posts[0].embeds[0].fields.find((f) => f.name.startsWith('Cooldown plan:'));
    assert.ok(field, JSON.stringify(posts[0].embeds[0].fields.map((f) => f.name)));
    assert.match(field.value, /Rubiscomonk · Spirit Link Totem · missed/);
    assert.doesNotMatch(field.value, /spell 98008/);
    assert.ok(asked.includes(98008));
  } finally {
    globalThis.fetch = realFetch;
    await close();
  }
});
}

test("a pull's report names the boss its wrong-boss note was written for (#257 N1)", async () => {
  const { call, send, close } = await setup();
  try {
    // Imperator: pulled (claimed) but with no log; the note under Belo'ren says it's his.
    await call('POST', ['backfill'], {
      encounterId: 3176,
      encounterName: 'Imperator Averzian',
      difficultyId: 16,
      startedAt: Date.now() - 120000,
      duration: 100,
      result: false,
      bossPercent: 50,
    });
    await call('PUT', ['bosses', String(encounterId), 'note'], {
      note: 'EncounterID:3176\n{time:0:30} Rubiscomonk {spell:98008}\n',
    });
    const id = await send();
    const report = JSON.parse((await call('GET', ['pulls', id])).raw);
    assert.equal(report.plan.noteEncounterId, 3176);
    assert.equal(report.plan.noteEncounterName, 'Imperator Averzian');
  } finally {
    await close();
  }
});

test('a boss we have never pulled stays unnamed, and is named once we have (#257 N1)', async () => {
  const { call, send, close } = await setup();
  try {
    await call('PUT', ['bosses', String(encounterId), 'note'], {
      note: 'EncounterID:3176\n{time:0:30} Rubiscomonk {spell:98008}\n',
    });
    const id = await send();
    assert.equal(JSON.parse((await call('GET', ['pulls', id])).raw).plan.noteEncounterName, null);
    await call('POST', ['backfill'], {
      encounterId: 3176,
      encounterName: 'Imperator Averzian',
      difficultyId: 16,
      startedAt: Date.now() - 30000,
      duration: 100,
      result: false,
      bossPercent: 50,
    });
    // The unnamed body wasn't kept, so the next read has the name.
    assert.equal(JSON.parse((await call('GET', ['pulls', id])).raw).plan.noteEncounterName, 'Imperator Averzian');
  } finally {
    await close();
  }
});

test("Boss settings name the default Discord channel, never its id (N11)", async () => {
  const named = await setup({
    env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL },
    channelName: async (id) => (id === CHANNEL ? 'pull-reports' : null),
  });
  try {
    const r = await named.call('GET', ['bosses', String(encounterId)]);
    assert.equal(r.body.effectiveChannelId, CHANNEL);
    assert.equal(r.body.effectiveChannelName, 'pull-reports');
  } finally {
    await named.close();
  }
  // Discord failing, or not set up, leaves the name empty rather than the id.
  const broken = await setup({
    env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL },
    channelName: async () => {
      throw new Error('Discord down');
    },
  });
  try {
    const r = await broken.call('GET', ['bosses', String(encounterId)]);
    assert.equal(r.body.effectiveChannelName, '');
  } finally {
    await broken.close();
  }
  const none = await setup({ env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL } });
  try {
    const r = await none.call('GET', ['bosses', String(encounterId)]);
    assert.equal(r.body.effectiveChannelName, '');
  } finally {
    await none.close();
  }
});

test("a boss with its own channel doesn't ask Discord for the default's name (#257 N6, N7)", async () => {
  let asked = 0;
  const { call, close } = await setup({
    env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL },
    channelName: (id) => {
      asked += 1;
      // Not async: a throw before any promise is caught too.
      if (id === CHANNEL) throw new Error('sync throw');
      return null;
    },
  });
  try {
    assert.equal((await call('GET', ['bosses', String(encounterId)])).body.effectiveChannelName, '');
    assert.equal(asked, 1);
    await call('PUT', ['bosses', String(encounterId), 'channel'], { channelId: '223456789012345678' });
    const r = await call('GET', ['bosses', String(encounterId)]);
    assert.equal(r.body.channelId, '223456789012345678');
    assert.equal(r.body.effectiveChannelName, '');
    assert.equal(asked, 1);
  } finally {
    await close();
  }
});

test('a slow Discord answer gives up after a few seconds (N11)', async () => {
  const { call, close } = await setup({
    env: { GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: CHANNEL },
    channelName: () => new Promise(() => {}),
  });
  try {
    const started = Date.now();
    const r = await call('GET', ['bosses', String(encounterId)]);
    assert.equal(r.body.effectiveChannelName, '');
    assert.ok(Date.now() - started < 4500);
  } finally {
    await close();
  }
});
