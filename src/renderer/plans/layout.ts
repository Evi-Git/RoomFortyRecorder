// [RoomFortyRecorder] The planner's pure helpers shared by every view
// (tested in PlansLayout.test.ts): rows grouped by role, phases, where each
// cooldown is ready again, which casts are placed while still on cooldown.
import { specializationById } from 'main/constants';
import type { PlanCd, PlanData, PlanRow, Timeline, TimerMode } from './model';
import { PLAN_LIMITS } from './model';
import { planSpell } from './spells';

// ---- Rows ----------------------------------------------------------------------

export type RoleGroup = 'tank' | 'healer' | 'dps';

export const ROLE_GROUPS: readonly RoleGroup[] = ['tank', 'healer', 'dps'];

export const ROLE_LABEL: Record<RoleGroup, string> = {
  tank: 'Tanks',
  healer: 'Healers',
  dps: 'DPS',
};

/** A row's spec id (the `spec` field holds it as a decimal string), or 0. */
export const specIdOf = (row: Pick<PlanRow, 'spec'>): number => {
  const n = Number(row.spec);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

export const roleOfRow = (row: Pick<PlanRow, 'spec'>): RoleGroup => {
  const role = specializationById[specIdOf(row)]?.role;
  if (role === 'tank') return 'tank';
  if (role === 'healer') return 'healer';
  return 'dps';
};

/** 'melee' | 'ranged' | null (unknown spec). */
export const rangeOfRow = (row: Pick<PlanRow, 'spec'>) =>
  specializationById[specIdOf(row)]?.type ?? null;

export type RowEntry = { id: string; row: PlanRow };

/** Rows in role groups (tanks, healers, DPS), each by `order` then name. */
export const groupedRows = (
  plan: Pick<PlanData, 'rows'>,
): { group: RoleGroup; rows: RowEntry[] }[] => {
  const all = Object.entries(plan.rows).map(([id, row]) => ({ id, row }));
  return ROLE_GROUPS.map((group) => ({
    group,
    rows: all
      .filter((e) => roleOfRow(e.row) === group)
      .sort(
        (a, b) =>
          a.row.order - b.row.order ||
          a.row.name.localeCompare(b.row.name) ||
          a.id.localeCompare(b.id),
      ),
  })).filter((g) => g.rows.length > 0);
};

/** The `order` for a new row: after every row there is. */
export const nextOrder = (plan: Pick<PlanData, 'rows'>) =>
  Object.values(plan.rows).reduce((max, r) => Math.max(max, r.order), 0) + 1;

/** Cooldowns that point at a row that exists, by id. Left-overs are ignored everywhere. */
export const liveCds = (plan: Pick<PlanData, 'rows' | 'cds'>) =>
  Object.entries(plan.cds).filter(([, cd]) => Object.hasOwn(plan.rows, cd.row));

// ---- Phases --------------------------------------------------------------------

type Phases = Timeline['phases'];

/** The phase `t` falls in and the seconds since it began. No phases: phase 1 from the pull. */
export const phaseAt = (
  phases: Phases,
  t: number,
): { ph: number; pt: number } => {
  const sorted = [...phases].sort((a, b) => a.t - b.t);
  let found = sorted[0];
  for (const p of sorted) if (p.t <= t) found = p;
  if (!found) return { ph: 1, pt: Math.max(0, t) };
  return { ph: found.n, pt: Math.max(0, Math.round((t - found.t) * 10) / 10) };
};

/** Does this timeline have phases worth timing from? */
export const hasPhases = (timeline: Pick<Timeline, 'phases'> | null) =>
  !!timeline && timeline.phases.length > 1;

/** How a cooldown or note is timed in game, when it doesn't say. */
export const timerOf = (
  item: { timer?: TimerMode },
  timeline: Pick<Timeline, 'phases'> | null,
): TimerMode => item.timer ?? (hasPhases(timeline) ? 'phase' : 'pull');

/**
 * Where a cooldown or note sits on this timeline, in seconds from the pull.
 * Timer 'phase' (WoWUtils' "Dynamic Timer from Phase"): the stored phase's
 * start on this timeline plus the stored seconds into it, so a reference kill
 * whose phases came earlier or later moves it with its phase, and the note's
 * `ph:`/`time:` never change by themselves. Timer 'pull', no phases, no stored
 * phase, or a phase this timeline doesn't have: `t`.
 */
export const placedAt = (
  item: { t: number; ph?: number; pt?: number; timer?: TimerMode },
  timeline: Pick<Timeline, 'phases'> | null,
): number => {
  if (timerOf(item, timeline) !== 'phase' || !hasPhases(timeline))
    return item.t;
  if (typeof item.ph !== 'number' || typeof item.pt !== 'number') return item.t;
  const start = timeline!.phases.find((p) => p.n === item.ph);
  if (!start) return item.t;
  const t = start.t + item.pt;
  return Number.isFinite(t)
    ? Math.min(PLAN_LIMITS.maxTime, Math.max(0, Math.round(t * 10) / 10))
    : item.t;
};

/**
 * The plan as laid on this timeline: each cooldown's and note's `t` is where
 * `placedAt` puts it. Everything that draws, sorts or exports a plan reads
 * this; edits still write `t` together with `ph`/`pt` (phaseFieldsFor), and
 * undo works against the stored plan. Unchanged entries keep their objects.
 */
export const onTimeline = <P extends Pick<PlanData, 'cds' | 'notes'>>(
  plan: P,
  timeline: Pick<Timeline, 'phases'> | null,
): P => {
  if (!hasPhases(timeline)) return plan;
  let changed = false;
  const place = <
    T extends { t: number; ph?: number; pt?: number; timer?: TimerMode },
  >(
    items: Record<string, T>,
  ): Record<string, T> => {
    let out: Record<string, T> | null = null;
    Object.entries(items).forEach(([id, item]) => {
      const t = placedAt(item, timeline);
      if (t === item.t) return;
      out ??= { ...items };
      out[id] = { ...item, t };
    });
    if (out) changed = true;
    return out ?? items;
  };
  const cds = place(plan.cds);
  const notes = place(plan.notes);
  return changed ? { ...plan, cds, notes } : plan;
};

/**
 * The phase and seconds into it to show for a cooldown or note (stored times
 * or placed ones both work), or null without phases. Timer 'phase' with a
 * stored phase: that phase and time, as `ph:`/`time:` in the export say, even
 * when the cast runs past its phase's end or this timeline lacks the phase.
 * Otherwise the phase its `t` falls in.
 */
export const phaseOf = (
  item: { t: number; ph?: number; pt?: number; timer?: TimerMode },
  timeline: Pick<Timeline, 'phases'> | null,
): { ph: number; pt: number } | null => {
  if (!hasPhases(timeline)) return null;
  if (
    timerOf(item, timeline) === 'phase' &&
    typeof item.ph === 'number' &&
    typeof item.pt === 'number'
  )
    return { ph: item.ph, pt: item.pt };
  return phaseAt(timeline!.phases, item.t);
};

/**
 * What to store when a cooldown's or note's timer is switched to `next`
 * (undefined: the default), so it stays where it's drawn now. Only the fields
 * that change; null when the timer it runs on doesn't change (the same
 * button again, or Default and the mode it already defaults to).
 * To 'pull': `t` becomes where it's placed. To 'phase': ph/pt become the
 * phase that `t` falls in. Pass the stored item (doc.plan), not a placed one.
 */
export const timerPin = (
  item: { t: number; ph?: number; pt?: number; timer?: TimerMode },
  next: TimerMode | undefined,
  timeline: Pick<Timeline, 'phases'> | null,
): { t?: number; ph?: number; pt?: number } | null => {
  const from = timerOf(item, timeline);
  const to = timerOf({ timer: next }, timeline);
  if (from === to) return null;
  if (to === 'pull') {
    const t = placedAt(item, timeline);
    return t === item.t ? {} : { t };
  }
  const at = phaseFieldsFor(timeline, item.t);
  if (!at || (at.ph === item.ph && at.pt === item.pt)) return {};
  return at;
};

/**
 * The ph/pt to store with a time: the phase it falls in when the timeline
 * has phases, else null (remove them). For `moveCd`'s `phase` argument.
 */
export const phaseFieldsFor = (
  timeline: Pick<Timeline, 'phases'> | null,
  t: number,
): { ph: number; pt: number } | null =>
  hasPhases(timeline) ? phaseAt(timeline!.phases, t) : null;

// ---- Cooldown windows ----------------------------------------------------------

export type CastWindow = {
  cdId: string;
  t: number;
  /** Active until. */
  activeEnd: number;
  /** Ready again at (one charge back). */
  readyAt: number;
  /** Placed while no charge was ready. */
  onCooldown: boolean;
  /** When a charge was ready again, if `onCooldown`. */
  readyFrom: number | null;
};

/** Spell timing for a cast; unknown spells count as instant with no cooldown. */
const timingOf = (cd: Pick<PlanCd, 'spellId'>) => {
  const s = planSpell(cd.spellId);
  return {
    cd: s?.cd ?? 0,
    duration: s?.duration ?? 0,
    charges: Math.max(1, s?.charges ?? 1),
  };
};

/**
 * Every cast of one spell on one row, in time order, with its active time,
 * when it is ready again, and whether it was placed while still on cooldown
 * (charges count: a charge comes back `cd` seconds after it was used).
 */
export const castWindows = (
  plan: Pick<PlanData, 'cds'>,
  rowId: string,
  spellId: number,
): CastWindow[] => {
  const casts = Object.entries(plan.cds)
    .filter(([, cd]) => cd.row === rowId && cd.spellId === spellId)
    .sort((a, b) => a[1].t - b[1].t || a[0].localeCompare(b[0]));
  const { cd: cooldown, duration, charges } = timingOf({ spellId });
  // When each charge is back.
  const back: number[] = Array(charges).fill(0);
  return casts.map(([cdId, cd]) => {
    back.sort((a, b) => a - b);
    const ready = back[0];
    const onCooldown = cooldown > 0 && ready > cd.t + 0.05;
    // Each cast counts as placed: its charge is back `cooldown` after it.
    back[0] = cd.t + cooldown;
    return {
      cdId,
      t: cd.t,
      activeEnd: cd.t + duration,
      readyAt: cd.t + cooldown,
      onCooldown,
      readyFrom: onCooldown ? ready : null,
    };
  });
};

/** Ids of every cooldown placed while it was still recharging. */
export const onCooldownIds = (plan: Pick<PlanData, 'cds'>): Set<string> => {
  const keys = new Set<string>();
  Object.values(plan.cds).forEach((cd) => keys.add(`${cd.row}|${cd.spellId}`));
  const out = new Set<string>();
  keys.forEach((key) => {
    const [row, spell] = key.split('|');
    castWindows(plan, row, Number(spell)).forEach((w) => {
      if (w.onCooldown) out.add(w.cdId);
    });
  });
  return out;
};

/** The spell ids on a row: the ones placed, in first-use order. */
export const spellsOnRow = (plan: Pick<PlanData, 'cds'>, rowId: string) => {
  const seen = new Map<number, number>();
  Object.values(plan.cds)
    .filter((cd) => cd.row === rowId)
    .forEach((cd) => {
      seen.set(cd.spellId, Math.min(seen.get(cd.spellId) ?? Infinity, cd.t));
    });
  return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
};

/** A row's placed items, in first-use order (one per spell and item). */
export const itemsOnRow = (plan: Pick<PlanData, 'cds'>, rowId: string) => {
  const out = new Map<string, { spellId: number; itemId: number }>();
  Object.values(plan.cds)
    .filter((cd) => cd.row === rowId && cd.itemId !== undefined)
    .sort((a, b) => a.t - b.t)
    .forEach(({ spellId, itemId }) =>
      out.set(`${spellId}|${itemId}`, { spellId, itemId: itemId! }),
    );
  return [...out.values()];
};

/** The item a row's lane of `spellId` is about: its first cast's that has one. */
export const itemOnLane = (
  plan: Pick<PlanData, 'cds'>,
  rowId: string,
  spellId: number,
): number | undefined =>
  itemsOnRow(plan, rowId).find((i) => i.spellId === spellId)?.itemId;

// ---- Boss casts ----------------------------------------------------------------

/** Which cast of its spell (1-based) a boss cast is, for `anchor.n`. */
export const castNumber = (
  timeline: Pick<Timeline, 'casts'>,
  index: number,
) => {
  const cast = timeline.casts[index];
  if (!cast) return 0;
  let n = 0;
  for (let i = 0; i <= index; i += 1) {
    if (timeline.casts[i].spellId === cast.spellId) n += 1;
  }
  return n;
};

/** The boss cast an anchor points at, or null. */
export const anchoredCast = (
  timeline: Pick<Timeline, 'casts'>,
  anchor: { spellId: number; n: number },
) => {
  let n = 0;
  for (const cast of timeline.casts) {
    if (cast.spellId === anchor.spellId) {
      n += 1;
      if (n === anchor.n) return cast;
    }
  }
  return null;
};

/** m:ss for a plan time. */
export const clock = (t: number) => {
  const total = Math.max(0, Math.round(t));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
