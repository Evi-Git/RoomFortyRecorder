// [RoomFortyRecorder] Roster page, Setups: the pure parts (wave 3). Who is
// seated where, what each boss column adds up to (roles, raid buffs, item
// level, warnings) and every change the grid makes, as ops. Tested in
// setups.test.ts.
import {
  buffCoverage,
  roleOfSpec,
  UTILITIES,
  type RaidBuff,
} from '../classData';
import {
  charsOf,
  type CollabOp,
  type Role,
  type RosterData,
  type Seat,
  type SetupBoss,
  type SetupData,
  playersInOrder,
  RAID_SIZE,
  removeSeat,
  SETUP_LIMITS,
  setSeat,
} from '../model';

// ---- Players and characters ------------------------------------------------------

export type Group = 'tank' | 'healer' | 'dps';

/** Melee and ranged both fill a "dps" slot. */
export const groupOf = (role: Role): Group =>
  role === 'tank' ? 'tank' : role === 'healer' ? 'healer' : 'dps';

/** A player's characters that can play (main first, then alts by name). */
export const usableChars = (team: RosterData, pid: string) =>
  charsOf(team, pid).filter(([, c]) => c.status !== 'inactive');

/** Players with at least one character that isn't inactive, in display order. */
export const activePlayerIds = (team: RosterData): string[] =>
  playersInOrder(team)
    .map(([pid]) => pid)
    .filter((pid) => usableChars(team, pid).length > 0);

/** The character a player plays when nothing else is chosen: their main. */
export const defaultCharId = (team: RosterData, pid: string): string | null =>
  usableChars(team, pid)[0]?.[0] ?? null;

/** The role a character plays: its spec's, else its player's. */
export const charRole = (team: RosterData, cid: string): Role => {
  const char = team.chars[cid];
  const fromSpec = char ? roleOfSpec(char.spec) : null;
  return fromSpec ?? team.players[char?.player ?? '']?.role ?? 'ranged';
};

// ---- Seats -----------------------------------------------------------------------

export const EMPTY_SEAT: Seat = { in: false, char: null, lock: null };

export const seatOf = (setup: SetupData, enc: string, pid: string): Seat => {
  const raw = setup.seats?.[enc]?.[pid];
  // The server lets `char` and `lock` be absent: read them as "none".
  return raw
    ? { in: raw.in, char: raw.char ?? null, lock: raw.lock ?? null }
    : EMPTY_SEAT;
};

/**
 * The character that plays this seat: the one chosen when it still belongs to
 * the player and isn't inactive, else the player's main.
 */
export const playedCharId = (
  team: RosterData,
  pid: string,
  seat: Seat,
): string | null => {
  const chosen = seat.char ? team.chars[seat.char] : undefined;
  if (
    seat.char &&
    chosen &&
    chosen.player === pid &&
    chosen.status !== 'inactive'
  )
    return seat.char;
  return defaultCharId(team, pid);
};

/** Boss ids in column order (`order`, then encounter id). */
export const bossIds = (setup: SetupData): string[] =>
  Object.entries(setup.bosses ?? {})
    .sort(([ia, a], [ib, b]) => a.order - b.order || Number(ia) - Number(ib))
    .map(([id]) => id);

/** Bosses that count this week (not switched off). */
export const liveBossIds = (setup: SetupData): string[] =>
  bossIds(setup).filter((id) => !setup.bosses[id].off);

// ---- What a column adds up to -----------------------------------------------------

export type SeatedChar = { class: string; role: Role; ilvl?: number | null };

export type Stats = {
  seated: number;
  tanks: number;
  healers: number;
  melee: number;
  ranged: number;
  covered: RaidBuff[];
  missing: RaidBuff[];
  lust: boolean;
  brez: boolean;
  /** Average item level of the seated characters that have one, or null. */
  ilvl: number | null;
};

const bringsUtility = (id: 'lust' | 'brez', classes: Set<string>) =>
  UTILITIES.find((u) => u.id === id)?.classes.some((c) => classes.has(c)) ??
  false;

