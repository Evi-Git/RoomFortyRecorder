// [RoomFortyRecorder] Roster page, Setups: AutoComp (wave 3). Fills every boss
// column from the active roster. Pure and deterministic for a given seed.
//
// Rules, in order: pins are kept (pinned in = seated, pinned out = never);
// role targets per boss; each player plays their main and their main role
// when they can; every raid buff, Bloodlust and battle rez the pool can
// cover is covered; bench time is spread evenly (whoever has sat out most
// plays first, so a fixed tank/healer core that exactly fills its slots
// never sits); with "Keep current seats" the seats already there stay.
import { RAID_BUFFS, UTILITIES } from '../classData';
import type { CollabOp, Role, RosterData, SetupData } from '../model';
import {
  activePlayerIds,
  charRole,
  defaultCharId,
  groupOf,
  type Group,
  seatOf,
  seatOps,
  liveBossIds,
  statsOf,
  usableChars,
  type SeatedChar,
} from './setupModel';

export type AutoOptions = {
  raidSize: number;
  tanks: number;
  healers: number;
  keepCurrent: boolean;
  seed: number;
  /** Tanks and healers for single bosses (boss id); the rest use the defaults above. */
  perBoss?: Record<string, { tanks?: number; healers?: number }>;
};

export type AutoSeat = { in: boolean; char: string | null };

export type AutoResult = {
  /** Boss id -> player id -> seat, for every active player on every live boss. */
  seats: Record<string, Record<string, AutoSeat>>;
  /** Boss ids, in column order. */
  bosses: string[];
  /** 0-100 per boss. */
  scores: Record<string, number>;
  counts: Record<
    string,
    { seated: number; tanks: number; healers: number; dps: number }
  >;
  /** Plain sentences, each naming its boss when it is about one. */
  warnings: string[];
  /** Player id -> bosses they sit out. */
  benched: Record<string, number>;
};

export const DEFAULT_AUTO: Omit<AutoOptions, 'seed'> = {
  raidSize: 20,
  tanks: 2,
  healers: 4,
  keepCurrent: true,
};

/** A small seeded generator (mulberry32). */
const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type Ch = { cid: string; class: string; group: Group; role: Role };
type Cand = {
  pid: string;
  /** Random tie-break, fixed for the run. */
  rank: number;
  chars: Ch[];
  def: Ch;
};

/** What a boss column needs covered: raid buffs, Bloodlust, battle rez. */
const NEEDS: { id: string; name: string; classes: readonly string[] }[] = [
  ...RAID_BUFFS.map((b) => ({ id: b.id, name: b.name, classes: b.classes })),
  ...UTILITIES.filter((u) => u.id === 'lust' || u.id === 'brez').map((u) => ({
    id: u.id,
    name: u.name,
    classes: u.classes,
  })),
];

const covers = (chars: readonly Ch[]) => {
  const classes = new Set(chars.map((c) => c.class));
  return new Set(
    NEEDS.filter((n) => n.classes.some((c) => classes.has(c))).map((n) => n.id),
  );
};

const scoreOf = (
  s: { seated: number; tanks: number; healers: number },
  o: AutoOptions,
  missingCoverable: number,
  missingUtility: number,
  size: number,
) => {
  let score = 100;
  score -= Math.min(30, Math.abs(s.tanks - o.tanks) * 15);
  score -= Math.min(24, Math.abs(s.healers - o.healers) * 8);
  score -= Math.min(30, Math.abs(size - s.seated) * 3);
  score -= missingCoverable * 5;
  score -= missingUtility * 5;
  return Math.max(0, Math.min(100, Math.round(score)));
};

