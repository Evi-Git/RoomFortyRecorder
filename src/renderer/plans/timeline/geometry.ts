// [RoomFortyRecorder] Cooldown plans, Timeline view: the pure maths behind it
// (time <-> position, ruler ticks, snapping to boss casts, group moves,
// paste, labels). Tested in PlansTimeline.test.ts. No React here.
import { specializationById } from 'main/constants';
import type {
  NoteWho,
  PlanAbility,
  PlanCd,
  PlanData,
  Timeline,
} from '../model';
import type { Clipboard } from '../editor';
import { castNumber, clock, phaseOf, specIdOf } from '../layout';
import { planSpell, spellsFor, SpellCategory } from '../spells';
import { classOfSpec } from '../spells';

// ---- The visible window ---------------------------------------------------------

export type TimeWindow = { a: number; b: number };

export const MIN_WINDOW = 10;

/** Where `t` sits in the window, as a CSS percentage (not clamped). */
export const pct = (win: TimeWindow, t: number) =>
  `${(((t - win.a) / (win.b - win.a)) * 100).toFixed(3)}%`;

/** The part of [t0, t1] inside the window as left/width percentages, or null. */
export const spanPct = (win: TimeWindow, t0: number, t1: number) => {
  const a = Math.max(win.a, t0);
  const b = Math.min(win.b, t1);
  if (b <= a) return null;
  const len = win.b - win.a;
  return {
    left: `${(((a - win.a) / len) * 100).toFixed(3)}%`,
    width: `${(((b - a) / len) * 100).toFixed(3)}%`,
  };
};

export const inWindow = (win: TimeWindow, t: number) =>
  t >= win.a && t <= win.b;

/** Keep a window inside 0..duration and at least MIN_WINDOW long. */
export const clampWindow = (win: TimeWindow, duration: number): TimeWindow => {
  const max = Math.max(MIN_WINDOW, duration);
  let len = Math.min(max, Math.max(MIN_WINDOW, win.b - win.a));
  if (len > max) len = max;
  let a = win.a;
  if (a < 0) a = 0;
  if (a + len > max) a = max - len;
  return { a: Math.max(0, a), b: Math.max(0, a) + len };
};

/** Zoom by `factor` (< 1 in) keeping the time at `center` where it is on screen. */
export const zoomAround = (
  win: TimeWindow,
  duration: number,
  factor: number,
  centerT: number,
): TimeWindow => {
  const len = win.b - win.a;
  const frac = len > 0 ? (centerT - win.a) / len : 0.5;
  const nextLen = Math.min(
    Math.max(MIN_WINDOW, duration),
    Math.max(MIN_WINDOW, len * factor),
  );
  const a = centerT - frac * nextLen;
  return clampWindow({ a, b: a + nextLen }, duration);
};

const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300];

/** Seconds between ruler ticks for a window length (about 6 to 14 ticks). */
export const tickStep = (length: number) =>
  TICK_STEPS.find((s) => length / s <= 14) ?? 600;

export const ticksFor = (win: TimeWindow): number[] => {
  const step = tickStep(win.b - win.a);
  const out: number[] = [];
  for (let s = Math.ceil(win.a / step) * step; s <= win.b + 1e-6; s += step)
    out.push(s);
  return out;
};

// ---- Colours --------------------------------------------------------------------

/**
 * A colour at an alpha: `#RRGGBB` as rgba(); anything else (class colours
 * are `var(--class-…)` references) through `color-mix`.
 */
export const withAlpha = (hex: string, alpha: number) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) {
    return `color-mix(in srgb, ${hex} ${Math.round(alpha * 100)}%, transparent)`;
  }
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

// ---- Boss casts -----------------------------------------------------------------

export type BossCast = {
  /** Index in timeline.casts. */
  index: number;
  t: number;
  spellId: number;
  /** Which cast of its spell (1-based). */
  n: number;
};

/** Every boss cast with its number, in time order, of abilities that aren't hidden. */
export const visibleBossCasts = (
  timeline: Pick<Timeline, 'casts'> | null,
  abilities: Record<string, PlanAbility> | undefined,
): BossCast[] => {
  if (!timeline) return [];
  const out: BossCast[] = [];
  timeline.casts.forEach((cast, index) => {
    if (abilities && abilities[String(cast.spellId)]?.hidden) return;
    out.push({
      index,
      t: cast.t,
      spellId: cast.spellId,
      n: castNumber(timeline, index),
    });
  });
  return out;
};

