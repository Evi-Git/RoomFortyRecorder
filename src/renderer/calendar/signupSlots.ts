// [RoomFortyRecorder] Which fixed hook slot holds which raid week (wave 4).
// useSignupsWeeks has a fixed number of hooks; a week that stays when the
// month changes keeps its slot, so its document isn't unsubscribed and
// subscribed again (and reloaded) just because its neighbours moved.

/** One entry per hook slot: the week it holds, or null (free). */
export type WeekSlots = readonly (string | null)[];

/**
 * Assign `weeks` (unique) to `count` slots: weeks already in `prev` keep
 * their slot, the rest take free slots in order. Weeks past `count` are
 * left out.
 */
export const assignSlots = (
  prev: WeekSlots,
  weeks: readonly string[],
  count: number,
): (string | null)[] => {
  const wanted = new Set(weeks.slice(0, count));
  const out: (string | null)[] = Array.from({ length: count }, (_, i) => {
    const old = prev[i] ?? null;
    return old !== null && wanted.has(old) ? old : null;
  });
  const placed = new Set(out.filter((w): w is string => w !== null));
  let next = 0;
  wanted.forEach((week) => {
    if (placed.has(week)) return;
    while (out[next] !== null) next += 1;
    out[next] = week;
  });
  return out;
};

export const sameSlots = (a: WeekSlots, b: WeekSlots): boolean =>
  a.length === b.length && a.every((w, i) => w === b[i]);
