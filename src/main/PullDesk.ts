import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { app } from 'electron';
import { promisify } from 'util';
import axios from 'axios';
import ConfigService from 'config/ConfigService';
import CloudClient from 'storage/CloudClient';
import { METER_RULES_VERSION } from 'parsing/MeterRules';
import PullLogCapture, {
  CapturedPull,
  PullingSignal,
} from 'parsing/PullLogCapture';
import PullBackfill, { BossPercentHint, uploadFullLog } from './PullBackfill';
import { BACKFILL_BUSY_RETRY_MS, backfillDecision } from './backfillSchedule';
import { NOT_SIGNED_IN_CODE, sendWithRetry, sleep } from './pullUploadClient';
import {
  classifyReportPut,
  enqueue,
  isRetryable,
  mayShowStatus,
  NOT_READY_CODE,
  prune,
  QueueEntry,
  takeNext,
} from './pullUploadRetry';
import {
  createSingleFlight,
  gunzipsCleanly,
  isStaleTemp,
  retryOperation,
  judgeCachedBytes,
  looksLikeGzip,
  tempPathFor,
} from './fullLogCache';
import { makeCoachClip } from './CoachClip';
import { PullUploadState, RendererVideo } from './types';
import { send } from './main';
import LiveEvents from './LiveEvents';
import { createSelfReporter } from './selfReport';
import { permissionsBody } from './permissionsBody';
import { attendanceQuery } from './attendanceQuery';
import { LOOT_PATH } from './lootPath';
import { cloudService } from './cloudService';

/**
 * [RoomFortyRecorder] Pull desk, app side.
 *
 * 1. Capture: every retail combat log line passes through PullLogCapture,
 *    which keeps a filtered copy of each raid pull.
 * 2. Upload: when a pull ends, ask the guild server whether this PC should
 *    upload it (only the first raider to ask does), then send the gzipped
 *    slice. The server writes the report and posts it to Discord.
 * 3. Pull desk page: the renderer asks for reports and boss settings
 *    through the 'pullDesk' IPC channel; this side makes the HTTP calls so
 *    the Discord session token stays in the main process.
 */

const gzip = promisify(zlib.gzip);

// Wait this long after ENCOUNTER_END before claiming, so the recorder's
// encounter-specific boss % has been reported.
const CLAIM_DELAY_MS = 1500;

type ClaimResponse = {
  skip?: boolean;
  pullId?: string;
  upload?: boolean;
  // Come back after this long: the server is collecting claims.
  waitMs?: number;
  // Someone else was chosen; check once more in case they never upload.
  standby?: boolean;
  // /backfill only: the server already has the pull's full log.
  hasFull?: boolean;
};

// If the raider chosen to upload hasn't after this long, the server hands
// the pull to the next best log.
const STANDBY_CHECK_MS = 70 * 1000;

// The server matches a /claim to its pull within 120 s of the pull's first
// claim (by when the claim arrives, not by when the pull started). Past this,
// a claim could start a second copy of the pull, so we use /backfill, which
// matches on the pull's real start time.
const CLAIM_SAFE_MS = 100 * 1000;
// Retries of one claim request stay inside that window.
const CLAIM_RETRY_MS = 60 * 1000;
// Thrown when a claim would have to go through /backfill but must not.
const TOO_LATE_CODE = 'TOO_LATE';

// Automatic backfill from saved combat logs.
// While pulls wait for the guild server, try again this often.
const WAITING_RETRY_MS = 2 * 60 * 1000;

const AUTO_BACKFILL_FIRST_MS = 2 * 60 * 1000;
const AUTO_BACKFILL_EVERY_MS = 30 * 60 * 1000;

/** A short reason for a failed request, for raiders to read. */
const describe = (error: unknown) => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const reason = (error.response?.data as { error?: string } | undefined)
      ?.error;
    if (status)
      return `Guild server answered ${status}${reason ? `: ${reason}` : ''}`;
    return 'Could not reach the guild server';
  }
  return String((error as Error)?.message ?? error);
};

export type PullDeskRequest =
  | { action: 'config' }
  | { action: 'list'; days?: number }
  | { action: 'report'; id: string }
  | { action: 'meters'; id: string }
  | { action: 'metersTrends'; encounterId: number; difficultyId?: number }
  | { action: 'reanalyze'; id: string }
  | { action: 'boss'; encounterId: number }
  | { action: 'setNote'; encounterId: number; note: string }
  | { action: 'setAvoidable'; encounterId: number; spells: number[] }
  | { action: 'setChannel'; encounterId: number; channelId: string }
  | { action: 'nights' }
  | { action: 'season' }
  | { action: 'topLogs' }
  | {
      action: 'topRankings';
      encounterId: number;
      difficultyId: number;
      specId: number;
      region?: string;
      /** Ask again after the rankings failed (clears the server's memory of it). */
      retry?: boolean;
    }
  | {
      action: 'topRetry';
      rows: { code: string; fight: number; name: string }[];
    }
  | {
      action: 'topTrial';
      code: string;
      fight: number;
      name: string;
      metric: 'dps' | 'hps';
    }
  | { action: 'topCrawl' }
  | { action: 'topOurs'; encounterId: number; difficultyId: number }
  | { action: 'night'; night: string; leftOut?: string[] }
  | { action: 'fullLog'; id: string }
  | {
      action: 'progression';
      encounterId: number;
      difficultyId?: number;
      phase?: 'progression' | 'reclear';
      exclude?: string[];
    }
  | { action: 'setKilledBefore'; encounterId: number; on: boolean }
  | { action: 'importWcl'; reports: string[] }
  | { action: 'importGuild' }
  | {
      action: 'importScan';
      name: string;
      realm: string;
      region: string;
      months: number;
    }
  | { action: 'importTier'; codes: string[] }
  | { action: 'setProgressionList'; shown: string[] }
  | { action: 'journalBoss'; encounterId: number; difficultyId?: number }
  | {
      action: 'journalSpell';
      spellId: number;
      encounterId?: number;
      difficultyId?: number;
      name?: string;
    }
  | { action: 'journalSpells'; ids: number[]; difficultyId?: number }
  | { action: 'journalItems'; ids: number[] }
  | { action: 'spellNames'; ids: number[] }
  | { action: 'talentTree'; specId: number }
  | { action: 'wclFights'; report: string }
  | {
      action: 'wclTable';
      report: string;
      fight: number;
      type: string;
      source?: number | null;
      view?: string;
      hostility?: string;
    }
  | {
      action: 'avoidableToggle';
      encounterId: number;
      spellId: number;
      name?: string;
      on: boolean;
    }
  | { action: 'setJournalId'; encounterId: number; journalId: string }
  | { action: 'logFiles' }
  | { action: 'scanLog'; file: string }
  | {
      action: 'backfillLog';
      file: string;
      bosses: string[];
      hints: BossPercentHint[];
    }
  | { action: 'backfillStatus' }
  | { action: 'backfillNow' }
  | { action: 'watcher' }
  | {
      action: 'setWatcher';
      settings: {
        guilds?: { name: string; realm: string; region: string }[];
        zoneName?: string;
        frozen?: boolean;
      };
    }
  | { action: 'watcherCrawl' }
  | { action: 'watcherStop' }
  | { action: 'coachConfig' }
  | {
      action: 'setPersonalChannels';
      mapping: { discordId: string; name: string; channelId: string }[];
    }
  | {
      action: 'sendClip';
      // The recording, and where to read it from (local path or cloud URL).
      video: RendererVideo;
      source: string;
      at: number;
      channelId: string;
      note: string;
      title: string;
    }
  | { action: 'flags'; days?: number }
  | { action: 'addFlag'; streamer: string; at: number; note?: string }
  | { action: 'editFlag'; id: string; note: string }
  | { action: 'deleteFlag'; id: string }
  | { action: 'permissionsMe' }
  | { action: 'permissions' }
  | { action: 'permissionMembers' }
  | { action: 'signOutMember'; discordId: string }
  | { action: 'removeMember'; discordId: string }
  | {
      action: 'setPermissions';
      buckets: unknown[];
      roleMap: Record<string, string>;
      // { [discord role name, lower case]: bucket id }; left out = unchanged.
      grantOnly?: Record<string, string>;
    }
  | { action: 'resetPermissions' }
  // The value is a bucket id (the name `role` is kept for compatibility).
  | { action: 'setViewAs'; role: string | null }
  | {
      action: 'setMemberOverrides';
      discordId: string;
      overrides: Record<string, boolean | null>;
    }
  | { action: 'members' }
  | { action: 'membersMe' }
  | {
      action: 'setMemberCharacters';
      discordId: string;
      add?: { name: string; realm: string; region?: string }[];
      remove?: string[];
    }
  | { action: 'audit'; before?: number; limit?: number; actionFilter?: string }
  | { action: 'plansList'; encounterId?: number; difficultyId?: number }
  | { action: 'planBosses' }
  | { action: 'planDebuffs'; encounterId: number; difficultyId: number }
  | { action: 'auraList' }
  | { action: 'boardsList' }
  | { action: 'boardPeople' }
  | { action: 'boardPic'; name: string }
  | { action: 'boardPicUpload'; data: string }
  | { action: 'planItems'; ids: number[] }
  | { action: 'planRoster'; encounterId: number; difficultyId: number }
  | { action: 'rosterReport' }
  | { action: 'rosterRefresh'; keys?: string[] }
  | { action: 'rosterCharacters' }
  | { action: 'calendarAttendance'; from: number; to: number }
  | {
      action: 'loot';
      method: 'get' | 'post' | 'delete';
      /** Below /loot, e.g. '/table', '/sims/preview' (checked by LOOT_PATH). */
      path: string;
      body?: unknown;
    }
  | {
      action: 'planTimeline';
      encounterId: number;
      difficultyId: number;
      pullId?: string;
    }
  | { action: 'docGet'; type: string; id: string }
  | {
      action: 'docOps';
      type: string;
      id: string;
      opId: string;
      baseVersion: number;
      ops: unknown[];
    }
  | { action: 'docSince'; type: string; id: string; since: number }
  | { action: 'docSubscribe'; docs: { type: string; id: string }[] }
  | { action: 'docUnsubscribe'; docs: { type: string; id: string }[] }
  | { action: 'liveStatus' }
  | { action: 'settings' }
  | { action: 'setSettings'; combatPotions: string[] }
  | { action: 'analyzePresets' }
  | { action: 'serverHealth' }
  | { action: 'serverUpdateStatus' }
  | { action: 'serverUpdateStart' }
  | { action: 'uploadState' }
  | { action: 'setAnalyzePreset'; specId: number; widgets: unknown[] }
  | { action: 'clearAnalyzePreset'; specId: number };

