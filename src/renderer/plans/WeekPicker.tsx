// [RoomFortyRecorder] Cooldown plans, the raid week picker (wave 2b).
// FOUNDATION: this week and next only; wu2b/outputs builds the real one
// (weeks with plans, carry forward).
import React from 'react';
import type { PlanEditor } from './editor';
import { weekOf } from './model';

const DAY = 86400000;

const WeekPicker = ({
  editor,
  onWeek,
}: {
  editor: PlanEditor;
  onWeek: (week: string) => void;
}) => {
  const [opened] = React.useState(() => Date.now());
  const now = weekOf(opened);
  const next = weekOf(opened + 7 * DAY);
  const weeks = [...new Set([next, now, editor.week])].sort().reverse();
  return (
    <select
      aria-label="Raid week"
      className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
      value={editor.week}
      onChange={(e) => onWeek(e.target.value)}
    >
      {weeks.map((w) => (
        <option key={w} value={w}>
          Week of {w}
        </option>
      ))}
    </select>
  );
};

export default WeekPicker;
