// [RoomFortyRecorder] Cooldown plans: how a raider's row looks (class colour,
// spec text). Shared by the Grid, its palette and the roster dialog.
import { READABLE_CLASS_COLOR } from '../../classColors';
import { MECH_COLORS } from '../../brand';
import { specLabel } from '../../logs/format';
import { specIdOf } from '../layout';
import { classOfSpec } from '../spells';
import { classLabel } from '../timeline/geometry';
import type { PlanRow } from '../model';

/** The class token of a row: its own, else its spec's. */
export const classTokenOf = (row: Pick<PlanRow, 'class' | 'spec'>) =>
  row.class || classOfSpec(specIdOf(row));

export const classColorOf = (classToken: string): string =>
  (READABLE_CLASS_COLOR as Record<string, string>)[classToken] ??
  MECH_COLORS.other;

export const rowColor = (row: Pick<PlanRow, 'class' | 'spec'>) =>
  classColorOf(classTokenOf(row));

/** "Restoration Shaman", or the class alone, or ''. */
export const rowSpecText = (row: Pick<PlanRow, 'class' | 'spec'>) =>
  specLabel(specIdOf(row)) || (row.class ? classLabel(row.class) : '');

/** A tint of a colour over whatever is behind it. */
export const tint = (color: string, percent: number) =>
  `color-mix(in srgb, ${color} ${percent}%, transparent)`;

export const cdText = (seconds: number) =>
  seconds < 60 ? `${seconds} s` : `${Math.round((seconds / 60) * 10) / 10} min`;