export type PullDeskResponse =
  | { ok: true; data: unknown }
  // `status`: the guild server's HTTP status, when it answered (wave 2b).
  | { ok: false; error: string; signedOut?: boolean; status?: number };

/** A map picture's name on the guild server, and the biggest it takes. */
const BOARD_PIC_NAME = /^[a-f0-9]{64}\.(png|jpg|webp)$/;
const BOARD_PIC_BYTES = 3 * 1024 * 1024;

export default class PullDesk {
  private static instance: PullDesk;

  private cfg = ConfigService.getInstance();

  private capture = new PullLogCapture(
    (pull) => this.onPullFinished(pull),
    () => this.cfg.get<boolean>('pullDeskUpload'),
    app.getVersion(),
    (state, pull) => this.sendPulling(state, pull),
  );

  /** An encounter has started in the combat log and not ended yet. */
  public get isCapturing() {
    return this.capture.capturing;
  }

  // Pulls from saved combat log files: automatic, and the manual
  // "Upload from combat log".
  private backfill = new PullBackfill(
    () => this.cfg.get<string>('retailLogPath'),
    () => this.cfg.get<string>('storagePath'),
    path.join(app.getPath('userData'), 'pull-backfill.json'),
  );

  // Tells the server which character this PC played (once per character).
  private selfReporter = createSelfReporter({
    post: (body) =>
      CloudClient.getInstance().pullDeskRequest(
        'post',
        '/me/characters',
        body,
        { area: 'members' },
      ),
    log: (message) => console.warn(message),
  });

  // Boss % from the recorder's encounter logic, by encounter ID.
  private bossPercents = new Map<number, number>();

  // What happened to this PC's last pull upload (shown under Send my Logs).
  private lastUpload: PullUploadState | null = null;

  /**
   * Show a pull's upload status. Pulls can overlap and a retry of an older
   * one can finish after a newer one has started, so an update for an older
   * pull than the one shown is ignored: the line always describes the newest
   * pull.
   */
  private setUpload(
    pull: CapturedPull,
    state: PullUploadState['state'],
    extra: {
      error?: string;
      attempt?: number;
      full?: PullUploadState['full'];
    } = {},
  ) {
    const shown =
      this.lastUpload?.startedAt !== undefined
        ? { startedAt: this.lastUpload.startedAt }
        : null;
    if (!mayShowStatus(shown, { startedAt: pull.startedAt })) return;
    this.lastUpload = {
      state,
      encounterName: pull.encounterName,
      difficultyId: pull.difficultyId,
      result: pull.result ? 'kill' : 'wipe',
      at: Date.now(),
      startedAt: pull.startedAt,
      ...extra,
    };
    send('pullDeskUploadState', this.uploadState());
  }

  // Pulls that finished while the guild server was unreachable, oldest first.
  private waiting: QueueEntry<CapturedPull>[] = [];

  private flushing = false;

  private watchingSignIn = false;

  // The session and Discord account PullDesk last saw connected, so an account
  // switch drops queued pulls from the old account and resets self-reporting.
  private sessionKey: string | null = null;

  private sessionUser = '';

  // Bumped on every setViewAs call and sign-out so an older in-flight switch
  // cannot overwrite a newer choice or re-enable view-as after sign-out.
  private viewAsSeq = 0;

  // A pull's boss % is taken once, so a pull sent again later keeps it.
  private pullBoss = new WeakMap<CapturedPull, number | undefined>();

  // Waiting pulls hold only the filtered log: their full log is left to the
  // automatic backfill, so up to 20 of them don't pin ~10 MB each.
  private slimmed = new WeakSet<CapturedPull>();

  private flushTimer: NodeJS.Timeout | null = null;

  /** This pull's boss %, taken from the recorder's report the first time. */
  private bossFor(pull: CapturedPull) {
    if (!this.pullBoss.has(pull)) {
      this.pullBoss.set(pull, this.bossPercents.get(pull.encounterId));
      this.bossPercents.delete(pull.encounterId);
    }
    return this.pullBoss.get(pull);
  }

  // Pull requests running right now (not counting waits between retries).
  private sending = 0;

  /** A pull's log is being sent: quitting now would lose it. */
  public get pullUploadsInFlight() {
    return this.sending;
  }

  /** The last pull upload and the last automatic backfill. */
  public uploadState() {
    return {
      last: this.lastUpload,
      backfill: this.backfill.lastAuto,
      backfillFailure: this.backfill.lastFailure,
    };
  }

  /**
   * Why the app is busy right now, or null (see busy.ts, which sets this: it
   * imports PullDesk, so PullDesk can't import it back without a cycle that
   * also drags the recorder into anything that loads the pull desk).
   */
  private static busyCheck: () => string | null = () => null;

  static setBusyCheck(check: () => string | null) {
    PullDesk.busyCheck = check;
  }

  static getInstance() {
    if (!PullDesk.instance) PullDesk.instance = new PullDesk();
    return PullDesk.instance;
  }

  constructor() {
    this.watchSignIn();

    // Automatic backfill: shortly after start, then every half hour. Only
    // with "Send my Logs" on, and never during a pull.
    let retry: NodeJS.Timeout | undefined;
    const tick = () => {
      const decision = backfillDecision({
        enabled: this.cfg.get<boolean>('pullDeskUpload') !== false,
        capturing: this.capture.capturing,
        busyReason: PullDesk.busyCheck(),
      });
      if (decision === 'skip') return;
      if (decision === 'later') {
        // Parsing saved logs would compete with a recording or an upload:
        // look again in a minute (one waiting retry at a time).
        retry ??= setTimeout(() => {
          retry = undefined;
          tick();
        }, BACKFILL_BUSY_RETRY_MS);
        return;
      }
      this.runAutoBackfill();
    };
    setTimeout(tick, AUTO_BACKFILL_FIRST_MS);
    setInterval(tick, AUTO_BACKFILL_EVERY_MS);
  }

