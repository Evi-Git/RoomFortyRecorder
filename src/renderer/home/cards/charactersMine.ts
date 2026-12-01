/**
 * [RoomFortyRecorder] Which guild-server route the Your characters card uses.
 * Pure (the card passes `call` in), so a test can run it.
 *
 * Servers from 1.9.180 answer GET /members/me with the caller's own entry
 * (found by Discord id). Older ones only have the member list, where "me" is
 * the one member with your signed-in display name.
 */
import type { MemberRow } from '../../admin/model';
import { compareVersions, parseVersion } from '../../serverVersion';

export type Mine =
  | { unavailable: true }
  | { unavailable: false; me: MemberRow | null };

export type CardResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

type Call = <T>(
  request: Record<string, unknown>,
) => Promise<
  { ok: true; data: T } | { ok: false; error: string; signedOut?: boolean }
>;

/** The release that added GET /members/me (compare with this, not SERVER_CHANGED_IN, which moves on). */
export const MEMBERS_ME_SINCE = [1, 9, 180];
/** The release that added GET /members. */
export const MEMBERS_SINCE = [1, 9, 178];

// An older server answers "Not found" for a route it doesn't have; main words
// a 404 "Unknown API route" as "not set up on the guild server".
const NOT_FOUND = /^not found\.?$/i;
const OLD_SERVER = /not set up on the guild server/i;
const noSuchRoute = (error: string) =>
  NOT_FOUND.test(error.trim()) || OLD_SERVER.test(error);

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when the server (a version string, or null when unknown) is known to be older than `since`. */
export const olderThan = (server: string | null, since: number[]) => {
  const v = parseVersion(server);
  return v !== null && compareVersions(v, since) < 0;
};

/**
 * `useMe` is true when the server is at 1.9.180 or newer, or its version
 * isn't known (it then tries the new route and falls back on a 404).
 */
export const loadMine = async (
  call: Call,
  userName: string,
  useMe: boolean,
): Promise<CardResult<Mine>> => {
  const unavailable = (r: { ok: false; error: string; signedOut?: boolean }) =>
    noSuchRoute(r.error) || r.signedOut === true;

  if (useMe) {
    const r = await call<MemberRow>({ action: 'membersMe' });
    if (r.ok) return { ok: true, data: { unavailable: false, me: r.data } };
    if (r.signedOut === true) return { ok: true, data: { unavailable: true } };
    if (!noSuchRoute(r.error)) return { ok: false, error: r.error };
    // An older server: fall through to the member list.
  }

  const r = await call<{ members: MemberRow[] }>({ action: 'members' });
  if (r.ok) {
    // Display names aren't unique: if two members share the name, don't guess.
    const mine = r.data.members.filter((m) => sameName(m.userName, userName));
    return {
      ok: true,
      data: { unavailable: false, me: mine.length === 1 ? mine[0] : null },
    };
  }
  if (unavailable(r)) return { ok: true, data: { unavailable: true } };
  return { ok: false, error: r.error };
};
