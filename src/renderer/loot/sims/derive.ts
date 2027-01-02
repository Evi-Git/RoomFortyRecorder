// [RoomFortyRecorder] Our own sims: the texts and rules the app needs. No React.
import { dateTime, timeOfDay } from '../../clock';
import { roleOfSpec } from '../../roster/classData';
import type { RosterData } from '../../roster/model';
import type {
  LootContent,
  LootTableRaid,
  SimContent,
  SimQueueAnswer,
  SimRecord,
  SimStartAnswer,
  SimTargets,
} from '../model';

export type SimsByCid = Record<string, Record<string, SimRecord>>;
export type SimQueue = Extract<SimQueueAnswer, { available: true }>;

/** What to sim. */
export type SimPick = { content: SimContent; targets: SimTargets };
export const MYTHIC_ST: SimPick = { content: 'raid-myth', targets: 'st' };
export const SIM_CONTENT_CHOICES: { key: SimContent; label: string }[] = [
  { key: 'raid-myth', label: 'Mythic' },
  { key: 'raid-heroic', label: 'Heroic' },
];
export const SIM_TARGET_CHOICES: { key: SimTargets; label: string }[] = [
  { key: 'st', label: '1 target' },
  { key: '2t', label: '2 targets' },
  { key: 'aoe', label: '5 targets' },
];

/** Does the server have Heroic, more targets and raiders' sims? */
export const isSimsV2 = (answer: SimQueueAnswer | null) =>
  (answer?.v ?? 0) >= 2;

/** "Heroic, 5 targets"; '' for Mythic on one target. */
export const pickNote = (job: { content: LootContent; targets?: SimTargets }) =>
  [
    job.content === 'raid-heroic' ? 'Heroic' : '',
    SIM_TARGET_CHOICES.find((t) => t.key !== 'st' && t.key === job.targets)
      ?.label ?? '',
  ]
    .filter(Boolean)
    .join(', ');

export const inBrackets = (note: string) => (note ? ` (${note})` : '');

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

/** Who has a pasted sim that ours would replace (spec 0: any spec). */
export const pastedSims = (
  sims: SimsByCid,
  chars: { cid: string; spec: number }[],
  what: SimPick = MYTHIC_ST,
): SimRecord[] =>
  chars
    // Healers are never simmed, so nothing of theirs is replaced.
    .filter(({ spec }) => !isHealer(spec))
    .flatMap(({ cid, spec }) =>
      Object.values(sims[cid] ?? {})
        .filter(
          (s) =>
            s.content === what.content &&
            s.targets === what.targets &&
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
    parts.push(
      `Simming ${nameOf(running.cid)}${inBrackets(pickNote(running))}${stage}`,
    );
  }
  if (queue.queue.length) {
    const notes = queue.queue.map(pickNote);
    const other = [...new Set(notes.filter(Boolean))].join('; ');
    const all = notes.every((n) => n === notes[0]);
    parts.push(
      `${queue.queue.length} waiting${inBrackets(other && !all ? `incl. ${other}` : other)}`,
    );
  }
  return parts.length ? parts.join(' · ') : null;
};

/** The server's reason; a time for raid nights only. */
export const blockedLine = (blocked: SimQueue['blocked']) => {
  if (!blocked) return null;
  return blocked.kind === 'raid' && blocked.until !== null
    ? `${blocked.why} (from ${timeOfDay(blocked.until)})`
    : blocked.why;
};

/** As the server says it (simc-items.mjs). */
export const HEALER_NOTE = 'Healers use QE Live. Paste a QE Live link.';

export const isHealer = (spec: number) => roleOfSpec(spec) === 'healer';

export const withNote = (message: string, note: string) =>
  note ? `${message} (${note})` : message;

export const KEPT_LINE = 'Kept the pasted sim.';

/** What the last ask left, and what was asked for. */
export type SimLeft = SimStartAnswer & { what: SimPick };

export const leftOut = (left: SimLeft | null) => {
  if (!left) return [];
  const note = pickNote(left.what);
  return [
    ...left.kept.map((cid) => ({ cid, message: KEPT_LINE, note })),
    ...left.skipped.map((s) => ({ ...s, note })),
  ];
};

/**
 * Everyone left out, one line per reason. `note`: a Heroic or more-target sim
 * is listed beside the Mythic one. `ids`: the failures a line stands for.
 */
export const notSimmed = (
  people: { cid: string; message: string; note?: string; id?: string }[],
  nameOf: (cid: string) => string,
) => {
  const why = new Map<
    string,
    { cid: string; message: string; note: string; ids: string[] }
  >();
  people.forEach(({ cid, message, note = '', id }) => {
    const key = `${cid} ${note}`;
    why.set(key, {
      cid,
      note,
      message: withNote(message, note),
      ids: [...(why.get(key)?.ids ?? []), ...(id ? [id] : [])],
    });
  });
  const byReason = new Map<
    string,
    { note: string; cids: string[]; ids: string[] }
  >();
  why.forEach(({ cid, message, note, ids }) => {
    const line = byReason.get(message) ?? { note, cids: [], ids: [] };
    line.cids.push(cid);
    line.ids.push(...ids);
    byReason.set(message, line);
  });
  return [...byReason].map(([message, line]) => ({
    message,
    ...line,
    names: line.cids.map(nameOf).join(', '),
  }));
};

export type NotSimmedLine = ReturnType<typeof notSimmed>[number];

/**
 * Each boss's item level from the newest pasted Raidbots sims, which
 * the server uses where Loot settings has none (simc-queue.mjs simContent).
 */
export const pastedBossLevels = (
  sims: SimsByCid,
  raids: LootTableRaid[],
  isOld: (simmedAt: number) => boolean,
  content: SimContent = 'raid-myth',
): Record<number, number> => {
  const raidIds = new Set(raids.map((r) => r.id));
  const levels: Record<number, number> = {};
  Object.values(sims)
    .flatMap((charSims) => Object.values(charSims))
    .filter(
      (r) =>
        r.source === 'raidbots' && r.content === content && !isOld(r.simmedAt),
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