  /** One automatic backfill pass (the schedule's, or the "Try now" button). */
  private runAutoBackfill() {
    this.backfill
      .auto(() => this.capture.capturing)
      .then(() => {
        if (this.backfill.lastAuto?.uploaded) send('pullDeskUpdated');
        send('pullDeskUploadState', this.uploadState());
      })
      .catch((error) =>
        console.warn('[PullDesk] Automatic backfill failed', String(error)),
      )
      .finally(() => send('pullDeskUploadState', this.uploadState()));
  }

  /** Raw combat log line from the retail log watcher. */
  public onLogLine(line: string) {
    try {
      this.capture.onLine(line);
    } catch (error) {
      // Never let the pull desk break log handling for recording.
      console.warn('[PullDesk] Capture failed on a line', String(error));
    }
  }

  /** Called by the log handler as a raid encounter ends. */
  public reportBossPercent(encounterId: number, percent: number) {
    if (Number.isFinite(percent)) this.bossPercents.set(encounterId, percent);
  }

  // The guild server holds its own sims back while a pull runs. Fire and
  // forget: an older server has no such route.
  private sendPulling(state: 'start' | 'end', pull: PullingSignal) {
    (async () =>
      CloudClient.getInstance().pullDeskRequest('post', '/pulling', {
        state,
        ...pull,
      }))().catch(() => {});
  }

  private onPullFinished(pull: CapturedPull) {
    const finishedAt = Date.now();
    setTimeout(() => {
      this.send(pull, finishedAt).catch((error) => {
        console.warn('[PullDesk] Pull upload failed', String(error));
        this.setUpload(pull, 'failed', { error: describe(error) });
      });
    }, CLAIM_DELAY_MS);
  }

  /** Runs one request, counting it as in flight while it runs. */
  private async inFlight<T>(request: () => Promise<T>): Promise<T> {
    this.sending += 1;
    try {
      return await request();
    } finally {
      this.sending -= 1;
    }
  }

  /**
   * upload(), plus what to do when the guild server can't be reached: wait
   * for it (a short while later) rather than drop the pull.
   */
  private async send(
    pull: CapturedPull,
    finishedAt: number,
    fromQueue = false,
  ) {
    // Before any wait, so a pull that waits keeps its own boss %, not the
    // next wipe's.
    this.bossFor(pull);
    try {
      await this.upload(pull, fromQueue);
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (code === NOT_READY_CODE) {
        this.queuePull(pull, finishedAt, true);
      } else if (code === NOT_SIGNED_IN_CODE) {
        console.info('[PullDesk] Not signed in to the guild server, skipping');
        this.setUpload(pull, 'notSignedIn');
      } else if (
        isRetryable(error) &&
        !(error as { noRequeue?: boolean }).noRequeue
      ) {
        // The retries ran out on network trouble or a 5xx while the sign-in
        // still says connected: hold the pull and try again in a while.
        this.queuePull(pull, finishedAt, false);
      } else {
        throw error;
      }
    }
  }

  /**
   * Hold a pull until the guild server is back (2 h, 20 pulls at most). It
   * keeps its original time, so putting it back never extends its 2 hours.
   * `soon`: the connection was down a moment ago, so if it is up again, send
   * now rather than wait for the timer.
   */
  private queuePull(pull: CapturedPull, finishedAt: number, soon: boolean) {
    let item = pull;
    if (!this.slimmed.has(pull)) {
      item = { ...pull, full: Promise.resolve(null) };
      this.slimmed.add(item);
      this.pullBoss.set(item, this.pullBoss.get(pull));
    }
    const { queue, dropped } = enqueue(
      this.waiting,
      { at: finishedAt, item },
      Date.now(),
    );
    this.waiting = queue;
    dropped.forEach((entry) => {
      console.info('[PullDesk] Dropped a waiting pull (too old or too many)');
      this.setUpload(entry.item, 'failed', {
        error: 'the guild server was out of reach for too long',
      });
    });
    if (!queue.some((entry) => entry.item === item)) return;
    console.info(
      `[PullDesk] Guild server not reachable: ${queue.length} pull(s) waiting`,
    );
    this.setUpload(item, 'queued');
    this.watchSignIn();
    this.startFlushTimer();
    if (soon && CloudClient.getInstance().pullDeskReady()) {
      // 'connected' may have fired before anyone was listening.
      this.flushWaiting().catch((error) =>
        console.warn('[PullDesk] Sending waiting pulls failed', String(error)),
      );
    }
  }

  /** While pulls wait, look again every 2 min (the sign-in may not notice). */
  private startFlushTimer() {
    if (this.flushTimer) return;
    this.flushTimer = setInterval(() => {
      const { queue, dropped } = prune(this.waiting, Date.now());
      this.waiting = queue;
      dropped.forEach((entry) =>
        this.setUpload(entry.item, 'failed', {
          error: 'the guild server was out of reach for too long',
        }),
      );
      if (!this.waiting.length) {
        if (this.flushTimer) clearInterval(this.flushTimer);
        this.flushTimer = null;
        return;
      }
      if (!CloudClient.getInstance().pullDeskReady()) return;
      this.flushWaiting().catch((error) =>
        console.warn('[PullDesk] Sending waiting pulls failed', String(error)),
      );
    }, WAITING_RETRY_MS);
    this.flushTimer.unref();
  }