export const statsOf = (seated: readonly SeatedChar[]): Stats => {
  const classes = new Set(seated.map((s) => s.class));
  const { covered, missing } = buffCoverage(classes);
  const levels = seated
    .map((s) => s.ilvl)
    .filter((n): n is number => typeof n === 'number' && n > 0);
  return {
    seated: seated.length,
    tanks: seated.filter((s) => s.role === 'tank').length,
    healers: seated.filter((s) => s.role === 'healer').length,
    melee: seated.filter((s) => s.role === 'melee').length,
    ranged: seated.filter((s) => s.role === 'ranged').length,
    covered,
    missing,
    lust: bringsUtility('lust', classes),
    brez: bringsUtility('brez', classes),
    ilvl: levels.length
      ? Math.round((levels.reduce((a, b) => a + b, 0) / levels.length) * 10) /
        10
      : null,
  };
};

/** The characters seated on a boss (one per player who is in). */
export const seatedChars = (
  team: RosterData,
  setup: SetupData,
  enc: string,
  ilvlOf?: (cid: string) => number | null,
): SeatedChar[] =>
  activePlayerIds(team).flatMap((pid) => {
    const seat = seatOf(setup, enc, pid);
    if (!seat.in) return [];
    const cid = playedCharId(team, pid, seat);
    const char = cid ? team.chars[cid] : undefined;
    if (!cid || !char) return [];
    return [
      {
        class: char.class,
        role: charRole(team, cid),
        ilvl: ilvlOf?.(cid) ?? null,
      },
    ];
  });

export const bossStats = (
  team: RosterData,
  setup: SetupData,
  enc: string,
  ilvlOf?: (cid: string) => number | null,
): Stats => statsOf(seatedChars(team, setup, enc, ilvlOf));

/** What a column should look like. */
export type Targets = {
  size: number;
  tanks: number;
  healersMin: number;
  healersMax: number;
};

