// [RoomFortyRecorder] Words for raid nights (wave 4). Times show in the
// viewer's own time zone (like clock.ts); when the guild's zone reads a
// different clock, the guild's time follows in brackets.
import { dayLabel, timeOfDay } from '../clock';
import type { Night } from './model';
import { zonedParts } from './model';

/** Does the guild's wall clock read the viewer's date and time at `ms`? */
const sameClock = (ms: number, tz: string) => {
  const guild = zonedParts(ms, tz);
  const mine = new Date(ms);
  return (
    guild.y === mine.getFullYear() &&
    guild.mo === mine.getMonth() + 1 &&
    guild.d === mine.getDate() &&
    guild.h === mine.getHours() &&
    guild.mi === mine.getMinutes()
  );
};

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// eslint-disable-next-line no-control-regex -- the point is to drop control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
/**
 * A note as the server takes it: control characters out (it refuses the
 * whole note otherwise), trimmed, at most `max` characters.
 */
export const cleanNote = (note: string, max: number): string =>
  note.replace(CONTROL, '').trim().slice(0, max);

/** "ET", "CET"… for the guild's zone at `ms` (falls back to the IANA name). */
export const zoneAbbr = (ms: number, tz: string): string => {
  try {
    const part = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    })
      .formatToParts(new Date(ms))
      .find((p) => p.type === 'timeZoneName')?.value;
    if (!part) return tz;
    // EST / EDT read as "ET", like the guild says it.
    return /^[ECMP][SD]T$/.test(part) ? `${part[0]}T` : part;
  } catch {
    return tz;
  }
};

/** "8:00 – 11:30 PM" in the viewer's zone (the end can be the next day). */
export const timeRange = (night: Pick<Night, 'startAt' | 'endAt'>): string =>
  `${timeOfDay(night.startAt)} – ${timeOfDay(night.endAt)}`;

/**
 * "8:00 PM ET" in the guild's zone, or '' when it reads like the viewer's
 * clock. The guild's weekday leads ("Tue 8:00 PM ET") when its date isn't the
 * viewer's date.
 */
export const guildTime = (ms: number, tz: string): string => {
  if (sameClock(ms, tz)) return '';
  const p = zonedParts(ms, tz);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  const mine = new Date(ms);
  const otherDay =
    p.y !== mine.getFullYear() ||
    p.mo !== mine.getMonth() + 1 ||
    p.d !== mine.getDate();
  const day = otherDay ? `${WEEKDAY_NAMES[p.weekday]} ` : '';
  return `${day}${h12}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'} ${zoneAbbr(ms, tz)}`;
};

/** "Mon, Dec 7" (the viewer's date of the start). */
export const nightDay = (night: Pick<Night, 'startAt'>): string =>
  dayLabel(night.startAt);

/**
 * One line for a night: "Mon, Dec 7 · 8:00 – 11:30 PM (8:00 PM ET) · Mythic"
 * (the guild time only when it differs, the title when it has one).
 */
export const nightLine = (night: Night, tz: string): string => {
  const guild = guildTime(night.startAt, tz);
  const title = night.title ? ` · ${night.title}` : '';
  return `${nightDay(night)} · ${timeRange(night)}${guild ? ` (${guild})` : ''}${title}`;
};