  private clearWaiting() {
    this.waiting = [];
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private markQueuedNotSignedIn() {
    const startedAt = this.lastUpload?.startedAt;
    const entry = this.waiting.find((e) => e.item.startedAt === startedAt);
    if (entry && this.lastUpload?.state === 'queued') {
      this.setUpload(entry.item, 'notSignedIn');
    }
  }

  private watchSignIn() {
    if (this.watchingSignIn) return;
    this.watchingSignIn = true;
    const client = CloudClient.getInstance();
    const apply = (state: string) => {
      if (state === 'connected') {
        const target = client.liveTarget();
        const key = target ? `${target.url}|${target.authorization}` : null;
        const user = client.currentUser;
        if (this.sessionUser && user && this.sessionUser !== user) {
          // Different Discord account: don't upload the previous user's pulls.
          this.clearWaiting();
          this.selfReporter.reset();
          this.viewAsSeq += 1;
        } else if (this.sessionKey && key && this.sessionKey !== key) {
          this.selfReporter.reset();
          this.viewAsSeq += 1;
        }
        if (key) this.sessionKey = key;
        if (user) this.sessionUser = user;
        if (this.waiting.length) {
          this.flushWaiting().catch((error) =>
            console.warn(
              '[PullDesk] Sending waiting pulls failed',
              String(error),
            ),
          );
        }
      } else if (state === 'signedOut' || state === 'off') {
        // Explicit sign-out: drop queued pulls and per-session state so a
        // later account on the same PC can't inherit them.
        this.markQueuedNotSignedIn();
        this.clearWaiting();
        this.selfReporter.reset();
        this.sessionKey = null;
        this.sessionUser = '';
        this.viewAsSeq += 1;
      } else if (state === 'expired' || state === 'refused') {
        // Needs the user now; they stay queued in case it's fixed in time.
        this.markQueuedNotSignedIn();
        this.selfReporter.reset();
        this.viewAsSeq += 1;
      }
    };
    client.onSignInChange((next) => apply(next.state));
    apply(client.signInSnapshot().state);
  }

  /** The guild server is back: send waiting pulls, oldest first, one by one. */
  private async flushWaiting() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const client = CloudClient.getInstance();
      // Each waiting pull is tried once per pass: one that fails again is
      // put back (with its original time) and waits for the next pass.
      const tried = new Set<CapturedPull>();
      while (client.pullDeskReady()) {
        const taken = takeNext(this.waiting, Date.now(), tried);
        this.waiting = taken.queue;
        taken.dropped.forEach((entry) => {
          console.info('[PullDesk] Dropped a waiting pull (too old)');
          this.setUpload(entry.item, 'failed', {
            error: 'the guild server was out of reach for too long',
          });
        });
        if (!taken.next) break;
        const { item, at } = taken.next;
        tried.add(item);
        console.info(
          `[PullDesk] Guild server is back: sending ${item.encounterName} (${this.waiting.length} more waiting)`,
        );
        try {
          await this.send(item, at, true);
        } catch (error) {
          console.warn('[PullDesk] Pull upload failed', String(error));
          this.setUpload(item, 'failed', { error: describe(error) });
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  /**
   * Send one pull. Throws an error coded NOT_READY (guild server unreachable)
   * or NOT_SIGNED_IN (the user has to sign in) for `send` to handle.
   *
   * `lateSend` is for a pull that waited for the connection: it asks the
   * server through /backfill, which finds the pull by its start time, instead
   * of /claim, which would start a second copy of it this long after.
   */
  private async upload(pull: CapturedPull, lateSend = false) {
    const client = CloudClient.getInstance();

    if (!client.pullDeskReady()) {
      // A re-check after a 401 or a retry may be running: wait for it (up to
      // 30 s) rather than treat a brief gap as being signed out.
      await client.waitForSignIn(30_000);
    }

    if (!client.pullDeskReady()) {
      const { state } = client.signInSnapshot();
      // Offline or still connecting: we expect to be back, so wait for it.
      // Expired, refused or signed out needs the user.
      throw Object.assign(new Error('The guild server is not ready'), {
        code:
          state === 'offline' || state === 'connecting'
            ? NOT_READY_CODE
            : NOT_SIGNED_IN_CODE,
      });
    }
    this.setUpload(pull, 'waiting');

    const bossPercent = this.bossFor(pull);

    // /claim only matches a pull within 120 s of its first claim reaching the
    // server, so the route is chosen for each attempt, counting from when we
    // first sent one (an attempt can reach the server and still time out).
    const started = Date.now();
    const retrying = (info: { attempt: number; kind: string }) =>
      this.setUpload(pull, 'retrying', { attempt: info.attempt });

    const ask = async (options: { claimOnly?: boolean } = {}) => {
      const body = {
        encounterId: pull.encounterId,
        encounterName: pull.encounterName,
        difficultyId: pull.difficultyId,
        duration: pull.duration,
        result: pull.result,
        startedAt: pull.startedAt,
        bossPercent: pull.result ? 0 : bossPercent,
        rules: METER_RULES_VERSION,
      };
      let failed = false;
      const claim = await sendWithRetry(
        client,
        'Claim',
        () => {
          const late = lateSend || Date.now() - started > CLAIM_SAFE_MS;
          if (late && options.claimOnly) {
            throw Object.assign(new Error('Too late to claim'), {
              code: TOO_LATE_CODE,
            });
          }
          return client.pullDeskRequest<ClaimResponse>(
            'post',
            late ? '/backfill' : '/claim',
            late ? body : { ...body, lines: pull.lineCount },
          );
        },
        {
          maxElapsedMs: CLAIM_RETRY_MS,
          onRetry: (info) => {
            failed = true;
            retrying(info);
          },
        },
      );
      if (failed) this.setUpload(pull, 'waiting');
      return claim;
    };

    let claim = await ask();

    if (!lateSend) {
      // The server collects every raider's claim for a few seconds, then
      // picks the most complete log.
      for (let tries = 0; claim.waitMs && tries < 5; tries++) {
        await sleep(Math.min(claim.waitMs, 10000));
        claim = await ask();
      }

      // Another raider was picked; check once more in case they never upload.
      // Never through /backfill: if it would be late, leave it. The server
      // lists a chosen raider's stale claim for backfill after 10 min, so
      // another raider's automatic check covers a raider who never uploads.
      if (!claim.upload && claim.standby) {
        const lateBy = Date.now() + STANDBY_CHECK_MS - started;
        if (lateBy <= CLAIM_SAFE_MS) {
          await sleep(STANDBY_CHECK_MS);
          try {
            claim = await ask({ claimOnly: true });
          } catch (error) {
            // Too late, or the re-check itself failed: keep the answer we
            // had (another raider's log), rather than queue this pull and
            // send it again through /backfill.
            if ((error as { code?: unknown })?.code !== TOO_LATE_CODE) {
              console.info(
                '[PullDesk] Standby re-check failed; keeping the earlier answer',
                String(error),
              );
            }
          }
        }
      }
    }

    if (claim.skip) {
      console.info('[PullDesk] Server does not track this difficulty');
      this.setUpload(pull, 'skipped');
      return;
    }

    if (claim.waitMs && !claim.upload) {
      // Still collecting after every retry: the automatic backfill checks
      // this pull again once the log file is finished.
      console.info('[PullDesk] Server still deciding; backfill will check');
      this.setUpload(pull, 'undecided');
      return;
    }

    if (!claim.upload || !claim.pullId) {
      console.info('[PullDesk] Another raider is uploading this pull');
      this.setUpload(pull, 'otherRaider');
      // The server knows us now, whoever uploads: link our character too.
      void this.selfReporter.report(pull.self);
      return;
    }
    const { pullId } = claim;
    this.setUpload(pull, 'uploading');

    const body = await gzip(Buffer.from(pull.log, 'utf8'));
    console.info(
      `[PullDesk] Uploading pull ${pullId}:`,
      `${(pull.log.length / 1e6).toFixed(1)} MB filtered,`,
      `${(body.length / 1e6).toFixed(2)} MB gzipped`,
    );

    // Only repeated when nothing reached the server (connection refused or
    // dropped, 429, 502/503/504). After a timeout or a plain 500 the server
    // may have stored the log and still be analysing it, and a second PUT
    // would run a second analysis and a second Discord post: that is not
    // retried, and the pull is not queued; the automatic backfill sends it if
    // the server didn't keep it.
    let result;
    try {
      result = await sendWithRetry(
        client,
        `Pull report ${pullId}`,
        () =>
          this.inFlight(() =>
            client.pullDeskRequest<{ status: string }>(
              'put',
              `/pulls/${encodeURIComponent(pullId)}/log?rules=${METER_RULES_VERSION}`,
              body,
              { contentType: 'application/gzip', timeout: 120000 },
            ),
          ),
        { onRetry: retrying, classify: classifyReportPut },
      );
    } catch (error) {
      if (classifyReportPut(error) !== 'retry') {
        Object.assign(error as object, { noRequeue: true });
      }
      throw error;
    }

    console.info('[PullDesk] Pull report', result.status);
    void this.selfReporter.report(pull.self);
    // "sent" means the report is in (that is what makes the pull show up);
    // the full log for the Logs page follows and has its own status.
    this.setUpload(pull, 'sent', { full: 'sending' });
    send('pullDeskUpdated');
    if (this.slimmed.has(pull)) {
      // It waited for the connection, and its full log was let go to save
      // memory: the automatic check sends it from the saved combat log.
      this.setUpload(pull, 'sent', { full: 'later' });
      send('pullDeskUpdated');
      return;
    }
    // A re-send for newer meters rules: the server has the full log already.
    const full = claim.hasFull
      ? 'sent'
      : await uploadFullLog(client, pullId, pull, (request) =>
          this.inFlight(request),
        );
    this.setUpload(pull, 'sent', {
      full: full === 'refused' ? 'refused' : full,
    });
    if (full === 'failed' || full === 'refused') {
      console.warn(
        `[PullDesk] Full log for pull ${pullId} not sent; ${full === 'failed' ? 'the automatic backfill sends it later' : 'the server refused it'}`,
      );
    }
    send('pullDeskUpdated');
  }

  private iconFlight = new Map<
    string,
    Promise<{ bytes: Uint8Array; type: string } | null>
  >();

  // Confirmed 404 misses (every source answered 404, e.g. missing wclboss-*
  // portraits) stay cached for 24 h so the renderer's 60 s outage retry doesn't
  // repeatedly ask the server and CDNs. Transport/5xx/timeout failures are NOT
  // recorded here.
  private static readonly ICON_NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;

  private iconNotFoundUntil = new Map<string, number>();

  /**
   * A spell icon's image bytes: from userData/icons-v2, else the guild
   * server's icon cache (which may serve an HD pack), else Blizzard's or
   * Wowhead's image servers directly. Kept on disk for good. Never takes
   * more than 30 s.
   */
  private iconBytes(rawName: string) {
    const name = rawName.toLowerCase();
    if (!/^[a-z0-9_-]{1,120}$/.test(name)) return Promise.resolve(null);
    const notFoundUntil = this.iconNotFoundUntil.get(name);
    if (notFoundUntil !== undefined && Date.now() < notFoundUntil) {
      return Promise.resolve(null);
    }
    const known = this.iconFlight.get(name);
    if (known) return known;
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    const job = Promise.race([
      this.loadIcon(name),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          console.warn(`[SpellIcons] Image ${name} timed out after 30 s`);
          resolve(null);
        }, 30000);
      }),
    ]).then((image) => {
      clearTimeout(timer);
      const ms = Date.now() - started;
      if (!image || ms > 3000) {
        console.info(
          `[SpellIcons] Image ${name}: ${image ? 'found' : 'not found'} in ${ms} ms`,
        );
      }
      return image;
    });
    this.iconFlight.set(name, job);
    job.finally(() => this.iconFlight.delete(name));
    return job;
  }

  /** The rficon:// protocol: a fresh Response per request (no clones). */
  public async icon(rawName: string): Promise<Response> {
    const image = await this.iconBytes(rawName);
    if (!image) return new Response(null, { status: 404 });
    return new Response(Buffer.from(image.bytes), {
      headers: { 'Content-Type': image.type },
    });
  }

  /** The same image as a data: URL, for the renderer over IPC. */
  public async iconDataUrl(rawName: string): Promise<string | null> {
    const image = await this.iconBytes(rawName);
    if (!image) return null;
    return `data:${image.type};base64,${Buffer.from(image.bytes).toString('base64')}`;
  }

  private async loadIcon(
    name: string,
  ): Promise<{ bytes: Uint8Array; type: string } | null> {
    const types: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      webp: 'image/webp',
    };
    const kind = (b: Uint8Array) => {
      if (b[0] === 0x89 && b[1] === 0x50) return 'png';
      if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
      if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45)
        return 'webp';
      return null;
    };
    const reply = (bytes: Uint8Array, ext: string) => ({
      bytes,
      type: types[ext],
    });
    // icons-v2: icons-pack PNGs saved before 1.9.48 could be invisible.
    const dir = path.join(app.getPath('userData'), 'icons-v2');
    const save = async (bytes: Uint8Array, ext: string) => {
      try {
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.writeFile(path.join(dir, `${name}.${ext}`), bytes);
        // Only one copy per icon (an HD PNG replaces an older JPG).
        await Promise.all(
          Object.keys(types)
            .filter((e) => e !== ext)
            .map((e) =>
              fs.promises.rm(path.join(dir, `${name}.${e}`), { force: true }),
            ),
        );
      } catch {
        // Not cached this time.
      }
    };
    const client = CloudClient.getInstance();
    let allConfirmedNotFound = true;
    const fromServer = async () => {
      if (!client.pullDeskReady()) {
        allConfirmedNotFound = false;
        return null;
      }
      try {
        const data = await client.pullDeskRequest<ArrayBuffer>(
          'get',
          `/journal/icon/${name}`,
          undefined,
          { responseType: 'arraybuffer', timeout: 20000 },
        );
        const bytes = new Uint8Array(data);
        const ext = kind(bytes);
        if (!ext) {
          allConfirmedNotFound = false;
          return null;
        }
        await save(bytes, ext);
        this.iconNotFoundUntil.delete(name);
        return reply(bytes, ext);
      } catch (err) {
        const status =
          (err as { response?: { status?: number }; status?: number })?.response
            ?.status ?? (err as { status?: number })?.status;
        if (status !== 404) allConfirmedNotFound = false;
        return null; // Older server, transient outage, or no such icon.
      }
    };

    for (const ext of Object.keys(types)) {
      const file = path.join(dir, `${name}.${ext}`);
      try {
        const bytes = await fs.promises.readFile(file);
        if (kind(bytes)) {
          // Once a day, ask the server again in the background: it may
          // have an icon pack (HD) since this copy was saved.
          const { mtimeMs } = await fs.promises.stat(file);
          if (Date.now() - mtimeMs > 24 * 3600 * 1000) {
            fs.promises.utimes(file, new Date(), new Date()).catch(() => {});
            fromServer();
          }
          return reply(bytes, ext);
        }
      } catch {
        // Not cached as this type.
      }
    }

    const served = await fromServer();
    if (served) return served;
    // "wclboss-<encounter ID>" is a boss portrait (Logs page boss strip).
    const boss = /^wclboss-(\d+)$/.exec(name);
    const urls = boss
      ? [`https://assets.rpglogs.com/img/warcraft/bosses/${boss[1]}-icon.jpg`]
      : [
          `https://render.worldofwarcraft.com/us/icons/56/${name}.jpg`,
          `https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`,
        ];
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(10000),
        });
        if (response.ok) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          const ext = kind(bytes);
          if (ext) {
            await save(bytes, ext);
            this.iconNotFoundUntil.delete(name);
            return reply(bytes, ext);
          }
          allConfirmedNotFound = false;
        } else if (response.status !== 404) {
          allConfirmedNotFound = false;
        }
      } catch {
        allConfirmedNotFound = false;
        // Next source.
      }
    }
    if (allConfirmedNotFound) {
      this.iconNotFoundUntil.set(
        name,
        Date.now() + PullDesk.ICON_NOT_FOUND_TTL_MS,
      );
    }
    return null;
  }

  /**
   * A pull's full combat log (gzipped), for the Logs page: from the cache
   * in userData, else downloaded from the guild server and cached.
   */
  private async fullLog(client: CloudClient, pullId: string) {
    if (!/^[\w-]{1,80}$/.test(pullId)) throw new Error('Bad pull id');
    // Two opens of the same pull share one read or download.
    return this.fullLogFlight.run(pullId, () =>
      this.loadFullLog(client, pullId),
    );
  }

  private readonly fullLogFlight = createSingleFlight();

  /** Cached files that were decompressed in full once this session. */
  private readonly verifiedLogs = new Set<string>();

  private async loadFullLog(client: CloudClient, pullId: string) {
    const dir = path.join(app.getPath('userData'), 'pull-logs');
    const file = path.join(dir, `${pullId}.log.gz`);

    const cached = await this.readCachedFullLog(file);
    if (cached) return { bytes: new Uint8Array(cached) };

    let data: ArrayBuffer;
    try {
      data = await client.pullDeskRequest<ArrayBuffer>(
        'get',
        `/pulls/${encodeURIComponent(pullId)}/full`,
        undefined,
        { responseType: 'arraybuffer', timeout: 600000 },
      );
    } catch (error) {
      // Errors come back as bytes too: turn them into the usual JSON.
      const response = axios.isAxiosError(error) ? error.response : undefined;
      if (response && response.data instanceof ArrayBuffer) {
        try {
          response.data = JSON.parse(Buffer.from(response.data).toString());
        } catch {
          // Leave it.
        }
      }
      throw error;
    }
    const bytes = Buffer.from(data);
    // A cut-short download is not cached (it would be served forever).
    if (!looksLikeGzip(bytes) || !(await gunzipsCleanly(bytes))) {
      throw new Error(
        'The full log came back damaged. Try opening the pull again.',
      );
    }
    // The cache is best effort: whatever fails below, the open still works.
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      // Written beside the file and renamed, so a crash leaves no half file
      // under the real name.
      const temp = tempPathFor(file);
      await fs.promises.writeFile(temp, bytes);
      const renamed = await retryOperation(() =>
        fs.promises.rename(temp, file),
      );
      if (renamed) {
        this.verifiedLogs.add(file);
      } else {
        console.warn('[PullDesk] Could not cache the full log for', pullId);
        await fs.promises.unlink(temp).catch(() => {});
      }
      await this.pruneLogCache(dir);
    } catch (error) {
      console.warn('[PullDesk] Full log cache failed', error);
      await fs.promises.unlink(tempPathFor(file)).catch(() => {});
    }
    return { bytes: new Uint8Array(bytes) };
  }

  /**
   * The cached full log, or null (and the file deleted) when it is missing or
   * damaged (not gzip, or cut short by a crash before files were renamed in).
   */
  private async readCachedFullLog(file: string): Promise<Buffer | null> {
    let cached: Buffer;
    try {
      cached = await fs.promises.readFile(file);
    } catch {
      return null; // Not cached yet.
    }
    const verdict = judgeCachedBytes(cached, this.verifiedLogs.has(file));
    if (verdict === 'check') {
      if (await gunzipsCleanly(cached)) this.verifiedLogs.add(file);
      else return this.dropCachedFullLog(file);
    } else if (verdict === 'bad') {
      return this.dropCachedFullLog(file);
    }
    // Touch it so the cache keeps what's in use.
    fs.promises.utimes(file, new Date(), new Date()).catch(() => {});
    return cached;
  }

  private async dropCachedFullLog(file: string): Promise<null> {
    this.verifiedLogs.delete(file);
    await fs.promises.unlink(file).catch(() => {});
    return null;
  }

  /** Keeps the newest cached full logs under 1.5 GB. */
  private async pruneLogCache(dir: string) {
    const LIMIT = 1.5 * 1024 * 1024 * 1024;
    const names = await fs.promises.readdir(dir).catch(() => [] as string[]);
    const files = (
      await Promise.all(
        names.map(async (name) => {
          const stat = await fs.promises
            .stat(path.join(dir, name))
            .catch(() => null);
          return stat ? { name, size: stat.size, at: stat.mtimeMs } : null;
        }),
      )
    )
      .filter((f): f is { name: string; size: number; at: number } =>
        Boolean(f),
      )
      .sort((a, b) => b.at - a.at);
    let total = 0;
    for (const f of files) {
      // A temp file of a download that died; a fresh one is being written.
      if (f.name.endsWith('.tmp')) {
        if (isStaleTemp(f.name, f.at, Date.now())) {
          await fs.promises.unlink(path.join(dir, f.name)).catch(() => {});
        }
        continue;
      }
      total += f.size;
      if (total > LIMIT) {
        await fs.promises.unlink(path.join(dir, f.name)).catch(() => {});
      }
    }
  }

  /** Renderer requests from the Pull desk page. */
  public async handle(request: PullDeskRequest): Promise<PullDeskResponse> {
    const client = CloudClient.getInstance();

    // Local/unauthenticated status calls work even while signed out or offline.
    if (request.action === 'liveStatus') {
      return { ok: true, data: LiveEvents.getInstance().status() };
    }
    if (request.action === 'uploadState') {
      return { ok: true, data: this.uploadState() };
    }
    if (request.action === 'serverHealth') {
      return { ok: true, data: await this.serverHealth() };
    }

    if (!client.pullDeskReady()) {
      return {
        ok: false,
        signedOut: true,
        error: 'Sign in with Discord in Cloud settings to use the pull desk.',
      };
    }

    const started = Date.now();
    try {
      const data = await this.route(client, request);
      if (
        /^(journal|spellNames)/.test(request.action) &&
        Date.now() - started > 3000
      ) {
        console.info(
          `[PullDesk] ${request.action} took ${Date.now() - started} ms`,
        );
      }
      return { ok: true, data };
    } catch (error) {
      if (/^(journal|spellNames)/.test(request.action)) {
        console.warn(
          `[PullDesk] ${request.action} failed after ${Date.now() - started} ms:`,
          String(error),
        );
      }
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const message = (error.response?.data as { error?: string } | undefined)
          ?.error;

        if (status === 401) {
          return {
            ok: false,
            signedOut: true,
            error:
              'Your Discord sign-in expired. Sign in again in Cloud settings.',
          };
        }
        // An older guild server without the pull desk answers this way.
        if (status === 404 && message === 'Unknown API route') {
          return {
            ok: false,
            status,
            error: 'The pull desk is not set up on the guild server yet.',
          };
        }
        return {
          ok: false,
          status,
          error:
            message || `The guild server said no (${status ?? error.message}).`,
        };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** A strategy board map picture as a data: URL; kept nowhere on disk. */
  private async boardPicture(client: CloudClient, name: string) {
    const ext = BOARD_PIC_NAME.exec(name)?.[1];
    if (!ext) throw new Error('Not a map picture');
    const data = await client.pullDeskRequest<ArrayBuffer>(
      'get',
      `/pic/${name}`,
      undefined,
      { area: 'boards', responseType: 'arraybuffer', timeout: 60000 },
    );
    const type = ext === 'jpg' ? 'jpeg' : ext;
    return `data:image/${type};base64,${Buffer.from(data).toString('base64')}`;
  }

  /**
   * Coaching clip: cut 5 s before the moment to 25 s after, upload it, and
   * have the bot post it with the note and a preview frame.
   */
  private async sendClip(
    client: CloudClient,
    request: Extract<PullDeskRequest, { action: 'sendClip' }>,
  ) {
    const clip = await makeCoachClip(
      request.video,
      request.source,
      request.at,
      (stage) => send('coachClipStage', stage),
    );
    send('coachClipStage', 'sending');
    return client.pullDeskRequest(
      'post',
      '/coach/send',
      {
        videoName: clip.videoName,
        channelId: request.channelId,
        note: request.note,
        title: request.title,
        thumbnail: clip.thumbnail,
      },
      { timeout: 60000 },
    );
  }

  /**
   * The guild server's version (its /health, from the release tag
   * update-server.cmd wrote; null when it wasn't installed that way or when
   * unreachable), and this app's.
   */
  private async serverHealth() {
    const base = cloudService.apiUrl.replace(/\/api$/, '');
    try {
      // A 503 (storage or state broken) still carries the version.
      const res = await axios.get(`${base}/health`, {
        timeout: 8000,
        validateStatus: (status) => status === 200 || status === 503,
      });
      const version = (res.data as { version?: unknown })?.version;
      return {
        server: typeof version === 'string' ? version : null,
        app: app.getVersion(),
      };
    } catch {
      return {
        server: null,
        app: app.getVersion(),
      };
    }
  }

  /** Verify a view-as role with the server before committing CloudClient.viewAsRole. */
  private async setViewAs(client: CloudClient, role: string | null) {
    const next = role ? role.trim().toLowerCase() || null : null;
    this.viewAsSeq += 1;
    const seq = this.viewAsSeq;
    const data = await client.pullDeskRequest('get', '/me', undefined, {
      area: 'permissions',
      viewAsRole: next,
    });
    if (seq === this.viewAsSeq) {
      CloudClient.viewAsRole = next;
    }
    return data;
  }

  private route(client: CloudClient, request: PullDeskRequest) {
    const id = (value: string | number) => encodeURIComponent(String(value));

    switch (request.action) {
      case 'config':
        return client.pullDeskRequest('get', '/config');
      case 'list':
        return client.pullDeskRequest(
          'get',
          `/pulls?days=${request.days ?? 7}`,
        );
      case 'report':
        return client.pullDeskRequest('get', `/pulls/${id(request.id)}`);
      case 'metersTrends':
        return client.pullDeskRequest(
          'get',
          `/meters/trends?encounterId=${id(request.encounterId)}${
            request.difficultyId ? `&difficulty=${request.difficultyId}` : ''
          }`,
          undefined,
          { timeout: 120000 },
        );
      case 'meters':
        return client.pullDeskRequest('get', `/pulls/${id(request.id)}/meters`);
      case 'fullLog':
        return this.fullLog(client, request.id);
      case 'reanalyze':
        return client.pullDeskRequest(
          'post',
          `/pulls/${id(request.id)}/reanalyze`,
        );
      case 'boss':
        return client.pullDeskRequest(
          'get',
          `/bosses/${id(request.encounterId)}`,
        );
      case 'setNote':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/note`,
          { note: request.note },
          { timeout: 120000 },
        );
      case 'setAvoidable':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/avoidable`,
          { spells: request.spells },
          { timeout: 120000 },
        );
      case 'setChannel':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/channel`,
          { channelId: request.channelId },
        );
      case 'nights':
        return client.pullDeskRequest('get', '/summary/nights');
      case 'season':
        return client.pullDeskRequest('get', '/season');
      case 'topLogs':
        return client.pullDeskRequest('get', '/toplogs');
      case 'topRankings':
        return client.pullDeskRequest(
          'get',
          `/toplogs/rankings?${new URLSearchParams({
            encounterId: String(id(request.encounterId)),
            difficulty: String(id(request.difficultyId)),
            specId: String(id(request.specId)),
            region: String(request.region ?? ''),
            ...(request.retry ? { retry: '1' } : {}),
          }).toString()}`,
          undefined,
          { timeout: 60000 },
        );
      case 'topTrial':
        return client.pullDeskRequest(
          'get',
          `/toplogs/trial?${new URLSearchParams({
            code: String(request.code),
            fight: String(id(request.fight)),
            name: String(request.name),
            metric: request.metric === 'hps' ? 'hps' : 'dps',
          }).toString()}`,
          undefined,
          { timeout: 30000 },
        );
      case 'topRetry':
        return client.pullDeskRequest('post', '/toplogs/retry', {
          rows: request.rows.slice(0, 25).map((r) => ({
            code: String(r.code),
            fight: Number(r.fight),
            name: String(r.name),
          })),
        });
      case 'topCrawl':
        return client.pullDeskRequest('post', '/toplogs/crawl', {});
      case 'topOurs':
        return client.pullDeskRequest(
          'get',
          `/toplogs/ours?encounterId=${id(request.encounterId)}&difficulty=${id(
            request.difficultyId,
          )}`,
        );
      case 'night':
        return client.pullDeskRequest(
          'get',
          `/summary/night/${id(request.night)}${
            request.leftOut?.length
              ? `?leftOut=${encodeURIComponent(request.leftOut.slice(0, 40).join('|'))}`
              : ''
          }`,
          undefined,
          { timeout: 120000 },
        );
      case 'progression':
        return client.pullDeskRequest(
          'get',
          `/summary/boss/${id(request.encounterId)}?phase=${
            request.phase ?? 'progression'
          }${request.difficultyId ? `&difficulty=${request.difficultyId}` : ''}${
            request.exclude?.length
              ? `&exclude=${encodeURIComponent(request.exclude.join('|'))}`
              : ''
          }`,
          undefined,
          { timeout: 120000 },
        );
      case 'journalBoss':
        return client.pullDeskRequest(
          'get',
          `/journal/boss/${id(request.encounterId)}${
            request.difficultyId ? `?difficulty=${request.difficultyId}` : ''
          }`,
          undefined,
          { timeout: 60000 },
        );
      case 'journalSpell': {
        const params = new URLSearchParams();
        if (request.encounterId) {
          params.set('encounterId', String(request.encounterId));
        }
        if (request.difficultyId) {
          params.set('difficulty', String(request.difficultyId));
        }
        if (request.name) params.set('name', request.name);
        return client.pullDeskRequest(
          'get',
          `/journal/spell/${id(request.spellId)}?${params.toString()}`,
        );
      }
      case 'wclFights':
        return client.pullDeskRequest(
          'post',
          '/wcl/fights',
          { report: request.report },
          { timeout: 60000 },
        );
      case 'wclTable':
        return client.pullDeskRequest(
          'post',
          '/wcl/table',
          {
            report: request.report,
            fight: request.fight,
            type: request.type,
            source: request.source ?? null,
            view: request.view,
            hostility: request.hostility,
          },
          { timeout: 90000 },
        );
      case 'talentTree':
        return client.pullDeskRequest(
          'get',
          `/journal/talents/${id(request.specId)}`,
          undefined,
          { timeout: 60000 },
        );
      case 'spellNames':
        return client.pullDeskRequest(
          'post',
          '/journal/names',
          { ids: request.ids },
          { timeout: 60000 },
        );
      case 'journalItems':
        return client.pullDeskRequest(
          'post',
          '/journal/items',
          { ids: request.ids },
          { timeout: 60000 },
        );
      case 'journalSpells':
        return client.pullDeskRequest(
          'post',
          '/journal/spells',
          { ids: request.ids, difficulty: request.difficultyId },
          { timeout: 60000 },
        );
      case 'avoidableToggle':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/avoidable-toggle`,
          { spellId: request.spellId, name: request.name, on: request.on },
          { timeout: 120000 },
        );
      case 'setJournalId':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/journal`,
          { journalId: request.journalId },
        );
      case 'logFiles':
        return this.backfill.listLogs();
      case 'scanLog':
        return this.backfill.scan(request.file);
      case 'backfillLog':
        this.backfill.start(request.file, request.bosses, request.hints);
        return this.backfill.status;
      case 'backfillNow':
        // The "Try now" button: same pass as the schedule, but not held back
        // for a busy app (the user asked), only for a pull being captured.
        if (!this.capture.capturing && !this.backfill.status.running) {
          this.runAutoBackfill();
        }
        return { ok: true };
      case 'backfillStatus':
        return { ...this.backfill.status, lastAuto: this.backfill.lastAuto };
      case 'importWcl':
        return client.pullDeskRequest(
          'post',
          '/import',
          { reports: request.reports },
          { timeout: 300000 },
        );
      case 'watcher':
        return client.pullDeskRequest('get', '/watcher');
      case 'setWatcher':
        return client.pullDeskRequest(
          'put',
          '/watcher/settings',
          request.settings,
        );
      case 'watcherCrawl':
        return client.pullDeskRequest('post', '/watcher/crawl');
      case 'watcherStop':
        return client.pullDeskRequest('post', '/watcher/stop');
      case 'coachConfig':
        return client.pullDeskRequest('get', '/coach/config');
      case 'setPersonalChannels':
        return client.pullDeskRequest('put', '/coach/mapping', {
          mapping: request.mapping,
        });
      case 'sendClip':
        return this.sendClip(client, request);
      case 'flags':
        return client.pullDeskRequest(
          'get',
          `/coach/flags?days=${request.days ?? 7}`,
        );
      case 'addFlag':
        return client.pullDeskRequest('post', '/coach/flags', {
          streamer: request.streamer,
          at: request.at,
          note: request.note ?? '',
        });
      case 'editFlag':
        return client.pullDeskRequest(
          'patch',
          `/coach/flags/${id(request.id)}`,
          {
            note: request.note,
          },
        );
      case 'deleteFlag':
        return client.pullDeskRequest(
          'delete',
          `/coach/flags/${id(request.id)}`,
        );
      case 'setProgressionList':
        return client.pullDeskRequest('put', '/progression-list', {
          shown: request.shown,
        });
      case 'importGuild':
        return client.pullDeskRequest('get', '/import/guild');
      case 'importScan':
        return client.pullDeskRequest(
          'post',
          '/import/guild/scan',
          {
            name: request.name,
            realm: request.realm,
            region: request.region,
            months: request.months,
          },
          { timeout: 180000 },
        );
      case 'importTier':
        return client.pullDeskRequest('post', '/import/tier', {
          codes: request.codes,
        });
      case 'setKilledBefore':
        return client.pullDeskRequest(
          'put',
          `/bosses/${id(request.encounterId)}/killed-before`,
          { on: request.on },
        );
      case 'permissionsMe':
        return client.pullDeskRequest('get', '/me', undefined, {
          area: 'permissions',
        });
      case 'permissions':
        return client.pullDeskRequest('get', '', undefined, {
          area: 'permissions',
        });
      case 'permissionMembers':
        return client.pullDeskRequest('get', '/members', undefined, {
          area: 'permissions',
        });
      case 'signOutMember':
        return client.pullDeskRequest(
          'post',
          '/sign-out',
          { discordId: request.discordId },
          { area: 'permissions' },
        );
      case 'removeMember':
        return client.pullDeskRequest(
          'post',
          '/remove',
          { discordId: request.discordId },
          { area: 'permissions' },
        );
      case 'setPermissions':
        return client.pullDeskRequest('put', '', permissionsBody(request), {
          area: 'permissions',
        });
      case 'setMemberOverrides':
        return client.pullDeskRequest(
          'put',
          `/members/${id(request.discordId)}/overrides`,
          { overrides: request.overrides },
          { area: 'permissions' },
        );
      case 'members':
        return client.pullDeskRequest('get', '', undefined, {
          area: 'members',
        });
      case 'membersMe':
        return client.pullDeskRequest('get', '/me', undefined, {
          area: 'members',
        });
      case 'setMemberCharacters':
        return client.pullDeskRequest(
          'put',
          `/${id(request.discordId)}/characters`,
          { add: request.add, remove: request.remove },
          { area: 'members' },
        );
      case 'audit': {
        const query = new URLSearchParams();
        if (request.before !== undefined)
          query.set('before', String(request.before));
        if (request.limit !== undefined)
          query.set('limit', String(request.limit));
        if (request.actionFilter) query.set('action', request.actionFilter);
        const text = query.toString();
        return client.pullDeskRequest(
          'get',
          text ? `?${text}` : '',
          undefined,
          { area: 'audit' },
        );
      }
      case 'plansList': {
        const query = new URLSearchParams();
        if (request.encounterId !== undefined)
          query.set('encounterId', String(request.encounterId));
        if (request.difficultyId !== undefined)
          query.set('difficultyId', String(request.difficultyId));
        const text = query.toString();
        return client.pullDeskRequest(
          'get',
          text ? `?${text}` : '',
          undefined,
          { area: 'plans' },
        );
      }
      case 'planBosses':
        return client.pullDeskRequest('get', '/bosses', undefined, {
          area: 'plans',
        });
      case 'planDebuffs':
        return client.pullDeskRequest(
          'get',
          `/debuffs?encounterId=${id(request.encounterId)}&difficultyId=${id(request.difficultyId)}`,
          undefined,
          { area: 'plans' },
        );
      // Guild aura sounds (aura-rules.mjs); the rules themselves are shared
      // documents (docGet/docOps with type 'auras').
      case 'auraList':
        return client.pullDeskRequest('get', '', undefined, { area: 'auras' });
      // The strategy board (boards.mjs); the guides themselves are shared
      // documents (docGet/docOps with type 'boards').
      case 'boardsList':
        return client.pullDeskRequest('get', '', undefined, { area: 'boards' });
      case 'boardPeople':
        return client.pullDeskRequest('get', '/people', undefined, {
          area: 'boards',
        });
      case 'boardPic':
        return this.boardPicture(client, String(request.name));
      case 'boardPicUpload': {
        const bytes = Buffer.from(String(request.data), 'base64');
        if (bytes.length > BOARD_PIC_BYTES) {
          throw new Error('A map picture can be at most 3 MB');
        }
        return client.pullDeskRequest('post', '/pic', bytes, {
          area: 'boards',
          contentType: 'application/octet-stream',
          timeout: 60000,
        });
      }
      case 'planItems':
        return client.pullDeskRequest(
          'post',
          '/items',
          { ids: request.ids },
          { area: 'plans' },
        );
      case 'planRoster':
        return client.pullDeskRequest(
          'get',
          `/roster?encounterId=${id(request.encounterId)}&difficultyId=${id(request.difficultyId)}`,
          undefined,
          { area: 'plans' },
        );
      // Wave 3: the roster (roster.mjs). The team and setups are shared
      // documents (docGet/docOps with type 'roster' / 'setup').
      case 'rosterReport':
        return client.pullDeskRequest('get', '/report', undefined, {
          area: 'roster',
        });
      case 'rosterRefresh':
        return client.pullDeskRequest(
          'post',
          '/refresh',
          Array.isArray(request.keys)
            ? {
                keys: request.keys
                  .filter((k) => typeof k === 'string')
                  .slice(0, 200),
              }
            : {},
          { area: 'roster' },
        );
      case 'rosterCharacters':
        return client.pullDeskRequest('get', '/characters', undefined, {
          area: 'roster',
        });
      // Wave 4: attendance from our logs (attendance.mjs). The calendar
      // itself is shared documents (docGet/docOps, 'calendar' / 'signups').
      case 'calendarAttendance': {
        const query = attendanceQuery(request);
        return client.pullDeskRequest('get', `?${query}`, undefined, {
          area: 'attendance',
        });
      }
      // Wave 5: loot (loot.mjs and its sims, ledger and overview modules).
      // Wishlists and Loot settings are shared documents (docGet/docOps).
      case 'loot': {
        const method = String(request.method);
        const path = String(request.path ?? '');
        if (
          !['get', 'post', 'delete'].includes(method) ||
          !LOOT_PATH.test(path)
        ) {
          return { ok: false, error: 'Not a loot request' };
        }
        // Fetching a Raidbots / QE Live report can take a while.
        const slow =
          /^\/sims\/(preview|import)$|^\/ledger\/(preview|import)$/.test(path);
        return client.pullDeskRequest(
          method as 'get' | 'post' | 'delete',
          path,
          method === 'post' ? (request.body ?? {}) : undefined,
          { area: 'loot', timeout: slow ? 60000 : 30000 },
        );
      }
      case 'planTimeline': {
        const query = new URLSearchParams({
          encounterId: String(request.encounterId),
          difficultyId: String(request.difficultyId),
        });
        if (request.pullId) query.set('pullId', request.pullId);
        // Building a timeline from a full log can take a while.
        return client.pullDeskRequest(
          'get',
          `/timeline?${query.toString()}`,
          undefined,
          { area: 'plans', timeout: 90000 },
        );
      }
      case 'docGet':
        return client.pullDeskRequest(
          'get',
          `/${id(request.type)}/${id(request.id)}`,
          undefined,
          { area: 'docs' },
        );
      case 'docOps':
        return client.pullDeskRequest(
          'post',
          `/${id(request.type)}/${id(request.id)}/ops`,
          {
            opId: request.opId,
            baseVersion: request.baseVersion,
            ops: request.ops,
          },
          { area: 'docs' },
        );
      case 'docSince':
        return client.pullDeskRequest(
          'get',
          `/${id(request.type)}/${id(request.id)}/ops?since=${id(request.since)}`,
          undefined,
          { area: 'docs' },
        );
      case 'docSubscribe':
      case 'docUnsubscribe': {
        const connectionId = LiveEvents.getInstance().connectionId();
        if (!connectionId) {
          return Promise.reject(new Error('Not connected'));
        }
        return client.pullDeskRequest(
          'post',
          request.action === 'docSubscribe' ? '/subscribe' : '/unsubscribe',
          { connectionId, docs: request.docs },
          { area: 'docs' },
        );
      }
      case 'resetPermissions':
        return client.pullDeskRequest('post', '/reset', undefined, {
          area: 'permissions',
        });
      // The owner's "Update server" button. Nothing is sent along: which
      // release to install is the updater's own business.
      case 'serverUpdateStatus':
      case 'serverUpdateStart':
        return client.pullDeskRequest(
          request.action === 'serverUpdateStart' ? 'post' : 'get',
          '',
          undefined,
          { area: 'server-update', timeout: 20000 },
        );
      case 'setViewAs':
        return this.setViewAs(client, request.role);
      case 'analyzePresets':
        return client.pullDeskRequest('get', '/analyze-presets');
      case 'setAnalyzePreset':
        return client.pullDeskRequest(
          'put',
          `/analyze-presets/${id(request.specId)}`,
          { widgets: request.widgets },
        );
      case 'clearAnalyzePreset':
        return client.pullDeskRequest(
          'delete',
          `/analyze-presets/${id(request.specId)}`,
        );
      case 'settings':
        return client.pullDeskRequest('get', '/settings');
      case 'setSettings':
        return client.pullDeskRequest('put', '/settings', {
          combatPotions: request.combatPotions,
        });
      default:
        throw new Error('Unknown pull desk request');
    }
  }
}
