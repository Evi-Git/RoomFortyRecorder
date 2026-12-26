// [RoomFortyRecorder] Cooldown plans, the raid week picker (wave 2b): next
// week, this week, and every earlier week that has a plan for this boss.
// The server refuses weeks more than 4 ahead, so only next week is offered.
import React from 'react';
import { monthDay, nightDate } from '../clock';
import type { PlanEditor } from './editor';
import { weekOf } from './model';
import { useBossWeeks } from './useBossWeeks';

const DAY = 86400000;

const day = (week: string) => monthDay(nightDate(week));

const WeekPicker = ({
  editor,
  now: clock,
  onWeek,
}: {
  editor: PlanEditor;
  /** The page's clock, so the labels roll over at the weekly reset. */
  now: number;
  onWeek: (week: string) => void;
}) => {
  const now = weekOf(clock);
  const next = weekOf(clock + 7 * DAY);
  const known = useBossWeeks(
    editor.encounterId,
    editor.difficultyId,
    editor.doc.exists ? 'started' : 'empty',
  );
  const cds = new Map(known.plans.map((p) => [p.week, p.cds]));

  const label = (week: string) => {
    if (week === next) return `Next week · ${day(week)}`;
    if (week === now) return `This week · ${day(week)}`;
    const n =
      week === editor.week
        ? Object.keys(editor.plan.cds).length
        : cds.get(week);
    return n === undefined
      ? `Week of ${day(week)}`
      : `Week of ${day(week)} · ${n} ${n === 1 ? 'cooldown' : 'cooldowns'}`;
  };

  const weeks = [
    ...new Set([
      next,
      now,
      editor.week,
      ...known.plans.filter((p) => p.week < next).map((p) => p.week),
    ]),
  ]
    .sort()
    .reverse();

  return (
    <select
      aria-label="Raid week"
      className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
      value={editor.week}
      onChange={(e) => onWeek(e.target.value)}
    >
      {weeks.map((w) => (
        <option key={w} value={w}>
          {label(w)}
        </option>
      ))}
    </select>
  );
};

export default WeekPicker;
