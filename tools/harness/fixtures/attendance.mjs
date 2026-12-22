// A made-up attendance report (GET /attendance) for the Calendar scenes. Never
// real data. `attendanceFixture(nights, opts)` builds an `AttendanceReport`
// for the 20 seeded raiders of scenes.mjs (player ids `pseed0000`…), one
// column per night it is given (the scene's own `sampleNights`), plus one
// unscheduled night, so the nights line up with the seeded calendar config.
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const pid = (i) => `pseed${String(i).padStart(4, '0')}`;

// A small repeatable "random" (no Math.random: screenshots must be stable).
const rand = (n, i) => {
  let x = (n * 7919 + i * 104729 + 12345) >>> 0;
  x = (Math.imul(x ^ (x >>> 15), 2246822519) + 3266489917) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489917) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

// How often each raider turns up (index = seeded raider).
const SHOWS = [0.98, 0.95, 0.9, 0.97, 0.9, 0.92, 0.85, 0.8, 0.95, 0.75, 0.7, 0.9, 0.85, 0.35, 0.8, 0.95, 0.9, 0.85, 0.6, 0.88];

const ENCOUNTERS = [
  { encounterId: 3176, name: 'Imperator Averzian', pulls: 6, kills: 1 },
  { encounterId: 3177, name: 'Vorasius', pulls: 9, kills: 1 },
  { encounterId: 3178, name: 'Fallen-King Salhadaar', pulls: 12, kills: 0 },
];

/**
 * @param {{ id: string|null, date: string, startAt: number, endAt: number, difficultyId: number, cancelled?: boolean }[]} nights
 *   the scheduled nights to report (any order); nights already cancelled in the config come out `cancelled`
 * @param {{ now?: number, noLogsIndex?: number, markedIndex?: number, wclIndex?: number, joinedIndex?: number }} [opts]
 *   indexes are into the past, non-cancelled nights, oldest first; raider 18
 *   signed in for the first time before night `joinedIndex`, raider 19 never
 */
export function attendanceFixture(nights, opts = {}) {
  const now = opts.now ?? Date.now();
  const sorted = [...nights].sort((a, b) => a.startAt - b.startAt);
  const past = sorted.filter((n) => n.startAt <= now && !n.cancelled);
  const noLogs = past[opts.noLogsIndex ?? 1]?.id;
  const marked = past[opts.markedIndex ?? past.length - 2]?.id;
  const wcl = past[opts.wclIndex ?? past.length - 3]?.id;
  const joinedAt = (past[opts.joinedIndex ?? Math.floor(past.length / 2)]?.startAt ?? now) - HOUR;
  const starts = { [pid(18)]: joinedAt, [pid(19)]: null };

  // Moves whoever wasn't in the app yet from `players` to `early`.
  const applyStarts = (night) => {
    if (night.cancelled || night.nightId === null || night.startAt > now) return night;
    for (const [id, start] of Object.entries(starts)) {
      if (start !== null && night.startAt >= start) continue;
      night.early = { ...night.early, [id]: night.players[id]?.pulls ?? 0 };
      delete night.players[id];
    }
    return night;
  };

  const report = sorted.map((n, k) => {
    const base = {
      nightId: n.id,
      date: n.date,
      startAt: n.startAt,
      endAt: n.endAt,
      difficultyId: n.difficultyId,
      cancelled: Boolean(n.cancelled),
      pulls: 0,
      encounters: [],
      wclPulls: 0,
      players: {},
      unmatched: [],
    };
    if (n.cancelled) return base;
    if (n.startAt > now) {
      const players = {};
      for (let i = 0; i < 20; i += 1) {
        const status = rand(k, i) < 0.15 ? 'absent' : 'pending';
        players[pid(i)] = { result: 'upcoming', pulls: 0, status, marked: false };
      }
      return { ...base, players };
    }
    if (n.id === noLogs) {
      const players = {};
      for (let i = 0; i < 20; i += 1) players[pid(i)] = { result: 'unknown', pulls: 0, status: 'pending', marked: false };
      return { ...base, players };
    }
    const pulls = 18 + Math.floor(rand(k, 99) * 14);
    const players = {};
    for (let i = 0; i < 20; i += 1) {
      const r = rand(k, i);
      const show = SHOWS[i] * 0.8;
      if (r < show) {
        players[pid(i)] = {
          result: 'attended',
          pulls: Math.max(1, pulls - Math.floor(rand(k, i + 40) * 8)),
          status: rand(k, i + 70) < 0.12 ? 'late' : 'present',
          marked: false,
        };
      } else if (r < show + 0.1) {
        players[pid(i)] = { result: 'excused', pulls: 0, status: 'absent', marked: false };
      } else if (r < show + 0.14) {
        players[pid(i)] = { result: 'noshow', pulls: 0, status: 'pending', marked: true };
      } else {
        // On the bench, no post out.
        players[pid(i)] = { result: 'attended', pulls: 0, status: 'pending', marked: false };
      }
    }
    // Somebody who has left the roster (their card was removed).
    if (k % 3 !== 1) players.pgone0001 = { result: 'attended', pulls: pulls - 4, status: 'present', marked: false };
    if (n.id === marked) {
      players[pid(13)] = { result: 'attended', pulls: 0, status: 'pending', marked: true };
    }
    const out = { ...base, pulls, encounters: ENCOUNTERS, players };
    if (n.id === wcl) out.wclPulls = Math.round(pulls * 0.6);
    if (k === 2) out.unmatched = [{ name: 'Healbotx', pulls: 14, ambiguous: false }];
    if (k === 4) {
      out.unmatched = [
        { name: 'Ascendclapp', pulls: 9, ambiguous: false },
        { name: 'Livs', pulls: 22, ambiguous: true },
      ];
    }
    return out;
  });

  // One pull session on a Saturday, outside any scheduled night.
  const first = sorted.find((n) => n.startAt <= now && !n.cancelled) ?? sorted[0];
  if (first) {
    const startAt = first.startAt + 4 * DAY + HOUR;
    if (startAt < now) {
      const players = {};
      for (let i = 0; i < 20; i += 1) {
        // Only the people in a pull are listed on an unscheduled night.
        if (i < 6) players[pid(i)] = { result: 'attended', pulls: 7, status: 'pending', marked: false };
      }
      report.push({
        nightId: null,
        date: new Date(startAt - 5 * HOUR).toISOString().slice(0, 10),
        startAt,
        endAt: startAt + 2 * HOUR,
        difficultyId: 15,
        cancelled: false,
        pulls: 7,
        encounters: ENCOUNTERS.slice(0, 1),
        wclPulls: 0,
        players,
        unmatched: [],
      });
    }
  }
  return {
    from: sorted[0]?.startAt ?? now,
    to: now + DAY,
    computedAt: now - 2 * 60_000,
    nights: report.map(applyStarts),
    starts,
  };
}