export const autoComp = (
  team: RosterData,
  setup: SetupData,
  options: AutoOptions,
): AutoResult => {
  const random = rng(options.seed);
  const pids = activePlayerIds(team);
  const cands: Cand[] = pids.map((pid) => {
    const chars: Ch[] = usableChars(team, pid).map(([cid, c]) => {
      const role = charRole(team, cid);
      return { cid, class: c.class, group: groupOf(role), role };
    });
    const defId = defaultCharId(team, pid);
    return {
      pid,
      rank: random(),
      chars,
      def: chars.find((c) => c.cid === defId) ?? chars[0],
    };
  });
  const bosses = liveBossIds(setup);
  const size = Math.max(1, options.raidSize);

  // Bench so far. Pinned-out bosses count from the start, so the rest of the
  // team shares the bench around them.
  const bench = new Map<string, number>(
    cands.map((c) => [
      c.pid,
      bosses.filter((enc) => seatOf(setup, enc, c.pid).lock === 'out').length,
    ]),
  );
  const benchOf = (pid: string) => bench.get(pid) ?? 0;
  /** Sat out most first, then the run's random order. */
  const byNeed = (a: Cand, b: Cand) =>
    benchOf(b.pid) - benchOf(a.pid) || a.rank - b.rank;

  const result: AutoResult = {
    seats: {},
    bosses,
    scores: {},
    counts: {},
    warnings: [],
    benched: {},
  };

  const coverablePool = new Set<string>();
  NEEDS.forEach((n) => {
    if (cands.some((c) => c.chars.some((ch) => n.classes.includes(ch.class))))
      coverablePool.add(n.id);
  });
  NEEDS.filter((n) => !coverablePool.has(n.id)).forEach((n) =>
    result.warnings.push(`Nobody on the team brings ${n.name}`),
  );

  bosses.forEach((enc) => {
    const name = setup.bosses[enc]?.name ?? `Boss ${enc}`;
    const wantTanks = Math.max(
      0,
      options.perBoss?.[enc]?.tanks ?? options.tanks,
    );
    const wantHealers = Math.max(
      0,
      options.perBoss?.[enc]?.healers ?? options.healers,
    );
    const quota: Record<Group, number> = {
      tank: wantTanks,
      healer: wantHealers,
      dps: Math.max(0, size - wantTanks - wantHealers),
    };
    const seatFor = (c: Cand) => seatOf(setup, enc, c.pid);
    const out = (c: Cand) => seatFor(c).lock === 'out';
    // What this boss can still cover: only players not pinned out on it.
    const coverable = new Set<string>();
    NEEDS.forEach((n) => {
      if (
        cands.some(
          (c) => !out(c) && c.chars.some((ch) => n.classes.includes(ch.class)),
        )
      )
        coverable.add(n.id);
    });
    const chosen = new Map<string, Ch>();
    const chars = () => [...chosen.values()];
    const inGroup = (g: Group) => chars().filter((c) => c.group === g).length;

    /** The character to play in `group` (any group when null). */
    const charFor = (c: Cand, group: Group | null): Ch | null => {
      const wanted = seatFor(c).char;
      const explicit = wanted ? c.chars.find((ch) => ch.cid === wanted) : null;
      if (explicit && (group === null || explicit.group === group))
        return explicit;
      if (group === null) return c.def;
      if (c.def.group === group) return c.def;
      return c.chars.find((ch) => ch.group === group) ?? null;
    };

    // 1. Pinned in.
    cands.forEach((c) => {
      if (seatFor(c).lock === 'in') {
        const ch = charFor(c, null);
        if (ch) chosen.set(c.pid, ch);
      }
    });

    // 2. Keep what is seated (not pinned), up to each role's room.
    if (options.keepCurrent) {
      (['tank', 'healer', 'dps'] as Group[]).forEach((g) => {
        const keep = cands
          .filter((c) => !chosen.has(c.pid) && !out(c) && seatFor(c).in)
          .map((c) => ({ c, ch: charFor(c, null) }))
          .filter((k): k is { c: Cand; ch: Ch } => k.ch?.group === g)
          // The ones who have played most give up the seat first.
          .sort((a, b) => byNeed(a.c, b.c));
        let room = quota[g] - inGroup(g);
        keep.forEach((k) => {
          if (room > 0 && chosen.size < size) {
            chosen.set(k.c.pid, k.ch);
            room -= 1;
          }
        });
      });
    }

    // 3. Fill each role: mains in their role first, then alts.
    (['tank', 'healer', 'dps'] as Group[]).forEach((g) => {
      const pool = cands
        .filter((c) => !chosen.has(c.pid) && !out(c))
        .filter((c) => c.chars.some((ch) => ch.group === g))
        .sort(
          (a, b) =>
            Number(a.def.group !== g) - Number(b.def.group !== g) ||
            byNeed(a, b),
        );
      while (inGroup(g) < quota[g] && chosen.size < size && pool.length) {
        const c = pool.shift() as Cand;
        const ch = charFor(c, g);
        if (ch) chosen.set(c.pid, ch);
      }
    });

    // 4. Short of the raid size: anyone left, whoever has sat out most.
    cands
      .filter((c) => !chosen.has(c.pid) && !out(c))
      .sort(byNeed)
      .forEach((c) => {
        if (chosen.size >= size) return;
        const ch = charFor(c, null);
        if (ch) chosen.set(c.pid, ch);
      });

    // 4b. A role still under its target while another is over: a seated,
    // unpinned player who has an alt in the short role switches to it. This
    // beats "keep current seats" and "main first": role targets come first.
    (['tank', 'healer', 'dps'] as Group[]).forEach((g) => {
      while (inGroup(g) < quota[g]) {
        const donor = cands
          .filter((c) => {
            const cur = chosen.get(c.pid);
            return (
              cur &&
              seatFor(c).lock !== 'in' &&
              cur.group !== g &&
              // A seated DPS may flex to a short tank or healer slot even
              // when DPS is not over its quota (fewer than raidSize available).
              (inGroup(cur.group) > quota[cur.group] ||
                (cur.group === 'dps' && inGroup('dps') > 0)) &&
              c.chars.some((ch) => ch.group === g)
            );
          })
          .sort((a, b) => byNeed(b, a))[0];
        if (!donor) break;
        chosen.set(donor.pid, charFor(donor, g) as Ch);
      }
    });

    const count = (list: readonly Ch[], g: Group) =>
      list.filter((c) => c.group === g).length;
    /** Neither the tank nor the healer shortfall gets worse on its own. */
    const rolesNoWorse = (after: readonly Ch[], before: readonly Ch[]) =>
      Math.abs(count(after, 'tank') - wantTanks) <=
        Math.abs(count(before, 'tank') - wantTanks) &&
      Math.abs(count(after, 'healer') - wantHealers) <=
        Math.abs(count(before, 'healer') - wantHealers);

    // 5. Cover what the team can cover: swap in a benched player, or switch a
    // seated player to an alt, as long as the role targets don't get worse.
    for (let round = 0; round < NEEDS.length * 2; round += 1) {
      const have = covers(chars());
      const want = NEEDS.filter((n) => coverable.has(n.id) && !have.has(n.id));
      if (!want.length) break;
      let swapped = false;
      for (const need of want) {
        const providers = cands
          .filter((c) => !chosen.has(c.pid) && !out(c))
          .sort(byNeed);
        for (const p of providers) {
          const options2 = p.chars.filter((ch) =>
            need.classes.includes(ch.class),
          );
          let done = false;
          for (const pch of options2) {
            // The victim: same role, not pinned, whose leaving uncovers nothing.
            const victims = cands
              .filter(
                (c) =>
                  chosen.has(c.pid) &&
                  seatFor(c).lock !== 'in' &&
                  chosen.get(c.pid)?.group === pch.group,
              )
              .sort((a, b) => byNeed(b, a));
            const victim = victims.find((v) => {
              const after = [
                ...[...chosen.entries()]
                  .filter(([pid]) => pid !== v.pid)
                  .map(([, ch]) => ch),
                pch,
              ];
              const keeps = covers(after);
              return (
                keeps.has(need.id) && [...have].every((id) => keeps.has(id))
              );
            });
            if (victim) {
              chosen.delete(victim.pid);
              chosen.set(p.pid, pch);
              swapped = true;
              done = true;
              break;
            }
          }
          if (done) break;
        }
        if (!swapped) {
          const before = chars();
          for (const c of cands) {
            const cur = chosen.get(c.pid);
            if (!cur || seatFor(c).lock === 'in') continue;
            const alt = c.chars.find((ch) => {
              if (ch.cid === cur.cid || !need.classes.includes(ch.class))
                return false;
              const after = chars()
                .filter((x) => x !== cur)
                .concat(ch);
              const keeps = covers(after);
              return (
                keeps.has(need.id) &&
                [...have].every((id) => keeps.has(id)) &&
                rolesNoWorse(after, before)
              );
            });
            if (alt) {
              chosen.set(c.pid, alt);
              swapped = true;
              break;
            }
          }
        }
        if (swapped) break;
      }
      if (!swapped) break;
    }

    // Record the column.
    const seats: Record<string, AutoSeat> = {};
    cands.forEach((c) => {
      const ch = chosen.get(c.pid);
      const existing = seatFor(c).char;
      if (ch) {
        seats[c.pid] = { in: true, char: ch.cid === c.def.cid ? null : ch.cid };
      } else {
        seats[c.pid] = { in: false, char: existing };
        if (!out(c)) bench.set(c.pid, benchOf(c.pid) + 1);
      }
    });
    result.seats[enc] = seats;

    const seated: SeatedChar[] = chars().map((ch) => ({
      class: ch.class,
      role: ch.role,
    }));
    const stats = statsOf(seated);
    const dps = stats.melee + stats.ranged;
    result.counts[enc] = {
      seated: stats.seated,
      tanks: stats.tanks,
      healers: stats.healers,
      dps,
    };
    const have = covers(chars());
    const lacking = NEEDS.filter((n) => coverable.has(n.id) && !have.has(n.id));
    const missingCoverable = lacking.filter(
      (n) => n.id !== 'lust' && n.id !== 'brez',
    ).length;
    const missingUtility = (['lust', 'brez'] as const).filter(
      (id) => coverable.has(id) && !have.has(id),
    ).length;
    const available = cands.filter((c) => !out(c));
    result.scores[enc] = scoreOf(
      stats,
      { ...options, tanks: wantTanks, healers: wantHealers },
      missingCoverable,
      missingUtility,
      Math.min(size, available.length),
    );

    const tanksAvail = available.filter((c) =>
      c.chars.some((ch) => ch.group === 'tank'),
    ).length;
    const healsAvail = available.filter((c) =>
      c.chars.some((ch) => ch.group === 'healer'),
    ).length;
    if (stats.tanks < wantTanks)
      result.warnings.push(
        `${name}: ${stats.tanks} tank${stats.tanks === 1 ? '' : 's'} ${tanksAvail <= stats.tanks ? 'available' : 'seated'}, wanted ${wantTanks}`,
      );
    if (stats.healers < wantHealers)
      result.warnings.push(
        `${name}: ${stats.healers} healer${stats.healers === 1 ? '' : 's'} ${healsAvail <= stats.healers ? 'available' : 'seated'}, wanted ${wantHealers}`,
      );
    if (stats.seated < size) {
      const pinned = cands
        .filter(out)
        .map((c) => team.players[c.pid]?.name ?? c.pid);
      const cause = pinned.length
        ? ` (${pinned.slice(0, 3).join(', ')}${pinned.length > 3 ? ` and ${pinned.length - 3} more` : ''} ${pinned.length === 1 ? 'is' : 'are'} pinned out)`
        : '';
      result.warnings.push(
        `${name}: ${size - stats.seated} short of ${size}${cause}`,
      );
    }
    if (lacking.length)
      result.warnings.push(
        `${name}: missing ${lacking.map((n) => n.name).join(', ')} (no swap keeps the role targets)`,
      );
  });

  cands.forEach((c) => {
    result.benched[c.pid] = bosses.filter(
      (enc) => !result.seats[enc]?.[c.pid]?.in,
    ).length;
  });
  return result;
};

/** Seats the suggestion changes: boss id -> player ids. */
export const changedSeats = (
  team: RosterData,
  setup: SetupData,
  result: AutoResult,
): Record<string, Set<string>> => {
  const out: Record<string, Set<string>> = {};
  result.bosses.forEach((enc) => {
    out[enc] = new Set(
      Object.entries(result.seats[enc] ?? {})
        .filter(([pid, s]) => {
          const had = seatOf(setup, enc, pid);
          return had.in !== s.in || (s.in && had.char !== s.char);
        })
        .map(([pid]) => pid),
    );
  });
  void team;
  return out;
};

/** The ops that make the setup what the suggestion says (pins stay). */
export const applyOps = (setup: SetupData, result: AutoResult): CollabOp[] =>
  result.bosses.flatMap((enc) =>
    Object.entries(result.seats[enc] ?? {}).flatMap(([pid, s]) =>
      seatOps(setup, enc, pid, {
        in: s.in,
        char: s.char,
        lock: seatOf(setup, enc, pid).lock,
      }),
    ),
  );