/** The boss cast nearest to `t` within `within` seconds, or null. */
export const nearestCast = (
  casts: readonly BossCast[],
  t: number,
  within: number,
): BossCast | null => {
  let best: BossCast | null = null;
  let bestD = Infinity;
  for (const cast of casts) {
    const d = Math.abs(cast.t - t);
    if (d <= within && d < bestD) {
      best = cast;
      bestD = d;
    }
  }
  return best;
};

/** Snap distance in seconds: a few pixels, never more than 1.5 s. */
export const snapSeconds = (pxPerSecond: number) =>
  pxPerSecond > 0 ? Math.min(1.5, 6 / pxPerSecond) : 1.5;

// ---- Moving ---------------------------------------------------------------------

/** Clamp a move of a group by `dt` so that every item stays within 0..duration. */
export const clampGroupDelta = (
  times: readonly number[],
  dt: number,
  duration: number,
) => {
  if (!times.length) return 0;
  const lo = -Math.min(...times);
  const hi = duration - Math.max(...times);
  return Math.min(Math.max(dt, lo), Math.max(lo, hi));
};

/** Round a time to the plan's 0.1 s. */
export const tenth = (t: number) => Math.round(t * 10) / 10;

// ---- Placing and pasting --------------------------------------------------------

export type PasteItem = {
  row: string;
  spellId: number;
  t: number;
  settings: Partial<Pick<PlanCd, 'note' | 'timer' | 'countdown'>>;
};

export type PastePlan = {
  items: PasteItem[];
  /** Items left out because the person may not place them. */
  skipped: number;
  /** Items left out because their raider is no longer on the plan. */
  missing: number;
};

/**
 * Where a paste lands. The earliest copied item goes to `atT`. Every copied
 * item from one raider and a `targetRowId` that is another raider's: paste
 * onto that raider; else each goes back on its own row.
 */
export const planPaste = (
  clip: Clipboard,
  atT: number,
  targetRowId: string | null,
  rows: PlanData['rows'],
  duration: number,
  mayPlace: (rowId: string) => boolean,
): PastePlan => {
  const sources = new Set(clip.items.map((i) => i.row));
  const retarget =
    sources.size === 1 && targetRowId && Object.hasOwn(rows, targetRowId)
      ? targetRowId
      : null;
  const items: PasteItem[] = [];
  let skipped = 0;
  let missing = 0;
  for (const item of clip.items) {
    const row = retarget ?? item.row;
    if (!Object.hasOwn(rows, row)) {
      missing += 1;
    } else if (!mayPlace(row)) {
      skipped += 1;
    } else {
      items.push({
        row,
        spellId: item.spellId,
        t: Math.min(duration, Math.max(0, tenth(atT + item.dt))),
        settings: item.settings,
      });
    }
  }
  return { items, skipped, missing };
};

/** The inline notice after a paste, or '' when everything landed. */
export const pasteNotice = (plan: PastePlan, total: number) => {
  const left = plan.skipped + plan.missing;
  if (!left) return '';
  const why =
    plan.skipped && plan.missing
      ? "the others are someone else's rows or gone"
      : plan.skipped
        ? "the others are someone else's rows"
        : 'the others are on raiders who left the plan';
  if (!plan.items.length) return `Nothing pasted: ${why}.`;
  return `${plan.items.length} of ${total} pasted: ${why}.`;
};

// ---- Rows and spells ------------------------------------------------------------

export type SubRow = { spellId: number; category: SpellCategory };

/**
 * The spell sub-rows of one raider: the spells already placed (first use
 * first), then the rest of their spec's catalog. Hidden categories leave out
 * placed spells too (filters never change data).
 */
export const subRowsFor = (
  placed: readonly number[],
  classToken: string,
  specId: number,
  hidden: ReadonlySet<SpellCategory>,
): SubRow[] => {
  const out: SubRow[] = [];
  const seen = new Set<number>();
  const add = (spellId: number) => {
    if (seen.has(spellId)) return;
    seen.add(spellId);
    const category: SpellCategory = planSpell(spellId)?.category ?? 'utility';
    if (!hidden.has(category)) out.push({ spellId, category });
  };
  placed.forEach(add);
  spellsFor(classToken, specId).forEach((s) => add(s.spellId));
  return out;
};

