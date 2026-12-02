// [RoomFortyRecorder] The cooldown planner's calls to the guild server, through
// the main process (PullDesk.ts actions). Every call answers
// `{ ok: true, data }` or `{ ok: false, error, status? }` and never throws.
import type { CollabOp, PlanData, PlanListEntry, Timeline } from './model';
import type { ServerBatch } from './sync';

export type Answer<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; signedOut?: boolean };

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

export const PLAN_TYPE = 'plan';

export type PlanDocAnswer = {
  type: string;
  id: string;
  version: number;
  data: PlanData;
  updatedAt: number | null;
  updatedBy: { discordId: string; userName: string } | null;
};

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

export const listBosses = () =>
  call<{ bosses: PlanBoss[] }>({ action: 'planBosses' });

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

export const getPlanDoc = (id: string) =>
  call<PlanDocAnswer>({ action: 'docGet', type: PLAN_TYPE, id });

export const postPlanOps = (
  id: string,
  opId: string,
  baseVersion: number,
  ops: CollabOp[],
) =>
  call<{ version: number }>({
    action: 'docOps',
    type: PLAN_TYPE,
    id,
    opId,
    baseVersion,
    ops,
  });

export const planOpsSince = (id: string, since: number) =>
  call<SinceAnswer>({ action: 'docSince', type: PLAN_TYPE, id, since });

export const subscribePlans = (ids: string[]) =>
  call<{ docs: { type: string; id: string }[]; refused: unknown[] }>({
    action: 'docSubscribe',
    docs: ids.map((id) => ({ type: PLAN_TYPE, id })),
  });

export const unsubscribePlans = (ids: string[]) =>
  call<unknown>({
    action: 'docUnsubscribe',
    docs: ids.map((id) => ({ type: PLAN_TYPE, id })),
  });

/** A refusal (the server looked at the batch and said no), not a lost connection. */
export const isRefusal = (answer: Answer<unknown>) =>
  !answer.ok &&
  answer.status !== undefined &&
  answer.status >= 400 &&
  answer.status < 500 &&
  answer.status !== 401 &&
  answer.status !== 408 &&
  answer.status !== 429;
