// [RoomFortyRecorder] The calendar's calls to the guild server (wave 4),
// through the main process (PullDesk.ts actions). Every call answers
// `{ ok, data }` or `{ ok: false, error, status? }` and never throws. The
// calendar, time away and signups are shared documents: see useCalendar.ts.
import type { Answer } from '../plans/api';
import type { AttendanceReport } from './model';

export type { Answer };

const ipc = window.electron.ipcRenderer;

const call = async <T>(
  request: Record<string, unknown>,
): Promise<Answer<T>> => {
  try {
    return (await ipc.invoke('pullDesk', [request])) as Answer<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * Attendance from our logs for nights starting in [from, to) (epoch ms;
 * at most 120 days). A 404 means the guild server is older than wave 4.
 */
export const getAttendance = (from: number, to: number) =>
  call<AttendanceReport>({ action: 'calendarAttendance', from, to });
