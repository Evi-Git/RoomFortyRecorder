// [RoomFortyRecorder] Our own sims: the texts and rules the app needs. No React.
import { dateTime, timeOfDay } from '../../clock';
import { roleOfSpec } from '../../roster/classData';
import type { RosterData } from '../../roster/model';
import type { LootTableRaid, SimQueueAnswer, SimRecord } from '../model';

export type SimsByCid = Record<string, Record<string, SimRecord>>;
export type SimQueue = Extract<SimQueueAnswer, { available: true }>;

export const UNREACHABLE_NOTE =
  "Couldn't ask the server about our sims. Trying again.";

const SOURCE_LABELS: Record<string, string> = {
  raidbots: 'Raidbots',
  qelive: 'QE Live',
  simc: 'Our sim',
};
/** A source this app doesn't know yet is just a "Sim". */
export const simSourceLabel = (source: string) =>
  SOURCE_LABELS[source] ?? 'Sim';

export const OMNIUM_NOTE = 'Leaves out the Omnium talents.';

/** The tooltip of a sim we ran: when, with what, and what it left out. */
export const ownSimTitle = (sim: SimRecord) =>
  [
    `Simmed ${dateTime(sim.simmedAt)} with SimulationCraft${sim.simcVersion ? ` ${sim.simcVersion}` : ''}.`,
    OMNIUM_NOTE,
    ...(sim.warnings ?? []),
  ].join('\n');

/** The raid's mains, as the server picks them. */
export const raidMains = (team: RosterData) =>
  Object.entries(team.chars ?? {})
    .filter(([, c]) => c.status === 'main' && team.players?.[c.player])
    .map(([cid, c]) => ({ cid, spec: c.spec }));

/** Who has a pasted Mythic sim that ours would replace (spec 0: any spec). */
export const pastedSims = (
  sims: SimsByCid,
  chars: { cid: string; spec: number }[],
): SimRecord[] =>
  chars
    // Healers are never simmed, so nothing of theirs is replaced.
    .filter(({ spec }) => !isHealer(spec))
    .flatMap(({ cid, spec }) =>
      Object.values(sims[cid] ?? {})
        .filter(
          (s) =>
            s.content === 'raid-myth' &&
            s.targets === 'st' &&
            s.source !== 'simc' &&
            (!spec || s.specId === spec),
        )
        .sort((a, b) => b.simmedAt - a.simmedAt)
        .slice(0, 1),
    );

/** What runs and how many wait, or null when the queue is empty. */
export const queueLine = (
  queue: SimQueue,
  nameOf: (cid: string) => string,
): string | null => {
  const { running } = queue;
  const parts: string[] = [];
  if (running) {
    const stage = running.stage
      ? `, ${running.stage} of ${running.stages}`
      : '';
    parts.push(`Simming ${nameOf(running.cid)}${stage}`);
  }
  if (queue.queue.length) parts.push(`${queue.queue.length} waiting`);
  return parts.length ? parts.join(' · ') : null;
};

/**
 * The server's reason, with when sims go on. A server that names the `kind`
 * of block gets the time for raid nights only.
 */
export const blockedLine = (blocked: SimQueue['blocked']) => {
  if (!blocked) return null;
  const timed = blocked.until !== null && (blocked.kind ?? 'raid') === 'raid';
  return timed
    ? `${blocked.why} (from ${timeOfDay(blocked.until as number)})`
    : blocked.why;
};

/** As the server says it (simc-items.mjs). */
export const HEALER_NOTE = 'Healers use QE Live. Paste a QE Live link.';

export const isHealer = (spec: number) => roleOfSpec(spec) === 'healer';

/** Everyone left out, one line per reason. */
export const notSimmed = (
  people: { cid: string; message: string }[],
  nameOf: (cid: string) => string,
) => {
  const why = new Map(people.map((p) => [p.cid, p.message]));
  const byReason = new Map<string, string[]>();
  why.forEach((message, cid) =>
    byReason.set(message, [...(byReason.get(message) ?? []), cid]),
  );
  return [...byReason].map(([message, cids]) => ({
    message,
    cids,
    names: cids.map(nameOf).join(', '),
  }));
};

/**
 * Each boss's Mythic item level from the newest pasted Raidbots sims, which
 * the server uses where Loot settings has none (simc-queue.mjs simContent).
 */
export const pastedBossLevels = (
  sims: SimsByCid,
  raids: LootTableRaid[],
  isOld: (simmedAt: number) => boolean,
): Record<number, number> => {
  const raidIds = new Set(raids.map((r) => r.id));
  const levels: Record<number, number> = {};
  Object.values(sims)
    .flatMap((charSims) => Object.values(charSims))
    .filter(
      (r) =>
        r.source === 'raidbots' &&
        r.content === 'raid-myth' &&
        !isOld(r.simmedAt),
    )
    .sort((a, b) => b.simmedAt - a.simmedAt)
    .forEach((record) => {
      const seen = new Map<number, Map<number, number>>();
      Object.values(record.items ?? {}).forEach((item) => {
        const boss = item.journalEncounterId;
        if (boss === null || levels[boss] || !item.ilvl) return;
        if (item.instanceId === null || !raidIds.has(item.instanceId)) return;
        const counts = seen.get(boss) ?? new Map<number, number>();
        counts.set(item.ilvl, (counts.get(item.ilvl) ?? 0) + 1);
        seen.set(boss, counts);
      });
      seen.forEach((counts, boss) => {
        [levels[boss]] = [...counts].sort(
          (a, b) => b[1] - a[1] || b[0] - a[0],
        )[0];
      });
    });
  return levels;
};
