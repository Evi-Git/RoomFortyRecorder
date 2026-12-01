import fs from 'fs';
import path from 'path';
import { StoreBuilder } from '../../renderer/logs/store';
import { enemyInfo } from '../../renderer/logs/query';
import {
  bossCasts,
  enemyCasts,
  ourPhases,
} from '../../renderer/toplogs/timeline';
import type { Track } from '../../renderer/toplogs/trial';

/**
 * [RoomFortyRecorder] The guild server builds boss timelines for cooldown
 * plans with its own port of this app's rules
 * (guild-cloud-server/boss-timeline-extract.mjs). The numbers below are what
 * the app's bossCasts / ourPhases / enemyInfo give on two real logs, and the
 * server test (boss-timeline.test.mjs) holds the same ones: if either side
 * drifts, one of the two fails. Change both together.
 */

const store = (name: string) => {
  const lines = fs
    .readFileSync(
      path.join(__dirname, '../../../tests/logs/retail', name),
      'utf8',
    )
    .split('\n');
  const b = new StoreBuilder();
  lines.forEach((l) => b.feed(l));
  return b.finish({
    id: 'x',
    label: 'x',
    encounterId: 0,
    difficultyId: 15,
    startedAt: 0,
    result: 'kill',
  });
};

/** A made-up reference kill: where Warcraft Logs says each phase began. */
const REFERENCE = {
  phases: [
    [0, 1],
    [120, 2],
    [220, 3],
  ],
  phaseNames: { '1': 'Stage One', '2': 'Stage Two', '3': 'Stage Three' },
  duration: 330,
  enemy: [
    [118, 1285847],
    [121, 1288624],
    [221, 1304028],
  ],
} as unknown as Track;

test('kithix_calibration: the app finds no boss casts', () => {
  const p = store('kithix_calibration.txt');
  expect([...enemyInfo(p).bosses]).toEqual([267861]);
  expect(bossCasts(p)).toEqual([]);
});

test('coiled_altar_boss_hp: the boss casts the server must match', () => {
  const p = store('coiled_altar_boss_hp.txt');
  expect([...enemyInfo(p).bosses].sort()).toEqual([257911, 259854]);
  const casts = bossCasts(p);
  expect(casts).toHaveLength(88);
  expect(casts.slice(0, 6).map((c) => [c.t, c.spellId])).toEqual([
    [0, 1282487],
    [2, 1299960],
    [9.4, 1283290],
    [11.5, 1283290],
    [13.2, 1283290],
    [14, 1283832],
  ]);
  expect(casts.slice(-3).map((c) => [c.t, c.spellId])).toEqual([
    [315, 1299960],
    [319.7, 1286918],
    [320, 1307184],
  ]);
  const sum = casts.reduce((n, c) => n + c.spellId + Math.round(c.t * 10), 0);
  expect(sum).toBe(114466306);
  expect(p.duration).toBeCloseTo(323.657, 3);
});

test('coiled_altar_boss_hp: phase starts found from a reference kill', () => {
  const p = store('coiled_altar_boss_hp.txt');
  const phases = ourPhases(REFERENCE, enemyCasts(p), p.duration);
  expect(phases.map((x) => [x.name, x.from])).toEqual([
    ['Stage One', 0],
    ['Stage Two', 125.6],
    ['Stage Three', 223.2],
  ]);
});
