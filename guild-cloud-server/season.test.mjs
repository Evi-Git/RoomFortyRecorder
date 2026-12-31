import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { createSeason, raidZoneAt, seasonBosses } from './season.mjs';

test('season bosses: zone order, then other pulled bosses newest first', () => {
  const bosses = seasonBosses(
    [
      { id: 3129, name: 'Coiled Altar' },
      { id: 3130, name: "Ula'tek" },
    ],
    [
      { encounterId: 3130, encounterName: "Ula'tek", createdAt: 5 },
      { encounterId: 2900, encounterName: 'Old Boss', createdAt: 1 },
      { encounterId: 3300, encounterName: "Kith'ix", createdAt: 9 },
      { encounterId: 2900, encounterName: 'Old Boss', createdAt: 2 },
    ],
  );
  assert.deepEqual(
    bosses.map((b) => [b.encounterId, b.name, b.inZone]),
    [
      [3129, 'Coiled Altar', true],
      [3130, "Ula'tek", true],
      [3300, "Kith'ix", false],
      [2900, 'Old Boss', false],
    ],
  );
  assert.deepEqual(
    seasonBosses(null, [{ encounterId: 7, encounterName: 'Seven' }]).map((b) => b.encounterId),
    [7],
  );
});

test('season zone: fetched from Warcraft Logs once, then read from disk', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'season-'));
  let queries = 0;
  const wcl = {
    configured: true,
    query: async () => {
      queries += 1;
      return {
        worldData: {
          zones: [
            { id: 40, name: 'The Venomous Abyss', encounters: [{ id: 1, name: 'Old' }] },
            { id: 53, name: 'The Venomous Abyss', encounters: [{ id: 3129, name: 'Coiled Altar' }] },
            { id: 54, name: 'Something Else', encounters: [] },
          ],
        },
      };
    },
  };
  const season = createSeason({ storage, env: {}, wcl });
  const zone = await season.zone();
  assert.equal(zone.id, 53);
  assert.deepEqual(zone.encounters, [{ id: 3129, name: 'Coiled Altar' }]);
  await season.zone();
  assert.equal(queries, 1);

  // A restarted server reads it back without asking again.
  const again = createSeason({ storage, env: {}, wcl });
  assert.equal((await again.zone()).id, 53);
  assert.equal(queries, 1);

  // Without Warcraft Logs set up: null, so pulls fill in.
  const empty = await fsp.mkdtemp(path.join(os.tmpdir(), 'season-'));
  assert.equal(await createSeason({ storage: empty, env: {}, wcl: { configured: false } }).zone(), null);
});

test('season zone: the new raid takes over on its opening day, once Warcraft Logs lists it', async () => {
  const opens = Date.parse('2027-02-23T15:00:00Z');
  const HOUR = 60 * 60 * 1000;
  assert.equal(raidZoneAt(opens - 1), 'The Venomous Abyss');
  assert.equal(raidZoneAt(opens), 'The Worldcore');

  const zones = [{ id: 53, name: 'The Venomous Abyss', encounters: [{ id: 3429, name: 'The Coiled Altar' }] }];
  const wcl = { configured: true, query: async () => ({ worldData: { zones } }) };
  let at = opens - HOUR;
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'season-'));
  const make = (env = {}) => createSeason({ storage, env, wcl, now: () => at });
  const season = make();
  assert.equal((await season.zone()).id, 53);

  // Open, but not on Warcraft Logs yet: the old raid stays, also after a restart.
  at = opens + 2 * HOUR;
  assert.equal((await season.zone()).id, 53);
  assert.equal((await make().zone()).id, 53);
  assert.equal((await season.zone()).id, 53, 'and while it waits to ask again');

  // The name on Warcraft Logs may leave out "The".
  zones.push({ id: 60, name: 'Worldcore', encounters: [{ id: 3540, name: 'Azhemoth' }] });
  at += 2 * HOUR;
  assert.equal((await season.zone()).id, 60);
  assert.equal((await make().zone()).id, 60);

  // A new server on that day takes the raid before, and asks again.
  zones.pop();
  const fresh = await fsp.mkdtemp(path.join(os.tmpdir(), 'season-'));
  const first = createSeason({ storage: fresh, env: {}, wcl, now: () => at });
  assert.equal((await first.zone()).id, 53);
  zones.push({ id: 60, name: 'Worldcore', encounters: [] });
  at += 2 * HOUR;
  assert.equal((await first.zone()).id, 53, 'listed without its bosses is not listed');
  zones[1].encounters = [{ id: 3540, name: 'Azhemoth' }];
  at += 2 * HOUR;
  assert.equal((await first.zone()).id, 60);

  // A name in .env always wins, and never falls back to another raid.
  assert.equal((await make({ GUILD_CLOUD_RAID_ZONE: 'The Venomous Abyss' }).zone()).id, 53);
  const typo = await fsp.mkdtemp(path.join(os.tmpdir(), 'season-'));
  await fsp.cp(storage, typo, { recursive: true });
  assert.equal(await createSeason({ storage: typo, env: { GUILD_CLOUD_RAID_ZONE: 'Nowhere' }, wcl, now: () => at }).zone(), null);
});
