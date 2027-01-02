// The current raid's bosses, in raid order, for the Logs page's boss strip
// (and Top logs). From Warcraft Logs' zone list, refreshed once a day and
// kept in <storage>/pulldesk/season.json so it still works when Warcraft
// Logs is down or not set up (then bosses from our own pulls fill in).
//
//   GUILD_CLOUD_RAID_ZONE   the raid's name on Warcraft Logs (default: the
//                           newest one in RAID_ZONES that has opened)

import fsp from 'node:fs/promises';
import path from 'node:path';
import { writeJsonSafe } from './safe-json.mjs';

const DAY = 24 * 60 * 60 * 1000;
const RETRY = 60 * 60 * 1000; // after a failed refresh

/** Raids and when they open (US reset), oldest first. Blizzard's date for the last one is tentative. */
export const RAID_ZONES = [
  { name: 'The Venomous Abyss', from: 0 },
  { name: 'The Worldcore', from: Date.UTC(2027, 1, 23, 15) },
];

export const raidZoneAt = (at) => RAID_ZONES.filter((z) => z.from <= at).at(-1).name;

// "Worldcore" and "The Worldcore" are the same raid.
export const norm = (value) => String(value || '').toLowerCase().replace(/^\s*the\s+/, '').replace(/[^a-z0-9]/g, '');

/**
 * The season's bosses: the zone's encounters in raid order, then any other
 * boss we have pulls on (newest first), so nothing pulled goes missing.
 * @param {{ id: number, name: string }[] | null} encounters
 * @param {{ encounterId: number, encounterName?: string, createdAt?: number }[]} pulls
 */
export const seasonBosses = (encounters, pulls) => {
  const out = (encounters || [])
    .filter((e) => Number(e?.id) > 0)
    .map((e) => ({ encounterId: Number(e.id), name: String(e.name || e.id), inZone: true }));
  const known = new Set(out.map((b) => b.encounterId));
  const extra = new Map();
  (pulls || []).forEach((p) => {
    const id = Number(p.encounterId);
    if (!id || known.has(id)) return;
    const at = Number(p.createdAt) || 0;
    const seen = extra.get(id);
    if (!seen || at > seen.at) extra.set(id, { encounterId: id, name: p.encounterName || String(id), at });
  });
  [...extra.values()]
    .sort((a, b) => b.at - a.at)
    .forEach(({ encounterId, name }) => out.push({ encounterId, name, inZone: false }));
  return out;
};

export const createSeason = ({ storage, env, wcl, now = Date.now }) => {
  const chosen = String(env.GUILD_CLOUD_RAID_ZONE || '').trim();
  const wanted = () => chosen || raidZoneAt(now());
  const file = path.join(storage, 'pulldesk', 'season.json');
  let memo = null;
  let lastTry = 0;
  let flight = null;

  const read = async () => {
    if (memo) return memo;
    try {
      memo = JSON.parse(await fsp.readFile(file, 'utf8'));
    } catch {
      memo = null;
    }
    return memo;
  };

  const refresh = async () => {
    // The raid that is open, else the newest one before it: Warcraft Logs may
    // not list a new raid, or its bosses, on its first day.
    const names = chosen ? [chosen] : RAID_ZONES.filter((z) => z.from <= now()).map((z) => z.name).reverse();
    const data = await wcl.query('query { worldData { zones { id name encounters { id name } } } }');
    const zones = (data.worldData?.zones || []).filter((z) => z.encounters?.length).sort((a, b) => b.id - a.id);
    const zoneName = names.find((name) => zones.some((z) => norm(z.name) === norm(name)));
    if (!zoneName) throw new Error(`Warcraft Logs has no zone called "${names[0]}" with bosses.`);
    const zone = zones.find((z) => norm(z.name) === norm(zoneName));
    const value = {
      at: now(),
      zoneName,
      zone: { id: zone.id, name: zone.name, encounters: zone.encounters.map((e) => ({ id: e.id, name: e.name })) },
    };
    await writeJsonSafe(file, value);
    memo = value;
    return value;
  };

  /** The raid zone: { id, name, encounters } or null if unknown. */
  const zone = async () => {
    const saved = await read();
    const usable = saved && norm(saved.zoneName) === norm(wanted()) ? saved : null;
    // A new raid opened, and Warcraft Logs doesn't list it yet: the one before stays.
    const before = !usable && !chosen && RAID_ZONES.some((z) => norm(z.name) === norm(saved?.zoneName)) ? saved.zone : null;
    const stale = !usable || now() - usable.at > DAY;
    if (stale && wcl?.configured && now() - lastTry > RETRY) {
      lastTry = now();
      flight ??= refresh()
        .catch((error) => {
          console.warn(`[season] ${error.message}`);
          return null;
        })
        .finally(() => {
          flight = null;
        });
      // First time: wait for it. Later: answer from the saved copy.
      if (!usable) return (await flight)?.zone ?? before;
    }
    return usable?.zone ?? before;
  };

  return { zone };
};