/** Categories listed by default for a raider; the rest sit behind "+N more". */
export const DEFAULT_CATEGORIES: ReadonlySet<SpellCategory> = new Set([
  'healing',
  'raidDr',
  'external',
  'movement',
]);

/** A row's class token: its own, else the spec's. */
export const rowClass = (row: { class: string; spec: string }) =>
  row.class || classOfSpec(specIdOf(row));

// ---- Labels ---------------------------------------------------------------------

const CLASS_LABELS: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  Object.values(specializationById).forEach((s) => {
    out[s.class] = s.label;
  });
  return out;
})();

export const classLabel = (token: string) => CLASS_LABELS[token] ?? token;

/** "Holy Paladin" for a spec id, or ''. */
export const specLabel = (specId: number) => {
  const s = specializationById[specId];
  return s ? `${s.name} ${s.label}` : '';
};

/** The short tag on a general assignment. */
export const whoLabel = (
  who: NoteWho | undefined,
  rows: PlanData['rows'],
): string => {
  if (!who || who === 'all') return 'All';
  if (who === 'tank') return 'Tanks';
  if (who === 'healer') return 'Healers';
  if (who === 'dps') return 'DPS';
  if (who === 'melee') return 'Melee';
  if (who === 'ranged') return 'Ranged';
  if (/^g[1-8]$/.test(who)) return who.toUpperCase();
  if (who.startsWith('class:')) return classLabel(who.slice(6));
  if (who.startsWith('spec:')) return specLabel(Number(who.slice(5))) || who;
  if (who.startsWith('row:')) {
    const id = who.slice(4);
    return Object.hasOwn(rows, id) ? rows[id].name : 'Someone';
  }
  return 'All';
};

/** Spec name for a row ("Restoration Shaman"). */
export const rowSpecLabel = (row: { class: string; spec: string }) =>
  specLabel(specIdOf(row)) || classLabel(row.class);

// ---- Lanes ----------------------------------------------------------------------

/**
 * Put items that would overlap on different lines (first fit). `start` and
 * `size` are in the same unit; `gap` is the room kept between neighbours.
 * Returns each item's line (0-based), in input order.
 */
export const packLines = (
  items: readonly { start: number; size: number }[],
  gap = 0,
): number[] => {
  const ends: number[] = [];
  const order = items
    .map((item, i) => ({ item, i }))
    .sort((x, y) => x.item.start - y.item.start || x.i - y.i);
  const out: number[] = Array(items.length).fill(0);
  for (const { item, i } of order) {
    let line = ends.findIndex((end) => end + gap <= item.start);
    if (line < 0) {
      line = ends.length;
      ends.push(0);
    }
    ends[line] = item.start + item.size;
    out[i] = line;
  }
  return out;
};

// ---- Parsing and relative time --------------------------------------------------

/** "1:05", "65", "1:05.5" -> seconds, or null. */
export const parseClock = (text: string): number | null => {
  const m = /^\s*(?:(\d{1,2}):)?(\d{1,4})(?:\.(\d))?\s*$/.exec(text);
  if (!m) return null;
  const secs = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  return tenth(secs + (m[3] ? Number(m[3]) / 10 : 0));
};

/** "just now", "2 min ago", "3 h ago". */
export const ago = (at: number, now: number) => {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

/** "P2 +0:20" for a time on this timeline's phases (no phases: ''). */
export const phaseTag = (phases: Timeline['phases'], t: number) => {
  if (phases.length < 2) return '';
  const sorted = [...phases].sort((x, y) => x.t - y.t);
  let found = sorted[0];
  for (const p of sorted) if (p.t <= t) found = p;
  return `P${found.n} +${clock(Math.max(0, t - found.t))}`;
};

/**
 * "P2 +1:40" for a cooldown or note ('' without phases): its stored phase
 * and time when it's phase-timed, the same `ph:`/`time:` the note exports
 * (layout.ts `phaseOf`).
 */
export const phaseLabel = (
  item: Parameters<typeof phaseOf>[0],
  timeline: Parameters<typeof phaseOf>[1],
) => {
  const at = phaseOf(item, timeline);
  return at ? `P${at.ph} +${clock(at.pt)}` : '';
};

/** 'Nov 10' for a 'YYYY-MM-DD' night. */
export const nightLabel = (night: string) => {
  const d = new Date(`${night}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? night
    : d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
};
