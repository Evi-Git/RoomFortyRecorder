// [RoomFortyRecorder] Calendar, Attendance tab: loads the report (wave 4).
// Asks when the range changes, when the tab becomes active, on `reload()`,
// when the guild server resyncs (its live stream came back) and when who is
// looking changes (sign-in, "view as"). Only the newest request counts: an
// older answer that arrives late, or one that arrives after the tab went away,
// is dropped. What was on screen stays until the new answer comes.
import React from 'react';
import { subscribeLive } from '../../liveEvents';
import { usePermissions } from '../../usePermissions';
import { getAttendance } from '../api';
import type { AttendanceReport } from '../model';
import { Answered, attendanceState } from './logic';

export type { AttendanceState } from './logic';

export const useAttendance = (
  range: { from: number; to: number } | null,
  active: boolean,
  /** The signed-in Discord id (a change of person means another answer). */
  discordId: string | null,
) => {
  const permissions = usePermissions();
  const viewAs = permissions?.viewAs ?? '';
  const [answered, setAnswered] = React.useState<Answered | null>(null);
  const [lastReport, setLastReport] = React.useState<AttendanceReport | null>(
    null,
  );
  const [reloads, setReloads] = React.useState(0);
  const ticket = React.useRef(0);
  const from = range?.from ?? null;
  const to = range?.to ?? null;
  const key = `${from}-${to}-${reloads}-${viewAs}-${discordId ?? ''}`;

  React.useEffect(() => {
    if (!active || from === null || to === null) return undefined;
    ticket.current += 1;
    const mine = ticket.current;
    const done = (result: Answered['result']) => {
      if (mine !== ticket.current) return;
      setAnswered({ key, result });
      if (result.status === 'ready') setLastReport(result.report);
      if (result.status === 'old') setLastReport(null);
    };
    getAttendance(from, to)
      .then((answer) => {
        if (answer.ok) done({ status: 'ready', report: answer.data });
        else if (answer.status === 404) done({ status: 'old' });
        else done({ status: 'failed', error: answer.error });
      })
      .catch((error: unknown) =>
        done({
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    // Leaving (unmount, another range, the tab going away) drops the answer.
    return () => {
      ticket.current += 1;
    };
  }, [active, from, to, key]);

  // The live stream coming back may mean missed changes: ask again.
  React.useEffect(
    () =>
      subscribeLive(({ event }) => {
        if (event === 'resync') setReloads((n) => n + 1);
      }),
    [],
  );

  const reload = React.useCallback(() => setReloads((n) => n + 1), []);

  const state = attendanceState(answered, key, lastReport, range !== null);
  return { state, reload };
};
