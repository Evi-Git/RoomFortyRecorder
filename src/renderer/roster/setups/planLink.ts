// [RoomFortyRecorder] Roster page, Setups: the link to the cooldown planner.
// "Use this week's setup" on a plan's roster dialog: raiders the setup has in
// on this boss join the plan, and rows for characters the setup has out are
// marked absent (and present again when they are in). Pure; tested in setups.test.ts.
import type { PlanData, CollabOp } from '../../plans/model';
import {
  addRow,
  characterKey,
  newId,
  PLAN_LIMITS,
  setRowField,
} from '../../plans/model';
import { newRow } from '../../plans/roster/rosterModel';
import type { RosterData, SetupData } from '../model';
import { activePlayerIds, playedCharId, seatOf } from './setupModel';

export type PlanLinkChange = {
  add: { name: string; realm: string; class: string; specId: number }[];
  /** Rows to mark present (the setup has them in). */
  activate: string[];
  /** Rows to mark absent (the setup has them out). */
  deactivate: string[];
  /** Raiders the setup has in on this boss. */
  seated: number;
  /** Raiders that didn't fit in the plan. */
  skipped: number;
  /** Plan rows for characters that aren't on the team (left as they are). */
  offTeam: number;
};

const sameCharacter = (
  row: { name: string; realm: string },
  char: { name: string; realm: string },
) =>
  characterKey(row.name, row.realm) === characterKey(char.name, char.realm) ||
  ((row.realm === '' || char.realm === '') &&
    row.name.toLowerCase() === char.name.toLowerCase());

export const planLinkChange = (
  team: RosterData,
  setup: SetupData,
  encounterId: number,
  plan: Pick<PlanData, 'rows'>,
): PlanLinkChange => {
  const enc = String(encounterId);
  const rows = Object.entries(plan.rows);
  const change: PlanLinkChange = {
    add: [],
    activate: [],
    deactivate: [],
    seated: 0,
    skipped: 0,
    offTeam: 0,
  };
  // The characters the setup wants on this boss.
  const wanted: RosterData['chars'][string][] = [];
  activePlayerIds(team).forEach((pid) => {
    const seat = seatOf(setup, enc, pid);
    const played = seat.in ? playedCharId(team, pid, seat) : null;
    const char = played ? team.chars[played] : undefined;
    if (char) {
      change.seated += 1;
      wanted.push(char);
    }
  });
  // Each plan row is classified once: wanted, else on the team, else off it.
  const teamChars = Object.values(team.chars);
  rows.forEach(([rowId, row]) => {
    if (wanted.some((char) => sameCharacter(row, char))) {
      if (row.inactive) change.activate.push(rowId);
    } else if (teamChars.some((char) => sameCharacter(row, char))) {
      if (!row.inactive) change.deactivate.push(rowId);
    } else {
      change.offTeam += 1;
    }
  });
  const room = PLAN_LIMITS.rows - rows.length;
  wanted.forEach((char) => {
    if (rows.some(([, row]) => sameCharacter(row, char))) return;
    if (change.add.length < room)
      change.add.push({
        name: char.name,
        realm: char.realm,
        class: char.class,
        specId: char.spec,
      });
    else change.skipped += 1;
  });
  return change;
};

export const planLinkEmpty = (c: PlanLinkChange) =>
  !c.add.length && !c.activate.length && !c.deactivate.length;

/** The ops that carry a change out (one send, one undo step). */
export const planLinkOps = (
  plan: Pick<PlanData, 'rows'>,
  change: PlanLinkChange,
): CollabOp[] => [
  ...change.add.flatMap((p, i) => addRow(newId('r'), newRow(plan, p, i))),
  ...change.activate.flatMap((id) => setRowField(id, 'inactive', false)),
  ...change.deactivate.flatMap((id) => setRowField(id, 'inactive', true)),
];
