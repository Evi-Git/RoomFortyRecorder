// [RoomFortyRecorder] The cooldown planner's calls to the guild server, through
// the main process (PullDesk.ts actions). Every call answers
// `{ ok: true, data }` or `{ ok: false, error, status? }` and never throws.
import type { Debuff } from './auras/model';
import type { CollabOp, PlanData, PlanListEntry, Timeline } from './model';
import type { ServerBatch } from './sync';

export type Answer<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; signedOut?: boolean };

const ipc = window.electron.ipcRenderer;

export const call = async <T>(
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

export const PLAN_TYPE = 'plan';

export type PlanDocAnswer = DocAnswer<PlanData>;

export type SinceAnswer =
  | { version: number; reset: true }
  | { version: number; batches: ServerBatch[] };

/** Plans that exist, newest week first (both ids, or neither). */
export const listPlans = (encounterId?: number, difficultyId?: number) =>
  call<{ plans: PlanListEntry[] }>({
    action: 'plansList',
    encounterId,
    difficultyId,
  });

/** One boss at one difficulty the guild has pulled (`GET /plans/bosses`). */
export type PlanBoss = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  pulls: number;
  kills: number;
  /** Epoch ms of the newest pull. */
  lastPullAt: number;
  /** A kill with a full log or a saved timeline exists (a plan can be laid out). */
  hasTimeline: boolean;
};

/** `planLook`: this server knows the look fields (missing on an older one). */
export const listBosses = () =>
  call<{ bosses: PlanBoss[]; planLook?: boolean }>({ action: 'planBosses' });

/** The debuffs a boss put on our raiders lately (`GET /plans/debuffs`). */
export const getDebuffs = (encounterId: number, difficultyId: number) =>
  call<{ pulls: number; debuffs: Debuff[] }>({
    action: 'planDebuffs',
    encounterId,
    difficultyId,
  });

/**
 * The aura sound docs that exist; an older server answers 404. `pictures`: this
 * server knows pictures (missing on an older one); in a doc, its rules without a
 * sound.
 */
export const listAuraDocs = () =>
  call<{
    docs: { id: string; rules?: number; pictures?: number; broken?: boolean }[];
    pictures?: boolean;
  }>({
    action: 'auraList',
  });

/** An item from the server's cache (`POST /plans/items`). */
export type PlanItemInfo = {
  name: string;
  /** Icon file name, null when Blizzard has none. */
  icon: string | null;
  /** 'COMMON', 'EPIC'... '' when unknown. */
  quality: string;
  /** Its "Use:" spell, 0 when it has none. */
  useSpellId: number;
};

/**
 * `pending`: ids still being fetched, ask again. `failed`: ids it couldn't look
 * up just now (a server before this field doesn't say). An older server answers 404.
 */
export const getPlanItems = (ids: number[]) =>
  call<{
    items: Record<string, PlanItemInfo>;
    pending: number;
    failed?: number[];
  }>({
    action: 'planItems',
    ids,
  });

/** A raider seen on the boss lately (`GET /plans/roster`). */
export type RosterPlayer = {
  name: string;
  /** From a guild member's linked character with that name; '' when unknown or ambiguous. */
  realm: string;
  /** Class token ("SHAMAN"), '' when unknown. */
  class: string;
  /** Spec id of their newest pull, 0 when unknown. */
  specId: number;
  /** Pulls of this boss and difficulty they were in (the ones looked at). */
  pulls: number;
  /** Epoch ms of the newest. */
  lastSeenAt: number;
  /** The member whose linked character this is, when one is. */
  member: { discordId: string; userName: string } | null;
};

export const getRoster = (encounterId: number, difficultyId: number) =>
  call<{ players: RosterPlayer[] }>({
    action: 'planRoster',
    encounterId,
    difficultyId,
  });

/** One pull that could serve as a plan's boss timeline (`GET /plans/timeline` `pulls`). */
export type TimelinePull = {
  id: string;
  /** Epoch ms. */
  startedAt: number;
  /** 'YYYY-MM-DD'. */
  night: string;
  result: 'kill' | 'wipe';
  /** Seconds. */
  duration: number;
  hasTimeline: boolean;
};

export type TimelineAnswer = {
  timeline: Timeline;
  /** The pull it came from. */
  pull: TimelinePull;
  /** Every pull that could serve (kills and wipes with a full log or a saved timeline), newest first. */
  pulls: TimelinePull[];
};

/**
 * The boss timeline: the newest kill at that difficulty, or `pullId`. No kill
 * with a full log yet answers 404 with the server's message.
 */
export const getTimeline = (
  encounterId: number,
  difficultyId: number,
  pullId?: string | null,
) =>
  call<TimelineAnswer>({
    action: 'planTimeline',
    encounterId,
    difficultyId,
    pullId: pullId ?? undefined,
  });

/** One shared document (collab.mjs) of any type, as `GET /docs/:type/:id` answers it. */
export type DocAnswer<T> = {
  type: string;
  id: string;
  version: number;
  data: T;
  updatedAt: number | null;
  updatedBy: { discordId: string; userName: string } | null;
};

export const getDoc = <T>(type: string, id: string) =>
  call<DocAnswer<T>>({ action: 'docGet', type, id });

export const postDocOps = (
  type: string,
  id: string,
  opId: string,
  baseVersion: number,
  ops: CollabOp[],
) =>
  call<{ version: number }>({
    action: 'docOps',
    type,
    id,
    opId,
    baseVersion,
    ops,
  });

export const docOpsSince = (type: string, id: string, since: number) =>
  call<SinceAnswer>({ action: 'docSince', type, id, since });

export const subscribeDocs = (type: string, ids: string[]) =>
  call<{ docs: { type: string; id: string }[]; refused: unknown[] }>({
    action: 'docSubscribe',
    docs: ids.map((id) => ({ type, id })),
  });

export const unsubscribeDocs = (type: string, ids: string[]) =>
  call<unknown>({
    action: 'docUnsubscribe',
    docs: ids.map((id) => ({ type, id })),
  });

export const getPlanDoc = (id: string) => getDoc<PlanData>(PLAN_TYPE, id);

export const postPlanOps = (
  id: string,
  opId: string,
  baseVersion: number,
  ops: CollabOp[],
) => postDocOps(PLAN_TYPE, id, opId, baseVersion, ops);

export const planOpsSince = (id: string, since: number) =>
  docOpsSince(PLAN_TYPE, id, since);

export const subscribePlans = (ids: string[]) => subscribeDocs(PLAN_TYPE, ids);

export const unsubscribePlans = (ids: string[]) =>
  unsubscribeDocs(PLAN_TYPE, ids);

/**
 * Is the sign-in really over? While it is only being checked again (a changed
 * setting, an outage) requests are answered `signedOut` too, but the live
 * stream is 'off' only after a sign-out, an expired or a refused sign-in.
 */
export const isSignedOut = async () => {
  const answer = await call<{ state: string }>({ action: 'liveStatus' });
  return answer.ok && answer.data.state === 'off';
};

/** A refusal (the server looked at the batch and said no), not a lost connection. */
export const isRefusal = (answer: Answer<unknown>) =>
  !answer.ok &&
  answer.status !== undefined &&
  answer.status >= 400 &&
  answer.status < 500 &&
  answer.status !== 401 &&
  answer.status !== 408 &&
  answer.status !== 429;
