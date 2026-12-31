// [RoomFortyRecorder] Cooldown plans: the raid frame glow grid's pure parts
// (tested in PlansGlow.test.ts): who is in it, who is on which line, and what
// a click changes. Names are `glowUnits` names: `Name` or `Name-Realm`.
import type { GlowLists } from './GlowGrid';
import type { RosterPlayer } from './api';
import { groupedRows, ROLE_LABEL } from './layout';
import { glowName, LOOK_LIMITS } from './look';
import type { PlanData } from './model';
import { inPlan } from './roster/rosterModel';
import { classTokenOf } from './grid/rowLook';

export type GlowOn = 'all' | 'some' | 'none';

export type GlowCell = {
  /** What a click stores. */
  name: string;
  /** The short name, with the realm when two share it. */
  label: string;
  /** Class token, '' when unknown. */
  class: string;
  absent: boolean;
  on: GlowOn;
  /** The stored spellings that mean this raider. */
  stored: string[];
};

export type GlowGroup = {
  key: 'tank' | 'healer' | 'dps' | 'recent' | 'gone';
  label: string;
  cells: GlowCell[];
};

/** Lower case, the realm without the characters `glowName` drops. */
const parts = (name: string) => {
  const at = name.indexOf('-');
  const base = (at < 0 ? name : name.slice(0, at)).toLowerCase();
  const realm =
    at < 0
      ? ''
      : name
          .slice(at + 1)
          .replace(/[\s'’`-]/g, '')
          .toLowerCase();
  return { base, realm };
};

type Who = Pick<GlowCell, 'name' | 'class' | 'absent'>;

export const glowCells = (
  rows: PlanData['rows'],
  seen: readonly RosterPlayer[],
  lists: GlowLists,
): GlowGroup[] => {
  const taken = new Set<string>();
  const fresh = (who: Who) => {
    const { base, realm } = parts(who.name);
    const key = `${base}-${realm}`;
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  };

  const found: { key: GlowGroup['key']; label: string; who: Who[] }[] =
    groupedRows({ rows }).map(({ group, rows: entries }) => ({
      key: group,
      label: ROLE_LABEL[group],
      who: entries
        .map(({ row }) => ({
          name: glowName(row),
          class: classTokenOf(row),
          absent: row.inactive,
        }))
        .filter(fresh),
    }));
  found.push({
    key: 'recent',
    label: 'Also in recent pulls',
    who: seen
      .filter((p) => !inPlan(p, rows))
      .map((p) => ({ name: glowName(p), class: p.class, absent: false }))
      .filter(fresh),
  });

  const everyone = found.flatMap((g) => g.who);
  const sharing = new Map<string, number>();
  everyone.forEach((w) => {
    const { base } = parts(w.name);
    sharing.set(base, (sharing.get(base) ?? 0) + 1);
  });
  const means = (stored: string, name: string) => {
    const a = parts(stored);
    const b = parts(name);
    if (a.base !== b.base) return false;
    if (a.realm === b.realm) return true;
    return (!a.realm || !b.realm) && sharing.get(b.base) === 1;
  };

  const all = Object.values(lists);
  const storedNames = [...new Set(all.flat())];
  const cell = (who: Who): GlowCell => {
    const stored = storedNames.filter((s) => means(s, who.name));
    const lines = all.filter((list) =>
      list.some((s) => stored.includes(s)),
    ).length;
    const { base } = parts(who.name);
    return {
      ...who,
      label: (sharing.get(base) ?? 0) > 1 ? who.name : who.name.split('-')[0],
      on: lines === 0 ? 'none' : lines === all.length ? 'all' : 'some',
      stored,
    };
  };

  const groups: GlowGroup[] = found.map((g) => ({
    key: g.key,
    label: g.label,
    cells: g.who.map(cell),
  }));
  const matched = new Set(
    groups.flatMap((g) => g.cells).flatMap((c) => c.stored),
  );
  // One cell for a name however it is written, as a click takes all of them.
  const gone = new Map<string, string[]>();
  storedNames
    .filter((s) => !matched.has(s))
    .forEach((s) => {
      const key = s.toLowerCase();
      gone.set(key, [...(gone.get(key) ?? []), s]);
    });
  groups.push({
    key: 'gone',
    label: 'Not in this raid',
    cells: [...gone.values()].map((stored) => {
      const lines = all.filter((list) =>
        list.some((s) => stored.includes(s)),
      ).length;
      return {
        name: stored[0],
        label: stored[0],
        class: '',
        absent: false,
        on: lines === all.length ? 'all' : 'some',
        stored,
      };
    }),
  });
  return groups.filter((g) => g.cells.length > 0);
};

/**
 * A click on a raider: on every line -> off every line; else onto the lines
 * without them. `stored`: the cell's other spellings. `next` holds only the
 * lines that change; `full` counts those that already glow ten.
 */
export const toggleGlow = (
  lists: GlowLists,
  name: string,
  stored: readonly string[] = [],
): { next: Record<string, string[]>; full: number } => {
  const lower = name.toLowerCase();
  const isThem = (s: string) => s.toLowerCase() === lower || stored.includes(s);
  const entries = Object.entries(lists);
  const next: Record<string, string[]> = {};
  let full = 0;
  if (entries.every(([, list]) => list.some(isThem))) {
    entries.forEach(([id, list]) => {
      next[id] = list.filter((s) => !isThem(s));
    });
  } else {
    entries.forEach(([id, list]) => {
      if (list.some(isThem)) return;
      if (list.length >= LOOK_LIMITS.glowUnits) full += 1;
      else next[id] = [...list, name];
    });
  }
  return { next, full };
};