export const targetsFor = (difficultyId: number): Targets => ({
  size: RAID_SIZE[difficultyId] ?? 20,
  tanks: 2,
  healersMin: 3,
  healersMax: 5,
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Plain-language problems with a column ('' list = looks fine). */
export const warningsOf = (stats: Stats, t: Targets): string[] => {
  if (stats.seated === 0) return ['Nobody is seated yet'];
  const out: string[] = [];
  if (stats.seated < t.size)
    out.push(`${t.size - stats.seated} short of ${t.size}`);
  if (stats.seated > t.size)
    out.push(`${stats.seated - t.size} over ${t.size}`);
  if (stats.tanks !== t.tanks)
    out.push(`${plural(stats.tanks, 'tank')} (wanted ${t.tanks})`);
  if (stats.healers < t.healersMin || stats.healers > t.healersMax)
    out.push(
      `${plural(stats.healers, 'healer')} (wanted ${t.healersMin}-${t.healersMax})`,
    );
  if (stats.missing.length)
    out.push(
      `Missing raid buffs: ${stats.missing.map((b) => b.name).join(', ')}`,
    );
  if (!stats.lust) out.push('No Bloodlust');
  if (!stats.brez) out.push('No battle rez');
  return out;
};

// ---- Ops: seats ---------------------------------------------------------------------

const sameSeat = (a: Seat, b: Seat) =>
  a.in === b.in && a.char === b.char && a.lock === b.lock;

/**
 * Set one seat to `next`. An empty seat (out, no character, no lock) is
 * removed instead; no change makes no op.
 */
export const seatOps = (
  setup: SetupData,
  enc: string,
  pid: string,
  next: Seat,
): CollabOp[] => {
  const had = setup.seats?.[enc]?.[pid];
  const empty = !next.in && next.char === null && next.lock === null;
  if (empty) return had ? removeSeat(Number(enc), pid) : [];
  if (had && sameSeat(had, next)) return [];
  return setSeat(Number(enc), pid, next);
};

/** Click a cell: in <-> out. A pin on it is dropped (the click was deliberate). */
export const toggleCellOps = (
  setup: SetupData,
  enc: string,
  pid: string,
): CollabOp[] => {
  const seat = seatOf(setup, enc, pid);
  return seatOps(setup, enc, pid, { ...seat, in: !seat.in, lock: null });
};

/** Pin a cell in or out (null unpins). */
export const pinOps = (
  setup: SetupData,
  enc: string,
  pid: string,
  lock: 'in' | 'out' | null,
): CollabOp[] => {
  const seat = seatOf(setup, enc, pid);
  return seatOps(setup, enc, pid, {
    ...seat,
    in: lock === null ? seat.in : lock === 'in',
    lock,
  });
};

/** Choose the character a player plays on one boss (null = their main). */
export const charOps = (
  setup: SetupData,
  enc: string,
  pid: string,
  cid: string | null,
): CollabOp[] =>
  seatOps(setup, enc, pid, { ...seatOf(setup, enc, pid), char: cid });

/** Pinned cells keep their place when a bulk toggle runs. */
const free = (setup: SetupData, enc: string, pid: string) =>
  seatOf(setup, enc, pid).lock === null;

/**
 * Click a player's name: in on every boss, or out on every boss when they
 * are already in on all of them. Pinned cells and bosses that are off stay.
 */
export const togglePlayerOps = (setup: SetupData, pid: string): CollabOp[] => {
  const bosses = liveBossIds(setup).filter((enc) => free(setup, enc, pid));
  const allIn = bosses.every((enc) => seatOf(setup, enc, pid).in);
  return bosses.flatMap((enc) =>
    seatOps(setup, enc, pid, {
      ...seatOf(setup, enc, pid),
      in: !allIn,
    }),
  );
};

/** Click the area under a boss: everyone in, or everyone out when all are in. */
export const toggleBossOps = (
  team: RosterData,
  setup: SetupData,
  enc: string,
): CollabOp[] => {
  const players = activePlayerIds(team).filter((pid) => free(setup, enc, pid));
  const allIn = players.every((pid) => seatOf(setup, enc, pid).in);
  return players.flatMap((pid) =>
    seatOps(setup, enc, pid, { ...seatOf(setup, enc, pid), in: !allIn }),
  );
};

/** A player's character on every boss (null = their main). */
export const charAllOps = (
  setup: SetupData,
  pid: string,
  cid: string | null,
): CollabOp[] => bossIds(setup).flatMap((enc) => charOps(setup, enc, pid, cid));

/** Lock comp: everyone seated is pinned in, everyone else pinned out. */
export const lockCompOps = (team: RosterData, setup: SetupData): CollabOp[] =>
  liveBossIds(setup).flatMap((enc) =>
    activePlayerIds(team).flatMap((pid) => {
      const seat = seatOf(setup, enc, pid);
      return seatOps(setup, enc, pid, {
        ...seat,
        lock: seat.in ? 'in' : 'out',
      });
    }),
  );

/** Drop every pin. */
export const unlockAllOps = (setup: SetupData): CollabOp[] =>
  bossIds(setup).flatMap((enc) =>
    Object.entries(setup.seats?.[enc] ?? {})
      .filter(([, seat]) => seat.lock !== null)
      .flatMap(([pid, seat]) =>
        seatOps(setup, enc, pid, { ...seat, lock: null }),
      ),
  );

/** Is every player on every live boss pinned (then Lock comp offers Unlock)? */
export const allLocked = (team: RosterData, setup: SetupData): boolean => {
  const bosses = liveBossIds(setup);
  const players = activePlayerIds(team);
  return (
    bosses.length > 0 &&
    players.length > 0 &&
    bosses.every((enc) =>
      players.every((pid) => seatOf(setup, enc, pid).lock !== null),
    )
  );
};

export const anyLocked = (setup: SetupData): boolean =>
  Object.values(setup.seats ?? {}).some((seats) =>
    Object.values(seats).some((s) => s.lock !== null),
  );

/** Clear every seat (the bosses stay). */
export const clearSeatsOps = (setup: SetupData): CollabOp[] =>
  Object.keys(setup.seats ?? {}).map(
    (enc): CollabOp => ({ op: 'del', path: ['seats', enc] }),
  );

// ---- Ops: bosses ----------------------------------------------------------------------

export const addBossOps = (
  setup: SetupData,
  encounterId: number,
  name: string,
): CollabOp[] => {
  const order =
    Math.max(0, ...Object.values(setup.bosses ?? {}).map((b) => b.order)) + 1;
  return [
    {
      op: 'set',
      path: ['bosses', String(encounterId)],
      value: { name: name.slice(0, 60), order, off: false } satisfies SetupBoss,
    },
  ];
};

export const removeBossOps = (enc: string): CollabOp[] => [
  { op: 'del', path: ['seats', enc] },
  { op: 'del', path: ['bosses', enc] },
];

export const setBossOffOps = (enc: string, off: boolean): CollabOp[] => [
  { op: 'set', path: ['bosses', enc, 'off'], value: off },
];

/** Room for another boss column? */
export const canAddBoss = (setup: SetupData) =>
  Object.keys(setup.bosses ?? {}).length < SETUP_LIMITS.bosses;

// ---- Starting a week --------------------------------------------------------------------

export type StartBoss = { encounterId: number; name: string };

/**
 * A new week: the chosen bosses (in the order given) and, when the team has
 * no more mains than the raid holds, every main seated in on every boss
 * (otherwise nobody: run AutoComp).
 */
export const startOps = (
  team: RosterData,
  bosses: readonly StartBoss[],
  raidSize: number,
): CollabOp[] => {
  const picked = bosses.slice(0, SETUP_LIMITS.bosses);
  const withMain = activePlayerIds(team).filter((pid) =>
    usableChars(team, pid).some(([, c]) => c.status === 'main'),
  );
  const seatAll = withMain.length > 0 && withMain.length <= raidSize;
  const ops: CollabOp[] = picked.map((b, i) => ({
    op: 'set',
    path: ['bosses', String(b.encounterId)],
    value: { name: b.name.slice(0, 60), order: i + 1, off: false },
  }));
  if (seatAll) {
    // One op per boss (a whole seat map), so undo is one `del` per boss and
    // leaves no empty seat map behind.
    picked.forEach((b) => {
      const value: Record<string, Seat> = {};
      withMain.forEach((pid) => {
        value[pid] = { in: true, char: null, lock: null };
      });
      ops.push({ op: 'set', path: ['seats', String(b.encounterId)], value });
    });
  }
  return ops;
};

/**
 * Copy an earlier week into this one: its bosses (none off) and seats with
 * the pins dropped, for players still on the team. What this week holds
 * already is replaced.
 */
export const carryOps = (
  team: RosterData,
  from: SetupData,
  to: SetupData,
): CollabOp[] => {
  const ops: CollabOp[] = [
    ...Object.keys(to.seats ?? {}).map(
      (enc): CollabOp => ({ op: 'del', path: ['seats', enc] }),
    ),
    ...Object.keys(to.bosses ?? {})
      .filter((enc) => !Object.hasOwn(from.bosses ?? {}, enc))
      .map((enc): CollabOp => ({ op: 'del', path: ['bosses', enc] })),
  ];
  Object.entries(from.bosses ?? {}).forEach(([enc, boss]) => {
    ops.push({
      op: 'set',
      path: ['bosses', enc],
      value: { name: boss.name, order: boss.order, off: false },
    });
  });
  Object.entries(from.seats ?? {}).forEach(([enc, seats]) => {
    if (!Object.hasOwn(from.bosses ?? {}, enc)) return;
    const value: Record<string, Seat> = {};
    Object.entries(seats).forEach(([pid, seat]) => {
      if (!Object.hasOwn(team.players, pid)) return;
      const char =
        seat.char && team.chars[seat.char]?.player === pid ? seat.char : null;
      if (!seat.in && char === null) return;
      value[pid] = { in: seat.in, char, lock: null };
    });
    if (Object.keys(value).length > 0) {
      ops.push({ op: 'set', path: ['seats', enc], value });
    }
  });
  return ops;
};

// ---- Weeks -------------------------------------------------------------------------------

const DAY = 86400000;

/** `week` ('yyyy-mm-dd') moved by `n` raid weeks. */
export const addWeeks = (week: string, n: number): string =>
  new Date(Date.parse(`${week}T00:00:00Z`) + n * 7 * DAY)
    .toISOString()
    .slice(0, 10);

/** Weeks the server accepts ahead of the current one. */
export const WEEKS_AHEAD = 4;

/** Raid weeks to offer, newest first: `ahead` weeks ahead down to `back` back. */
export const weekChoices = (
  current: string,
  back = 12,
  ahead = WEEKS_AHEAD,
): string[] =>
  Array.from({ length: back + ahead + 1 }, (_, i) =>
    addWeeks(current, ahead - i),
  );

// ---- Per-player summary --------------------------------------------------------------------

/** Bosses a player is in this week, of the bosses that count. */
export const bossesIn = (
  setup: SetupData,
  pid: string,
): { in: number; of: number } => {
  const live = liveBossIds(setup);
  return {
    in: live.filter((enc) => seatOf(setup, enc, pid).in).length,
    of: live.length,
  };
};
