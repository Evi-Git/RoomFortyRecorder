// [RoomFortyRecorder] Calendar, Attendance tab: loads the report (wave 4).
// Asks when the range changes, when the tab becomes active, and on
// `reload()`. Only the newest request counts: an older answer that arrives
// late is dropped. What was on screen stays until the new answer comes.
import React from 'react';
import { getAttendance } from '../api';
import type { AttendanceReport } from '../model';

export type AttendanceState =
  | { status: 'loading'; report: AttendanceReport | null }
  | { status: 'ready'; report: AttendanceReport }
  /** The guild server is older than this feature (404). */
  | { status: 'old'; report: null }
  | { status: 'failed'; report: AttendanceReport | null; error: string };

type Answered = {
  /** Which request this answers: the range and the reload count. */
  key: string;
  result:
    | { status: 'ready'; report: AttendanceReport }
    | { status: 'old' }
    | { status: 'failed'; error: string };
};

export const useAttendance = (
  range: { from: number; to: number } | null,
  active: boolean,
) => {
  const [answered, setAnswered] = React.useState<Answered | null>(null);
  const [lastReport, setLastReport] = React.useState<AttendanceReport | null>(
    null,
  );
  const [reloads, setReloads] = React.useState(0);
  const ticket = React.useRef(0);
  const from = range?.from ?? null;
  const to = range?.to ?? null;
  const key = `${from}-${to}-${reloads}`;

  React.useEffect(() => {
    if (!active || from === null || to === null) return;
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
  }, [active, from, to, key]);

  const reload = React.useCallback(() => setReloads((n) => n + 1), []);

  let state: AttendanceState;
  if (!answered || answered.key !== key) {
    state = { status: 'loading', report: lastReport };
  } else if (answered.result.status === 'ready') {
    state = { status: 'ready', report: answered.result.report };
  } else if (answered.result.status === 'old') {
    state = { status: 'old', report: null };
  } else {
    state = {
      status: 'failed',
      report: lastReport,
      error: answered.result.error,
    };
  }
  return { state, reload };
};
