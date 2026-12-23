import fs from 'fs';
import axios, { AxiosRequestConfig } from 'axios';
import {
  CloudMetadata,
  CloudStatus,
  DiscordSignInResult,
  SignInState,
  CompleteMultiPartUploadRequestBody,
  CreateMultiPartUploadResponseBody,
  RendererVideo,
  SpellTimeline,
  UploadQueueItem,
} from 'main/types';
import path from 'path';
import { pipeline } from 'stream/promises';
import { z } from 'zod';
import {
  Affiliation,
  ChatMessageWithId,
  KeystoneTimerResponse,
  PublicGuildInfo,
  TAffiliation,
  TKeystoneTimerResponse,
} from 'types/api';
import WebSocket, { RawData } from 'ws';
import {
  cloudSignedMetadataToRendererVideo,
  convertKoreanVideoCategory,
  logAxiosError,
} from 'main/util';
import StorageClient from './StorageClient';
import { getCloudConfig } from 'utils/configUtils';
import {
  clearSessionToken,
  getSessionToken,
  setSessionToken,
} from 'main/secretStore';
import { DiscordSignInError, runDiscordSignIn } from 'main/discordSignIn';
import { startStallWatch } from 'main/stallTimer';
import { installAppVersionHeader } from 'main/appVersionHeader';
import { classifyUpload, StallError } from 'main/uploadFailures';
import { withRetry } from 'main/pullUploadRetry';
import { retryOperation } from 'main/fullLogCache';
import ConfigService from 'config/ConfigService';
import { app, clipboard, ipcMain, powerMonitor } from 'electron';
import VideoProcessQueue from 'main/VideoProcessQueue';
import { send } from 'main/main';
import { VideoCategory } from 'types/VideoCategory';
import { cloudService } from 'main/cloudService';
import {
  backoffDelayMs,
  CANNOT_UPLOAD_REASON,
  classifyFailure,
  NOT_AFFILIATED_REASON,
  SignInFailure,
  SingleFlight,
} from 'main/signInState';

/** The sign-in check's requests give up after this so it can't hang. */
const CONFIGURE_TIMEOUT_MS = 15000;

/**
 * Every ordinary guild server request (lists, state, likes, chat, links,
 * delete...) gives up after this. Calls that set their own `timeout` keep it;
 * video transfers set `timeout: 0` and use a stall guard instead.
 */
const REQUEST_TIMEOUT_MS = 30000;

/** One axios instance, so no request can be left without a timeout. */
const cloudHttp = axios.create({ timeout: REQUEST_TIMEOUT_MS });

// Every request to the guild server says which app version it comes from (the
// Members list shows it). Not sent to R2 presigned URLs or other hosts.
installAppVersionHeader(cloudHttp, cloudService.apiUrl, () => app.getVersion());

/** A video upload step (signing, one PUT, one part) is tried this often. */
const UPLOAD_ATTEMPTS = 3;

/**
 * Run one video transfer with a stall guard instead of a total timeout (a
 * 4 GB upload can take an hour): if no bytes move for STALL_MS the request is
 * aborted and a StallError thrown. `run` must pass `signal` to the request,
 * set `timeout: 0`, and call `record(bytesSoFar)` from its progress event.
 */
const withStallGuard = async <T>(
  run: (signal: AbortSignal, record: (bytes: number) => void) => Promise<T>,
): Promise<T> => {
  const controller = new AbortController();
  const watch = startStallWatch({ onStall: () => controller.abort() });
  try {
    return await run(controller.signal, watch.record);
  } catch (error) {
    if (watch.stalled) throw new StallError();
    throw error;
  } finally {
    watch.stop();
  }
};

const enum VideoMessages {
  CREATE = 'vc',
  DELETE = 'vd',
  PROTECT = 'vp',
  UNPROTECT = 'vu',
  TAG = 'vt',
  CHAT_CREATE = 'vm',
  CHAT_DELETE = 'vmd',
}

const enum GuildMessages {
  MTIME = 'mtime',
  USAGE = 'gu',
  LIMIT = 'gl',
}

/**
 * A client for retrieving resources from the cloud.
 */
export default class CloudClient implements StorageClient {
  /**
   * Singleton instance.
   */
  private static instance: CloudClient;

  /**
   * Singleton instance accessor.
   */
  public static getInstance() {
    if (!this.instance) this.instance = new this();
    return this.instance;
  }

  /**
   * Whether the cloud client is enabled or not.
   */
  private enabled = false;

  /**
   * Indicates whether the client is authenticated or not.
   */
  private authenticated = false;

  /**
   * Whether the client is authorized or not.
   */
  private authorized = false;

  /**
   * Whether the selected guild has been migrated or not.
   */
  private migrated = false;

  /**
   * The Discord display name of the cloud user.
   */
  private user = '';

  /**
   * The guild returned by the server. Room Forty is the only supported guild.
   */
  private guild = '';

  /**
   * The total storage usage in bytes for the current guild.
   */
  private usage = 0;

  /**
   * The maximum storage limit in bytes for the current guild.
   */
  private limit = 0;

  /**
   * Permissions for the current user in the selected guild.
   * - read: Whether the user can read/download files.
   * - write: Whether the user can upload files.
   * - del: Whether the user can delete files.
   */
  private read = false;
  private write = false;
  private del = false;

  /**
   * Available guilds the user can choose from.
   */
  private affiliations: TAffiliation[] = [];

  /**
   * The auth header for the WCR API, which uses basic HTTP auth using the cloud
   * user and password.
   */
  private authHeader?: string;

  /**
   * [RoomFortyRecorder] The owner's "view as role" (Admin page): sent with
   * every guild request so the server answers as that role. Not saved, so a
   * restart always comes back as yourself.
   */
  public static viewAsRole: string | null = null;

  /**
   * The cloud API endpoint. This is used for authentication, retrieval and
   * manipulation of video state from the video database, and various
   * bits of object-store interaction. It is configured at build time so a fork
   * can use its own hosted service.
   */
  private static api = cloudService.apiUrl;

  /**
   * The polling websocket endpoint. This is used to get real-time updates
   * from the cloud API in an efficient manner and is configured at build time.
   */
  private static poll = cloudService.pollUrl;

  /**
   * The cloud website, used by the client to build shareable links.
   */
  private static website = cloudService.websiteUrl;

  /**
   * Files above this threshold use multipart upload. The private guild server
   * can accept large streamed single-part uploads, so its build uses a 5GB
   * threshold to avoid unnecessary multipart work. R2-compatible builds can
   * lower it through WCR_CLOUD_MULTIPART_SIZE_MB.
   */
  private multiPartSizeBytes = cloudService.multipartSizeBytes;

  /**
   * WebSocket connection for real-time updates.
   */
  private ws: WebSocket | null = null;

  /**
   * We don't start polling immediately on creation of this class. This track if
   * startPolling has been called or not.
   */
  private polling = false;
  private pollingTimer: NodeJS.Timeout | null = null;

  /**
   * [RoomFortyRecorder] Where the guild sign-in stands (see SignInState). Set
   * only through setSignIn. Starts as connecting because the constructor runs
   * the first sign-in check.
   */
  private signIn: SignInState = { state: 'connecting' };

  /** The last state we wrote a log line for, so retries don't spam the log. */
  private lastLoggedSignIn = '';

  /** How many offline retries in a row; back to 0 once connected. */
  private offlineAttempt = 0;

  /** The one timer that retries an offline check. Always cleared before set. */
  private retryTimer: NodeJS.Timeout | null = null;

  /** Called on every sign-in state change (see onSignInChange). */
  private signInListeners = new Set<(state: SignInState) => void>();

  /** Callers waiting for a sign-in check to finish (see waitForSignIn). */
  private signInWaiters = new Set<() => void>();

  /** configure() runs one at a time; extra calls queue a single re-run. */
  private configureFlight = new SingleFlight(() => this.runConfigure());

  /**
   * It's common to receive a bunch of video modifications at once due to
   * the housekeeper, or bulk changes. Batch these up and send them to the
   * frontend every second to avoid spurious re-renders.
   */
  private videoDeleteBatch: string[] = [];
  private videoProtectBatch: string[] = [];
  private videoUnprotectBatch: string[] = [];

  /**
   * Constructor.
   */
  private constructor() {
    console.info('[CloudClient] Creating cloud client');
    this.setupListeners();
    this.configure();
    this.startHeartbeatTimer();
    this.startReconnectTimer();
    this.startBatchTimer();
  }

  /**
   * If we have an open websocket, we want to keep it alive. This timer will
   * send a ping to do that. The server is configured to return a pong in response.
   *
   * It will close after 5 minutes of no activity so we must send messages more
   * frequently than this. Not sure this is a defined timeout, couldn't find it in
   * the Cloudflare Websocket docs, but surely every minute is fine.
   */
  private startHeartbeatTimer() {
    setInterval(() => {
      if (!this.ws) {
        // We're not connected.
        return;
      }

      if (this.ws.readyState !== WebSocket.OPEN) {
        // The socket isn't ready to send messages.
        return;
      }

      try {
        this.ws.ping();
      } catch (error) {
        console.warn(
          '[CloudClient] Error sending websocket ping',
          String(error),
        );
      }
    }, 60 * 1000);
  }

  /**
   * Timer for reconnecting the WebSocket connection. We don't try to reconnect
   * if the websocket is closed by the server. We just wait on this timer to fire.
   */
  private startReconnectTimer() {
    setInterval(() => {
      if (this.ws || !CloudClient.poll) {
        // We're already connected, or this server uses HTTP polling.
        return;
      }

      if (!this.polling) {
        // We've not been told to start polling yet.
        return;
      }

      try {
        this.connectPollingWebsocket();
      } catch (error) {
        // Not sure if this is really possible, but just being safe.
        // I think errors instead come through the on('error') handler.
        console.warn('[CloudClient] Error connecting websocket', String(error));
      }
    }, 10000);
  }

  /**
   * Timer for batch updating the frontend when the remote state changes.
   */
  private startBatchTimer() {
    setInterval(() => {
      if (this.videoDeleteBatch.length > 0) {
        const batch = this.videoDeleteBatch.splice(0);
        send('displayRemoveCloudVideos', batch);
      }

      if (this.videoProtectBatch.length > 0) {
        const batch = this.videoProtectBatch.splice(0);
        send('displayProtectCloudVideos', batch);
      }

      if (this.videoUnprotectBatch.length > 0) {
        const batch = this.videoUnprotectBatch.splice(0);
        send('displayUnprotectCloudVideos', batch);
      }
    }, 1000);
  }

  /**
   * Check if the client is ready for use.
   */
  public async ready() {
    return (
      this.enabled && this.authenticated && this.authorized && !this.migrated
    );
  }

  /**
   * Get this list of guild affiliations for the user. Optionally
   * logout the user if we get a 401 response, but not as part of
   * the configure function to avoid looping forever.
   */
  public async fetchAffiliations(logoutOn401: boolean) {
    return (await this.loadAffiliations(logoutOn401)) === null;
  }

  /**
   * Fetch the affiliations. Returns null on success, or why it failed.
   */
  private async loadAffiliations(
    logoutOn401: boolean,
  ): Promise<SignInFailure | null> {
    try {
      this.affiliations = await this.getUserAffiliations(logoutOn401);
      return null;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const msg = '[CloudClient] Failed to get user affiliations';
        logAxiosError(msg, error);
      } else {
        console.error('[CloudClient] Unexpected error', error);
      }

      return classifyFailure(error);
    }
  }

  /**
   * Handle changes to the cloud status, does not refresh the videos.
   */
  public async refreshStatus() {
    const status: CloudStatus = {
      signIn: this.signIn,
      enabled: this.enabled,
      authenticated: this.authenticated,
      authorized: this.authorized,
      guild: this.guild,
      available: this.affiliations.map((a) => a.guildName),
      usage: this.usage,
      limit: this.limit,
      read: this.read,
      write: this.write,
      del: this.del,
      migrated: this.migrated,
    };

    const rdy = await this.ready();

    if (!rdy) {
      // Remove the cloud videos from the UI if we're not ready.
      send('setCloudVideos', []);
    }

    send('updateCloudStatus', status);
  }

  /**
   * Get the video state from the WCR API and set it on the frontend.
   */
  public async refreshVideos() {
    const videos = await this.getVideos();
    send('setCloudVideos', videos);
  }

  /**
   * Get the video state from the remote WCR database, and refresh
   * the frontend.
   */
  private async getVideos() {
    const rdy = await this.ready();

    if (!rdy) {
      console.info('[CloudClient] Not ready so no videos');
      return [];
    }

    console.info('[CloudClient] Getting videos from cloud');

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/video`;
    const headers = { Authorization: this.authHeader };

    const statePromise = cloudHttp.get(url, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const response = await statePromise;

    console.info(
      '[CloudClient] Loaded',
      response.data.length,
      'videos from cloud',
    );

    const data = [...response.data];
    data.forEach(convertKoreanVideoCategory);
    return data.map(cloudSignedMetadataToRendererVideo);
  }

  /**
   * HTTP-only private servers do not send websocket mutation events.
   */
  private async refreshAfterMutation() {
    if (CloudClient.poll) return;
    await Promise.all([this.refreshStatus(), this.refreshVideos()]);
  }

  /**
   * The guild server only lets people change their own recordings (officers
   * any). Show its refusal, which is plain language, instead of failing
   * silently.
   */
  private reportFailure(error: unknown) {
    console.error('[CloudClient] Request refused or failed', error);
    const rsp = axios.isAxiosError(error) ? error.response?.data : undefined;
    const message =
      rsp && typeof rsp.error === 'string'
        ? rsp.error
        : error instanceof Error
          ? error.message
          : 'The guild server did not accept that.';
    send('cloudActionFailed', message);
  }

  /**
   * Some of a bulk change was refused: the rest went through.
   */
  private reportRefused(data: unknown) {
    const refused = (data as { refused?: unknown } | null)?.refused;
    if (!Array.isArray(refused) || refused.length < 1) return;
    send(
      'cloudActionFailed',
      `${refused.length} recording(s) weren't yours, so they were left alone. Ask an officer to change those.`,
    );
  }

  /**
   * Delete a set of cloud videos. This is a bulk delete operation, but
   * totally valid to call this on one video at a time.
   */
  public async deleteVideos(videoNames: string[]) {
    console.info('[CloudClient] Attempt to delete', videoNames);

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/bulk/delete`;
    const headers = { Authorization: this.authHeader };

    const response = await cloudHttp.post(url, videoNames, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    this.reportRefused(response.data);
    console.info('[CloudClient] Successfully deleted videos', videoNames);
    await this.refreshAfterMutation();
  }

  /**
   * Protect or unprotect a set of videos.
   */
  public async protectVideos(videoNames: string[], protect: boolean) {
    console.info(
      `[CloudClient] Attempt to ${protect ? 'protect' : 'unprotect'}`,
      videoNames,
    );

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/bulk/protect`;
    const headers = { Authorization: this.authHeader };
    const body = { videos: videoNames, protect: protect };

    const response = await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    this.reportRefused(response.data);
    console.info(
      `[CloudClient] Successfully ${protect ? 'protected' : 'unprotected'}`,
      videoNames,
    );
    await this.refreshAfterMutation();
  }

  /**
   * Tag a video.
   */
  public async tagVideos(videoNames: string[], tag: string) {
    console.info('[CloudClient] Set tag', tag, 'on', videoNames);

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/bulk/tag`;
    const headers = { Authorization: this.authHeader };
    const body = { videos: videoNames, tag };

    const response = await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    this.reportRefused(response.data);
    console.info('[CloudClient] Successfully set tag', tag, 'on', videoNames);
    await this.refreshAfterMutation();
  }

  /**
   * Reset the state of the client.
   */
  private reset() {
    this.enabled = false;
    this.authenticated = false;
    this.authorized = false;
    this.user = '';
    this.migrated = false;
    this.authHeader = undefined;
    this.guild = '';
    this.affiliations = [];
    this.usage = 0;
    this.limit = 0;
    this.read = false;
    this.write = false;
    this.del = false;
    this.stopPolling();
  }

  /**
   * Login to the cloud store. Safe to call from anywhere, any number of
   * times: if a check is already running this queues one more run for when it
   * finishes instead of starting a second one alongside it.
   */
  private configure(): Promise<void> {
    return this.configureFlight.run();
  }

  /**
   * Change the sign-in state, log it once, tell the renderer (via
   * refreshStatus, which callers run next) and wake anyone waiting on a check.
   */
  private setSignIn(next: SignInState) {
    const prev = this.signIn;
    this.signIn = next;

    if (
      next.state === 'off' ||
      next.state === 'signedOut' ||
      next.state === 'expired' ||
      next.state === 'refused'
    ) {
      CloudClient.viewAsRole = null;
    }

    // Log settled states only: a retry goes offline -> connecting -> offline
    // every few seconds and that would flood the log.
    if (next.state !== 'connecting' && next.state !== this.lastLoggedSignIn) {
      const from = this.lastLoggedSignIn || prev.state;
      const why = 'reason' in next ? ` (${next.reason})` : '';
      console.info(`[CloudClient] Sign-in: ${from} → ${next.state}${why}`);
      this.lastLoggedSignIn = next.state;
    }

    this.signInListeners.forEach((listener) => {
      try {
        listener(next);
      } catch (error) {
        console.warn('[CloudClient] Sign-in listener failed', String(error));
      }
    });

    if (next.state !== 'connecting') {
      const waiters = [...this.signInWaiters];
      this.signInWaiters.clear();
      waiters.forEach((wake) => wake());
    }
  }

  /** Where the guild sign-in stands right now. */
  public signInSnapshot(): SignInState {
    return this.signIn;
  }

  /** Be told whenever the sign-in state changes. Returns the unsubscribe. */
  public onSignInChange(listener: (state: SignInState) => void) {
    this.signInListeners.add(listener);
    return () => {
      this.signInListeners.delete(listener);
    };
  }

  /**
   * Resolves once no sign-in check is running, or after timeoutMs. Used by
   * uploads that arrive during a re-check so they aren't dropped.
   */
  public waitForSignIn(timeoutMs: number): Promise<void> {
    if (this.signIn.state !== 'connecting' && !this.configureFlight.running) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.signInWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.signInWaiters.add(done);
    });
  }

  private clearRetryTimer() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /**
   * Check again in delayMs. Replaces any retry already waiting. The state
   * carries nextRetryAt so the status details can show a countdown.
   */
  private scheduleRetry(delayMs: number) {
    this.clearRetryTimer();
    this.setSignIn({
      state: 'offline',
      attempt: this.offlineAttempt,
      nextRetryAt: Date.now() + delayMs,
    });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.configure();
    }, delayMs);
  }

  /**
   * Turn a failed check into a state. Offline retries by itself with
   * backoff; expired and refused wait for the user, so they can't loop.
   */
  private failSignIn(failure: SignInFailure) {
    if (failure.kind === 'offline') {
      this.offlineAttempt += 1;
      this.scheduleRetry(backoffDelayMs(this.offlineAttempt));
    } else {
      this.setSignIn({ state: failure.kind, reason: failure.reason });
    }

    this.refreshStatus();
  }

  /**
   * If the error is a 401, the session or role is gone: fail the sign-in and
   * return true. Anything else returns false and the caller carries on.
   */
  private failOn401(error: unknown): boolean {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) {
      return false;
    }
    console.error('[CloudClient] Guild call refused', error.message);
    this.authenticated = false;
    this.authorized = false;
    this.failSignIn(classifyFailure(error));
    return true;
  }

  /**
   * The check itself. Only configureFlight calls this, so it never overlaps
   * with itself.
   */
  private async runConfigure() {
    console.info('[CloudClient] Configuring cloud client');
    // Read first: awaiting after reset() would leave the old sign-in state
    // showing while the client is already unready.
    const cloudSessionToken = await getSessionToken();
    this.clearRetryTimer();
    this.reset();

    const config = getCloudConfig();

    const { cloudStorage, cloudDiscordName, cloudUpload } = config;

    console.info('[CloudClient] Configure with:', {
      cloudStorage,
      cloudDiscordName,
      cloudUpload,
    });

    this.enabled = cloudStorage;

    if (!this.enabled) {
      console.info('[CloudClient] Cloud storage is not enabled');
      this.offlineAttempt = 0;
      this.setSignIn({ state: 'off' });
      this.refreshStatus();
      return;
    }

    if (!cloudSessionToken) {
      console.warn('[CloudClient] No Discord session');
      this.offlineAttempt = 0;
      this.setSignIn({ state: 'signedOut' });
      this.refreshStatus();
      return;
    }

    this.user = cloudDiscordName;
    this.authHeader = `Bearer ${cloudSessionToken}`;
    this.setSignIn({ state: 'connecting' });
    this.refreshStatus();

    const failure = await this.loadAffiliations(false);

    if (failure) {
      this.failSignIn(failure);
      return;
    }

    // If we got this far the Discord session is valid.
    this.authenticated = true;

    const affiliation = this.affiliations[0];

    if (!affiliation) {
      console.warn('[CloudClient] User is not affiliated with Room Forty');
      this.offlineAttempt = 0;
      this.setSignIn({ state: 'refused', reason: NOT_AFFILIATED_REASON });
      this.refreshStatus();
      return;
    }

    this.guild = affiliation.guildName;
    this.user = affiliation.userName;

    this.read = affiliation.read;
    this.write = affiliation.write;
    this.del = affiliation.del;

    if (cloudUpload && !affiliation.write) {
      console.warn('[CloudClient] User is not authorized to upload');
      this.offlineAttempt = 0;
      this.setSignIn({ state: 'refused', reason: CANNOT_UPLOAD_REASON });
      this.refreshStatus();
      return;
    }

    // If we got this far the user is authorized for their configuration.
    this.authorized = true;

    // The affiliations call worked, so the session is good. These next calls
    // list the storage bucket, which can fail on its own (a storage outage
    // answers 500) while the pull desk keeps working. Only a 401 is a sign-in
    // problem; anything else is logged and we carry on connected.
    try {
      // Check the guild hasn't been migrated. If it is the user should
      // login with WCL.
      const info = await this.getGuildInfo();

      if (info.migrated) {
        console.warn('[CloudClient] Guild has been migrated');
        this.migrated = true;
        this.offlineAttempt = 0;
        this.setSignIn({ state: 'connected' });
        this.refreshStatus();
        return;
      }
    } catch (error) {
      if (this.failOn401(error)) return;
      console.warn('[CloudClient] Could not get guild info', String(error));
    }

    try {
      const usagePromise = this.getUsage();
      const limitPromise = this.getStorageLimit();
      const [usage, limit] = await Promise.all([usagePromise, limitPromise]);
      this.usage = usage;
      this.limit = limit;
    } catch (error) {
      if (this.failOn401(error)) return;
      // Usage stays 0 (unknown); nothing else depends on it.
      console.warn('[CloudClient] Could not get storage info', String(error));
    }

    this.offlineAttempt = 0;
    this.setSignIn({ state: 'connected' });
    this.startPolling();
    this.refreshStatus();
  }

  /** The sign-in waiting for Discord, if any (Cancel aborts it). */
  private discordSignIn: AbortController | null = null;

  /**
   * Authenticate the app through the private guild's Discord server
   * (main/discordSignIn has the loopback callback). Never throws: the
   * result says how it ended. Starting again cancels a sign-in still
   * waiting for Discord.
   */
  public async signInWithDiscord(
    openExternal: (url: string) => void | Promise<void>,
  ): Promise<DiscordSignInResult> {
    this.discordSignIn?.abort();
    const abort = new AbortController();
    this.discordSignIn = abort;

    let session: { userName: string; guildName: string };
    try {
      session = await runDiscordSignIn({
        startUrl: (callback) =>
          `${CloudClient.website}/auth/discord/start?callback=${encodeURIComponent(callback)}`,
        getRedirect: async (url) => {
          const response = await cloudHttp.get(url, {
            maxRedirects: 0,
            validateStatus: (status) => status >= 300 && status < 400,
          });
          const location = response.headers.location;
          return typeof location === 'string' ? location : undefined;
        },
        openExternal,
        exchange: (code) => this.exchangeDiscordCode(code),
        nameOf: (result) => result.userName,
        signal: abort.signal,
      });
    } catch (error) {
      const failure =
        error instanceof DiscordSignInError
          ? error
          : new DiscordSignInError('serverRefused', String(error));
      if (failure.code === 'cancelled') {
        console.info('[CloudClient] Discord sign-in cancelled');
      } else {
        console.warn(
          '[CloudClient] Discord sign-in failed:',
          failure.code,
          failure.detail || '',
        );
      }
      return { ok: false, reason: failure.code, message: failure.message };
    } finally {
      if (this.discordSignIn === abort) this.discordSignIn = null;
    }

    console.info('[CloudClient] Signed in with Discord as', session.userName);
    // The session is saved and the browser already says "Signed in": a
    // hiccup loading the guild now shows on the status strip, not as a
    // failed sign-in.
    try {
      await this.configure();
      await this.refreshVideos();
    } catch (error) {
      console.warn(
        '[CloudClient] Signed in, but loading the guild failed:',
        String(error),
      );
    }
    return { ok: true, ...session };
  }

  /** Stop a sign-in that is still waiting for Discord. */
  public cancelDiscordSignIn() {
    this.discordSignIn?.abort();
  }

  /** Trade the one-time login code for a session token and save it. */
  private async exchangeDiscordCode(code: string) {
    const response = await cloudHttp.post(
      `${CloudClient.api}/auth/discord/exchange`,
      { code },
    );
    const { token, userName, guildName } = response.data || {};

    if (
      typeof token !== 'string' ||
      typeof userName !== 'string' ||
      typeof guildName !== 'string'
    ) {
      throw new DiscordSignInError('invalidSession');
    }

    try {
      const cfg = ConfigService.getInstance();
      await setSessionToken(token);
      cfg.set('cloudDiscordName', userName);
      cfg.set('cloudStorage', true);
      CloudClient.viewAsRole = null;
    } catch (error) {
      // Not a network problem: the code is used up, but nothing was saved.
      throw new DiscordSignInError('saveFailed', String(error));
    }
    return { userName, guildName };
  }

  public async signOutDiscord() {
    CloudClient.viewAsRole = null;
    const cfg = ConfigService.getInstance();
    await clearSessionToken();
    cfg.set('cloudDiscordName', '');
    cfg.set('cloudStorage', false);
    await this.configure();
    send('setCloudVideos', []);
  }

  /**
   * Add a video to the WCR database.
   */
  public async postVideo(metadata: CloudMetadata) {
    console.info('[CloudClient] Adding video to database', metadata.videoName);

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/video`;
    const headers = { Authorization: this.authHeader };

    // The last step of an upload: a blip here must not strand the video, so
    // it is retried like the transfer itself.
    await this.retryUpload(metadata.videoKey, 'Saving', () =>
      cloudHttp.post(url, metadata, {
        headers,
        validateStatus: (s) => this.validateResponseStatus(s),
      }),
    );

    console.info(
      '[CloudClient] Added',
      metadata.videoName,
      'to video database.',
    );

    await this.refreshAfterMutation();

    // Always run the housekeeper after an upload so that there
    // will be space for the next upload. Don't need to wait for
    // it to finish as the result doesn't impact the client.
    this.runHousekeeping().catch((error) =>
      console.warn('[CloudClient] Housekeeping failed:', String(error)),
    );
  }

  /**
   * [RoomFortyRecorder] Upload the spell timeline for a video.
   */
  public async putTimeline(videoKey: string, timeline: SpellTimeline) {
    const guild = encodeURIComponent(this.guild);
    const key = encodeURIComponent(videoKey);
    const url = `${CloudClient.api}/guild/${guild}/video/${key}/timeline`;
    const headers = { Authorization: this.authHeader };

    await cloudHttp.put(url, timeline, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    console.info('[CloudClient] Uploaded timeline for', videoKey);
  }

  /**
   * [RoomFortyRecorder] putTimeline with the upload retry policy: network
   * trouble and stalls are retried a few times, a 4xx is final.
   */
  public putTimelineRetrying(videoKey: string, timeline: SpellTimeline) {
    return this.retryUpload(videoKey, 'Timeline upload', () =>
      this.putTimeline(videoKey, timeline),
    );
  }

  /**
   * [RoomFortyRecorder] Fetch the spell timeline for a video, or null if it
   * has none (older videos, non-raid videos).
   */
  public async getTimeline(videoKey: string): Promise<SpellTimeline | null> {
    const guild = encodeURIComponent(this.guild);
    const key = encodeURIComponent(videoKey);
    const url = `${CloudClient.api}/guild/${guild}/video/${key}/timeline`;
    const headers = { Authorization: this.authHeader };

    const res = await cloudHttp.get(url, {
      headers,
      validateStatus: (s) => s === 404 || this.validateResponseStatus(s),
    });

    return res.status === 404 ? null : (res.data as SpellTimeline);
  }

  /**
   * [RoomFortyRecorder] Pull desk: true once the Discord session is valid
   * and the guild is known, i.e. pull desk calls can be made.
   */
  public pullDeskReady() {
    return Boolean(this.authHeader && this.guild && this.authenticated);
  }

  /** The currently authenticated Discord display name, or empty if signed out. */
  public get currentUser() {
    return this.authenticated ? this.user : '';
  }

  /**
   * [RoomFortyRecorder] Where the live event stream connects, or null while
   * signed out. The URL and the auth header, for LiveEvents.
   */
  public liveTarget(): { url: string; authorization: string } | null {
    if (!this.pullDeskReady() || !this.authHeader) return null;
    return {
      url: `${CloudClient.api}/guild/${encodeURIComponent(this.guild)}/events`,
      authorization: this.authHeader,
    };
  }

  /**
   * The live event stream got a 401: look at the sign-in again (it shows the
   * reason). Same as any other 401 from a guild call.
   */
  public noteUnauthorized() {
    this.recheckAfter401();
  }

  /**
   * [RoomFortyRecorder] Pull desk: one call to /api/guild/<guild>/pulldesk.
   * Throws on any non-2xx response (axios default).
   */
  public async pullDeskRequest<T>(
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    data?: unknown,
    options: {
      contentType?: string;
      timeout?: number;
      area?: string;
      responseType?: 'json' | 'arraybuffer';
      viewAsRole?: string | null;
    } = {},
  ): Promise<T> {
    const guild = encodeURIComponent(this.guild);
    const area = options.area ?? 'pulldesk';
    const url = `${CloudClient.api}/guild/${guild}/${area}${path}`;
    const headers: Record<string, string> = {};
    if (this.authHeader) headers.Authorization = this.authHeader;
    const viewAs =
      options.viewAsRole !== undefined
        ? options.viewAsRole
        : CloudClient.viewAsRole;
    if (viewAs) headers['X-View-As-Role'] = viewAs;
    if (options.contentType) headers['Content-Type'] = options.contentType;

    const res = await cloudHttp
      .request({
        method,
        url,
        data,
        headers,
        timeout: options.timeout ?? 30000,
        // Full pull logs (Logs page) run to tens of MB gzipped.
        maxBodyLength: 160 * 1024 * 1024,
        maxContentLength: 160 * 1024 * 1024,
        responseType: options.responseType ?? 'json',
      })
      .catch((error) => {
        // A 401 here means the session or the role is gone; look again so the
        // status strip shows why. Does nothing unless we thought we were connected.
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          this.recheckAfter401();
        }
        throw error;
      });
    return res.data as T;
  }

  /**
   * [RoomFortyRecorder] Wave 6: fetch GET /api/guild/<guild>/addon/bundle with
   * ETag / 304 support. Never sends X-View-As-Role so on-disk Data.lua always
   * reflects the real signed-in user's permissions.
   */
  public async addonBundleRequest(
    etag?: string | null,
  ): Promise<
    | { status: 200; data: unknown; etag: string | null }
    | { status: 304 }
    | { status: 404 }
  > {
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/addon/bundle`;
    const headers: Record<string, string> = {};
    if (this.authHeader) headers.Authorization = this.authHeader;
    if (etag) headers['If-None-Match'] = etag;

    const res = await cloudHttp
      .request({
        method: 'get',
        url,
        headers,
        timeout: 30000,
        maxBodyLength: 32 * 1024 * 1024,
        maxContentLength: 32 * 1024 * 1024,
        responseType: 'json',
        validateStatus: (s) => (s >= 200 && s < 300) || s === 304 || s === 404,
      })
      .catch((error) => {
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          this.recheckAfter401();
        }
        throw error;
      });

    if (res.status === 304) return { status: 304 };
    if (res.status === 404) return { status: 404 };
    const nextEtag =
      typeof res.headers?.etag === 'string' ? res.headers.etag : null;
    return { status: 200, data: res.data, etag: nextEtag };
  }

  /**
   * [RoomFortyRecorder] Wave 6 personal layer: GET or PUT
   * /api/guild/<guild>/addon/personal. Never sends X-View-As-Role, so it is
   * always the signed-in caller's own doc. Returns the status instead of
   * throwing on 403 / 404 / 413 so the caller can map them to a message.
   */
  public async addonPersonalRequest(
    method: 'get' | 'put',
    body?: { buckets: Record<string, unknown> },
  ): Promise<{ status: number; data: unknown }> {
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/addon/personal`;
    const headers: Record<string, string> = {};
    if (this.authHeader) headers.Authorization = this.authHeader;

    const res = await cloudHttp
      .request({
        method,
        url,
        headers,
        data: method === 'put' ? body : undefined,
        timeout: 30000,
        maxBodyLength: 2 * 1024 * 1024,
        maxContentLength: 2 * 1024 * 1024,
        responseType: 'json',
        validateStatus: (s) =>
          (s >= 200 && s < 300) || s === 403 || s === 404 || s === 413,
      })
      .catch((error) => {
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          this.recheckAfter401();
        }
        throw error;
      });
    return { status: res.status, data: res.data };
  }

  /**
   * Get an object and write it to a file.
   */
  public async getAsFile(
    key: string,
    url: string,
    dir: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    progressCallback = (_progress: number) => {},
  ) {
    console.info('[CloudClient] Downloading file from cloud store', key);

    const headers = { Authorization: this.authHeader };
    const encGuild = encodeURIComponent(this.guild);
    const encKey = encodeURIComponent(key);

    const sizeUrl = `${CloudClient.api}/guild/${encGuild}/video/${encKey}/size`;

    const sizeRsp = await cloudHttp.get(sizeUrl, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const sizeData = sizeRsp.data;
    const { bytes } = sizeData;

    console.info('[CloudClient] Bytes to download', bytes, 'for key', key);

    const safeKey = path.basename(key);
    if (!safeKey || safeKey === '.' || safeKey === '..') {
      throw new Error(`Invalid video key: ${key}`);
    }

    const file = path.join(dir, safeKey);
    // Written here and renamed when whole. The name has no ".mp4" so the
    // video scan never picks it up, and a failure can't touch a video that
    // is already on disk under the real name.
    const partial = path.join(dir, `${path.basename(safeKey, '.mp4')}.part`);

    try {
      await withStallGuard(async (signal, record) => {
        // Don't worry about 401s here, this is direct to R2.
        const response = await cloudHttp.get(url, {
          responseType: 'stream',
          // No total timeout: the stall guard cuts it off if bytes stop.
          timeout: 0,
          signal,
          onDownloadProgress: (event) => {
            record(event.loaded);
            if (Number.isFinite(bytes) && bytes > 0) {
              progressCallback(
                Math.min(100, Math.round((100 * event.loaded) / bytes)),
              );
            }
          },
        });

        // pipeline fails if the download breaks half way (a plain pipe
        // would hang) and closes the file.
        await pipeline(response.data, fs.createWriteStream(partial));
      });
      let renameError: unknown;
      const renamed = await retryOperation(async () => {
        try {
          await fs.promises.rename(partial, file);
        } catch (err) {
          renameError = err;
          throw err;
        }
      });
      if (!renamed) {
        throw (
          renameError ??
          new Error(`Failed to move downloaded file into place: ${safeKey}`)
        );
      }
    } catch (error) {
      // Never leave half a video behind; only the partial is removed.
      await fs.promises.rm(partial, { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * One video upload step, tried up to UPLOAD_ATTEMPTS times with a short
   * wait between: a stall or a dropped connection is retried, a 4xx from the
   * server (taken, too big, not allowed) is final.
   */
  private retryUpload<T>(key: string, step: string, fn: () => Promise<T>) {
    return withRetry(fn, {
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      classify: classifyUpload,
      maxAttempts: UPLOAD_ATTEMPTS,
      onRetry: ({ attempt, delayMs, error }) => {
        console.warn(
          `[CloudClient] ${step} of ${key} failed (attempt ${attempt} of ${UPLOAD_ATTEMPTS}), trying again in ${Math.round(delayMs / 1000)} s:`,
          axios.isAxiosError(error) ? error.message : String(error),
        );
      },
      // A 401: wait for the sign-in check, and go on only if it passed.
      onAuth: async () => {
        await this.waitForSignIn(20000);
        return this.pullDeskReady();
      },
    });
  }

  /**
   * Sign a PUT URL by requesting the WCR API signs it. This is our protection
   * against malicious uploads; the content length is included in the header
   * and the WCR API checks the current bucket usage before approving.
   */
  private async signPutUrl(key: string, bytes: number) {
    console.info('[CloudClient] Getting signed PUT URL', key, bytes);

    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);

    const url = `${CloudClient.api}/guild/${guild}/upload`;
    const body = { key, bytes };

    const response = await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = response;
    return data.signed;
  }

  /**
   * Create a multi part upload by calling the WCR API to get a list of signed
   * URLs for each part. Once we've uploaded to each URL in turn, must call
   * completeMultiPartUpload.
   */
  private async createMultiPartUpload(
    key: string,
    length: number,
  ): Promise<CreateMultiPartUploadResponseBody> {
    console.info('[CloudClient] Create signed multipart upload', key, length);

    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/create-multipart-upload`;

    const body = {
      key,
      total: length,
      part: this.multiPartSizeBytes,
    };

    const response = await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = response;
    return data;
  }

  /**
   * Complete a multipart upload by calling the WCR API.
   */
  private async completeMultiPartUpload(key: string, etags: string[]) {
    console.info('[CloudClient] Complete signed multipart upload', key);

    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/complete-multipart-upload`;

    const body: CompleteMultiPartUploadRequestBody = {
      etags,
      key,
    };

    await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });
  }

  /**
   * Write a file into R2.
   *
   * @param file file path to upload
   * @param rate rate of upload in MB/s, or -1 to signify no limit
   */
  public async putFile(
    file: string,
    rate = -1,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    progressCallback = (_progress: number) => {},
  ) {
    const key = path.basename(file);

    console.info(
      '[CloudClient] Uploading',
      file,
      'to',
      key,
      'with rate limit',
      rate,
    );

    const stats = await fs.promises.stat(file);

    if (stats.size < this.multiPartSizeBytes) {
      await this.doSinglePartUpload(file, rate, progressCallback);
    } else {
      await this.doMultiPartUpload(file, rate, progressCallback);
    }
  }

  /**
   * Start listening for updates using WebSocket.
   */
  public startPolling() {
    this.polling = true;

    if (!CloudClient.poll) {
      console.info('[CloudClient] Start HTTP polling');
      // Never leave an earlier poller running beside the new one.
      this.clearPollingTimer();
      this.pollingTimer = setInterval(() => this.pullCloudData(), 30000);
      this.pullCloudData();
      return;
    }

    console.info('[CloudClient] Start WebSocket polling');
    this.connectPollingWebsocket();
  }

  private clearPollingTimer() {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  /**
   * Stop listening for updates using WebSocket or HTTP polling.
   */
  public stopPolling() {
    console.info('[CloudClient] Stop cloud polling');
    this.polling = false;
    this.clearPollingTimer();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /**
   * Start listening for updates using WebSocket.
   */
  private connectPollingWebsocket() {
    console.info('[CloudClient] Connecting WebSocket for updates');

    if (this.ws) {
      this.ws.close();
      this.ws.removeAllListeners();
      this.ws = null;
    }

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.poll}?guild=${guild}`;
    const headers = { Authorization: this.authHeader };
    this.ws = new WebSocket(url, { headers, followRedirects: true });

    this.ws.on('open', () => {
      console.info('[CloudClient] WebSocket connection established');

      // Once the websocket is open we do a single pull of all the data. After
      // this we can rely on the websocket to notify us of changes. We will
      // come through this again if the websocket has to reconnect so we can
      // be sure we won't have missed updates meanwhile.
      this.pullCloudData();

      // Any open chat windows must be refreshed in case we missed
      // messages while the websocket was disconnected.
      send('refreshChatMessages');
    });

    this.ws.on('message', (data) => this.handleWebsocketMessage(data));

    this.ws.on('error', (error) => {
      console.warn('[CloudClient] WebSocket error:', error);
    });

    this.ws.on('close', (code, reason) => {
      console.warn('[CloudClient] WebSocket closed:', code, reason);

      if (this.ws) {
        // The websocket has been closed, clean up the listeners so it
        // can be garbage collected to avoid a memory leak.
        this.ws.removeAllListeners();
      }

      this.ws = null;
    });
  }

  /**
   * Get the total R2 space in use by the guild.
   */
  public async getUsage() {
    console.info('[CloudClient] Get usage from API');

    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/usage`;

    const response = await cloudHttp.get(url, {
      headers,
      timeout: CONFIGURE_TIMEOUT_MS,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = response;
    const { bytes } = data;
    console.info('[CloudClient] Usage was', bytes);
    return bytes;
  }

  /**
   * Get guild max storage.
   */
  public async getStorageLimit() {
    console.info('[CloudClient] Get storage limit from API');
    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/limit`;

    const response = await cloudHttp.get(url, {
      headers,
      timeout: CONFIGURE_TIMEOUT_MS,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = response;
    const { bytes } = data;

    console.info('[CloudClient] Storage limit was', bytes);
    return bytes;
  }

  /**
   * Get the guilds the user is affiliated with.
   */
  private async getUserAffiliations(
    logoutOn401: boolean,
  ): Promise<TAffiliation[]> {
    console.info('[CloudClient] Get user affiliations');

    const headers = { Authorization: this.authHeader };
    const url = `${CloudClient.api}/user/affiliations`;

    const cfg: AxiosRequestConfig = { headers, timeout: CONFIGURE_TIMEOUT_MS };

    if (logoutOn401) {
      cfg.validateStatus = (s) => this.validateResponseStatus(s);
    }

    const response = await cloudHttp.get(url, cfg);

    const { data } = response;
    const affiliations = z.array(Affiliation).parse(data);
    console.info('[CloudClient] Got user affiliations', affiliations);
    return affiliations;
  }

  /**
   * Call the API to run housekeeping, typically called after a video
   * upload, but theorically safe to call whenever. Logs the result.
   */
  public async runHousekeeping() {
    console.info('[CloudClient] Run housekeeper');

    const headers = { Authorization: this.authHeader };
    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/housekeeper`;

    const response = await cloudHttp.post(url, undefined, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = response;
    console.info('[CloudClient] Housekeeping results:', data);
  }

  /**
   * Pull the entire guild state from the WCR API and refresh the frontend.
   */
  private async pullCloudData() {
    console.info('[CloudClient] Refresh cloud data');

    try {
      // Trigger videos to be refreshed. No need to await this.
      this.refreshVideos().catch((error) =>
        console.error('[CloudClient] Failed to refresh videos', String(error)),
      );

      // Make sure we have the latest limit and usage for the guild.
      const [usage, limit] = await Promise.all([
        this.getUsage(),
        this.getStorageLimit(),
      ]);
      this.usage = usage;
      this.limit = limit;
      this.refreshStatus();
    } catch (error) {
      console.error(
        '[CloudClient] Failed to refresh cloud data',
        String(error),
      );
    }
  }

  /**
   * Get the content type based on the key name. It's good to pass the to
   * R2 as if we set a video content type, a link to it will be played by
   * browsers, rather than just downloading the file.
   */
  private static getContentType(key: string) {
    if (key.endsWith('.mp4')) {
      return 'video/mp4';
    }

    if (key.endsWith('.png')) {
      return 'image/png';
    }

    console.error('[CloudClient] Tried to upload invalid file type', key);
    throw new Error('Tried to upload invalid file type');
  }

  /**
   * Upload a file to S3 in as a single part. Will fail if the file is larger
   * than 10GB.
   */
  private async doSinglePartUpload(
    file: string,
    rate: number,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    progressCallback = (_progress: number) => {},
  ) {
    const key = path.basename(file);
    const stats = await fs.promises.stat(file);
    const contentType = CloudClient.getContentType(key);

    const config: AxiosRequestConfig = {
      headers: { 'Content-Length': stats.size, 'Content-Type': contentType },

      // Without this, we buffer the whole file (which can be several GB)
      // into memory which is just a disaster. This makes me want to pick
      // a different HTTP library. https://github.com/axios/axios/issues/1045.
      maxRedirects: 0,

      // No total timeout (a big file takes a while); see withStallGuard.
      timeout: 0,

      // Apply the rate limit here if it's in-play.
      // Convert units from MB/s to bytes per sec.
      maxRate: rate > 0 ? rate * 1024 ** 2 : undefined,
    };

    const start = new Date();

    // Try the upload a few times to allow for network errors, R2 errors or
    // anything else intermittent going wrong. A failure that survives that
    // is thrown, so the caller can show the reason.
    await this.retryUpload(key, 'Upload', async () => {
      // A fresh URL every attempt: they last an hour, and a big rate-limited
      // upload that stalls late would retry with an expired one. (Signing
      // again for your own reservation is allowed.)
      const signedUrl = await this.signPutUrl(key, stats.size);
      const stream = fs.createReadStream(file);

      try {
        // Don't worry about 401s here, this is direct to R2.
        await withStallGuard((signal, record) =>
          cloudHttp.put(signedUrl, stream, {
            ...config,
            signal,
            onUploadProgress: (event) => {
              record(event.loaded);
              progressCallback(Math.round((100 * event.loaded) / stats.size));
            },
          }),
        );
      } catch (error) {
        if (axios.isAxiosError(error)) {
          logAxiosError(
            '[CloudClient] Single part upload failure: ' + key,
            error,
          );
        }
        throw error;
      } finally {
        stream.destroy();
      }
    });

    const duration = (new Date().valueOf() - start.valueOf()) / 1000;

    console.info(
      '[CloudClient] Single part upload of',
      file,
      `(${stats.size} bytes) took`,
      duration,
      'seconds',
    );
  }

  /**
   * Upload a file to S3 with a multipart approach. Use this method for files
   * larger than 4.995GB as per the Cloudflare docs.
   */
  private async doMultiPartUpload(
    file: string,
    rate: number,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    progressCallback = (_progress: number) => {},
  ) {
    const key = path.basename(file);
    const stats = await fs.promises.stat(file);
    const contentType = CloudClient.getContentType(key);

    const signedMultipartUpload = await this.createMultiPartUpload(
      key,
      stats.size,
    );

    const start = new Date();
    const { urls } = signedMultipartUpload;

    let offset = 0;
    let remaining = stats.size;

    const numParts = urls.length;
    console.debug('[CloudClient] Multipart upload has', numParts, 'parts');
    const etags: string[] = [];

    // Loop through each of the signed upload URLs, uploading to each in
    // turn. We need to keep track of the etags returned to use when
    // completing the multipart upload.
    for (let part = 0; part < numParts; part++) {
      console.debug('[CloudClient] Starting part', part + 1);

      const url = urls[part];

      const bytes =
        remaining > this.multiPartSizeBytes
          ? this.multiPartSizeBytes
          : remaining;

      const config: AxiosRequestConfig = {
        headers: { 'Content-Length': bytes, 'Content-Type': contentType },

        // Without this, we buffer the whole file (which can be several GB)
        // into memory which is just a disaster. This makes me want to pick
        // a different HTTP library. https://github.com/axios/axios/issues/1045.
        maxRedirects: 0,

        // No total timeout; see withStallGuard.
        timeout: 0,

        // Apply the rate limit here if it's in-play.
        // Convert units from MB/s to bytes per sec.
        maxRate: rate > 0 ? rate * 1024 ** 2 : undefined,
      };

      // Retry each part a few times on failure to allow for intermittent
      // failures the same way we do for single part uploads. The last
      // failure is thrown.
      const rsp = await this.retryUpload(key, `Part ${part + 1}`, async () => {
        const stream = fs.createReadStream(file, {
          start: offset,
          end: offset + bytes - 1,
        });

        try {
          // Don't worry about 401s here, this is direct to R2.
          return await withStallGuard((signal, record) =>
            cloudHttp.put(url, stream, {
              ...config,
              signal,
              onUploadProgress: (event) => {
                record(event.loaded);
                // This determines the total progress made, accounting for the
                // progress we are through the parts. It falls a bit short on
                // the final part, assuming it's the same size as the others,
                // but it's good enough.
                const previous = 100 * (part / numParts);
                const current = 100 * (event.loaded / bytes);
                const normalized = (1 / numParts) * current;
                progressCallback(Math.round(previous + normalized));
              },
            }),
          );
        } catch (error) {
          if (axios.isAxiosError(error)) {
            logAxiosError('[CloudClient] Multipart failure: ' + key, error);
          }
          throw error;
        } finally {
          stream.destroy();
        }
      });

      const { headers } = rsp;
      const { etag } = headers;

      if (!etag) {
        console.error('[CloudClient] No etag in response headers', key);
        throw new Error('Multipart upload failed, no etag header');
      }

      // Weirdly axios returns this with quotes included, strip them off.
      const etagNoQuotes = etag.replaceAll('"', '');
      etags.push(etagNoQuotes);

      console.debug(
        '[CloudClient] Finished part',
        part + 1,
        'etag',
        etagNoQuotes,
      );

      // Increment the offset into the file for the next go round the loop.
      offset += bytes;
      remaining -= bytes;

      // Update the progress bar on the frontend. It's a bit worse we only
      // update every time we complete a part here (which are 1GB each), so
      // UX probably a bit worse. Maybe can do better.
      progressCallback(Math.round((100 * offset) / stats.size));
    }

    await this.completeMultiPartUpload(key, etags);
    const duration = (new Date().valueOf() - start.valueOf()) / 1000;

    console.info(
      '[CloudClient] Multipart part upload of',
      file,
      `(${stats.size} bytes) took `,
      duration,
      'seconds',
    );
  }

  /**
   * Get a shareable link for a video.
   */
  public async getShareableLink(videoName: string) {
    console.info('[CloudClient] Getting shareable link', videoName);

    const guild = encodeURIComponent(this.guild);
    const video = encodeURIComponent(videoName);
    const url = `${CloudClient.api}/guild/${guild}/video/${video}/link`;
    const headers = { Authorization: this.authHeader };

    const response = await cloudHttp.post(url, undefined, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { id } = z.object({ id: z.string().min(1) }).parse(response.data);
    console.info('[CloudClient] Got shareable link', videoName, id);
    return `${CloudClient.website}/link/${encodeURIComponent(id)}`;
  }

  /**
   * Stop sharing a video: its public link stops working. The server allows
   * whoever shared it, the uploader or an officer, and says so in plain
   * language when it refuses, which is passed on.
   */
  public async stopSharing(videoName: string) {
    console.info('[CloudClient] Stopping sharing', videoName);

    const guild = encodeURIComponent(this.guild);
    const video = encodeURIComponent(videoName);
    const url = `${CloudClient.api}/guild/${guild}/video/${video}/link`;
    const headers = { Authorization: this.authHeader };

    const response = await cloudHttp.delete(url, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });
    // Older servers answer { removed } only (and before that, nothing).
    const count = (value: unknown) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : undefined;
    };
    return {
      removed: count(response?.data?.removed),
      clips: count(response?.data?.clips),
    };
  }

  /**
   * Validate the response status. This is basically just default behaviour plus
   * a check for 401 status codes.
   */
  private validateResponseStatus(status: number) {
    if (status === 401) {
      this.recheckAfter401();
    }

    return status >= 200 && status < 300;
  }

  /**
   * A request got a 401, so the session or the role may have gone. Check
   * again, which also fetches the server's reason. Only when we thought we
   * were connected: if we already know we're signed out, expired or refused,
   * more 401s say nothing new and must not restart the check.
   */
  private recheckAfter401() {
    if (this.signIn.state !== 'connected' || this.configureFlight.running) {
      return;
    }
    console.warn('[CloudClient] Got a 401, checking the sign-in again');
    // Flip to connecting before the async token read so concurrent 401s don't
    // queue a second check and waitForSignIn() waits for the result.
    this.setSignIn({ state: 'connecting' });
    this.configure();
  }

  private setupListeners() {
    ipcMain.on('reconfigureCloud', async () => {
      console.info('[CloudClient] Reconfiguring cloud client');
      // A person asked (Try now, settings): start the backoff over.
      this.offlineAttempt = 0;
      this.configure();
    });

    // After sleep the network often isn't back yet, so look again in a few
    // seconds instead of waiting out a long backoff.
    app.whenReady().then(() => {
      powerMonitor.on('resume', () => {
        if (this.signIn.state !== 'offline') return;
        this.offlineAttempt = 0;
        this.scheduleRetry(3000);
        this.refreshStatus();
      });
    });

    ipcMain.handle('getShareableLink', async (_event, args) => {
      const videoName = args[0];
      const shareable = await this.getShareableLink(videoName);
      clipboard.writeText(shareable);
    });

    // Answers instead of throwing: an IPC error would bury the server's
    // plain-language refusal in Electron's wrapper text.
    ipcMain.handle('stopSharingLink', async (_event, args) => {
      try {
        // No refresh here: it would take the player out of fullscreen. The
        // player hides the button until the 30-second poll brings the new
        // shared, stopsLink, stopsClips and canStopSharing.
        const { removed, clips } = await this.stopSharing(args[0]);
        return { ok: true as const, removed, clips };
      } catch (error) {
        const rsp = axios.isAxiosError(error)
          ? error.response?.data
          : undefined;
        const message =
          rsp && typeof rsp.error === 'string'
            ? rsp.error
            : error instanceof Error
              ? error.message
              : '';
        return { ok: false as const, error: message };
      }
    });

    ipcMain.on('deleteVideosCloud', async (_event, args) => {
      const videos = args as RendererVideo[];
      const toDelete = videos.filter((v) => v.cloud).map((v) => v.videoName);
      if (toDelete.length < 1) return;
      this.deleteVideos(toDelete).catch((e) => this.reportFailure(e));
    });

    // VideoButton event listeners.
    ipcMain.on('videoButtonCloud', async (_event, args) => {
      const ready = await this.ready();
      const action = args[0] as string;

      if (!ready) {
        console.warn('[Manager] Cannot process event', action, args);
        return;
      }

      if (action === 'protect') {
        const protect = args[1] as boolean;
        const videos = args[2] as RendererVideo[];
        const cloud = videos.filter((v) => v.cloud);
        const toProtect = cloud.map((v) => v.videoName);
        if (toProtect.length < 1) return;
        this.protectVideos(toProtect, protect).catch((e) =>
          this.reportFailure(e),
        );
      }

      if (action === 'tag') {
        const tag = args[1] as string;
        const videos = args[2] as RendererVideo[];
        const cloud = videos.filter((v) => v.cloud);
        const toTag = cloud.map((v) => v.videoName);
        if (toTag.length < 1) return;
        this.tagVideos(toTag, tag).catch((e) => this.reportFailure(e));
      }

      if (action === 'download') {
        const video = args[1] as RendererVideo;
        VideoProcessQueue.getInstance().queueDownload(video);
      }

      if (action === 'upload') {
        const src = args[1] as string;
        const item: UploadQueueItem = { path: src };
        VideoProcessQueue.getInstance().queueUpload(item);
      }
    });
  }

  /**
   * Handle a websocket message, typically a notification of a change to the
   * guild video store.
   */
  private handleWebsocketMessage(data: RawData) {
    const msg = data.toString();
    const index = msg.indexOf(':');

    if (index === -1) {
      // Any message we need to take action on has a colon in it.
      // This is a ping/pong or something else we don't care about.
      return;
    }

    // Messages beyond this point are of the form key:value. Just log the key
    // to illustrate what it is. Messages may contain signed video URLs which
    // we don't want in the log.
    const key = msg.slice(0, index);
    const value = msg.slice(index + 1);
    console.info('[CloudClient] Received WebSocket message with key:', key);

    if (key === VideoMessages.CREATE) {
      const video = JSON.parse(value);
      console.info('[CloudClient] Adding cloud video', video.videoName);
      const rv = cloudSignedMetadataToRendererVideo(video);
      send('displayAddCloudVideo', rv);
      return;
    }

    if (key === VideoMessages.DELETE) {
      console.info('[CloudClient] Batching cloud video removal', value);
      this.videoDeleteBatch.push(value);
      return;
    }

    if (key === VideoMessages.PROTECT) {
      console.info('[CloudClient] Batching cloud video protection', value);
      this.videoProtectBatch.push(value);
      return;
    }

    if (key === VideoMessages.UNPROTECT) {
      console.info('[CloudClient] Batching cloud video unprotection', value);
      this.videoUnprotectBatch.push(value);
      return;
    }

    if (key === VideoMessages.TAG) {
      // Special case as we need to get the tag value as well. Encoding
      // the videoName with URL encoding in-case it has a colon in it, feels
      // like something Blizzard might do. Format is vt:URLEncodedvideoName:tag
      const tagIndex = value.indexOf(':');

      if (tagIndex === -1) {
        console.warn('[CloudClient] Invalid tag message', msg);
        return;
      }

      const encodedVideoName = value.slice(0, tagIndex);
      const videoName = decodeURIComponent(encodedVideoName);
      const tag = value.slice(tagIndex + 1);

      console.info('[CloudClient] Tagging cloud video', videoName, tag);
      send('displayTagCloudVideo', videoName, tag);
      return;
    }

    if (key === VideoMessages.CHAT_CREATE) {
      console.info('[CloudClient] Video chat message received');
      const message = JSON.parse(value);
      send('displayAddChatMessage', message);
      return;
    }

    if (key === VideoMessages.CHAT_DELETE) {
      console.info('[CloudClient] Video chat message delete received');
      const id = parseInt(value, 10);
      send('displayDeleteChatMessage', id);
      return;
    }

    if (key === GuildMessages.USAGE) {
      console.info('[CloudClient] Guild usage message received', value);
      this.usage = parseInt(value, 10);
      this.refreshStatus();
      return;
    }

    if (key === GuildMessages.LIMIT) {
      console.info('[CloudClient] Guild limit message received', value);
      this.limit = parseInt(value, 10);
      this.refreshStatus();
      return;
    }

    console.info('[CloudClient] No action on this message');
  }

  public async getOrCreateChatCorrelator(video: RendererVideo) {
    console.info('[CloudClient] Get or create chat correlator');

    const { category, uniqueHash, start, videoName, duration, clippedAt } =
      video;

    if (!start || !uniqueHash) {
      console.error(
        '[CloudClient] Unable to get or create chat correlator for this video',
        category,
        start,
        uniqueHash,
        videoName,
        duration,
        clippedAt,
      );

      throw new Error('Unable to get or create chat correlator for this video');
    }

    // Build the URL based on whether we need a named correlator or not. For
    // clips and manual we can't rely on the uniqueHash to actually be unique
    // so we have to build a unique name for the chat correlator.
    const guild = encodeURIComponent(this.guild);
    let url = `${CloudClient.api}/guild/${guild}/`;

    if (category === VideoCategory.Manual || category === VideoCategory.Clips) {
      let uniqueName = `${encodeURIComponent(videoName)} - ${duration.toFixed(2)}`;

      if (category === VideoCategory.Clips) {
        // Clips default to 30s so decent chance of a collision, so
        // also add the clippedAt time.
        uniqueName += ` - ${clippedAt}`;
      }

      url += `named-chat/${uniqueName}`;
    } else {
      url += `chat/${uniqueHash}/${start}`;
    }

    const headers = { Authorization: this.authHeader };

    const rsp = await cloudHttp.post(url, undefined, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { correlator } = z.object({ correlator: z.string() }).parse(rsp.data);
    console.info('[CloudClient] Got chat correlator', correlator);
    return correlator;
  }

  public async getChatMessages(correlator: string) {
    console.info(
      '[CloudClient] Getting chat messages for correlator',
      correlator,
    );

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/chat/${correlator}`;
    const headers = { Authorization: this.authHeader };

    const rsp = await cloudHttp.get(url, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const chatMessages = z.array(ChatMessageWithId).parse(rsp.data);

    console.info(
      '[CloudClient] Got',
      chatMessages.length,
      'chat messages for correlator',
      correlator,
    );

    return chatMessages;
  }

  public async postChatMessage(correlator: string, message: string) {
    console.info(
      '[CloudClient] Posting chat message for video',
      correlator,
      message,
    );

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/chat/${correlator}`;
    const headers = { Authorization: this.authHeader };
    const body = { message };

    await cloudHttp.post(url, body, {
      headers,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    console.info(
      '[CloudClient] Successfully posted chat message',
      message,
      'for correlator',
      correlator,
    );

    if (!CloudClient.poll) send('refreshChatMessages');
  }

  public async deleteChatMessage(id: number) {
    console.info('[CloudClient] Deleting chat message with id', id);

    const guild = encodeURIComponent(this.guild);
    const url = `${CloudClient.api}/guild/${guild}/chat/${id}`;
    const headers = { Authorization: this.authHeader };

    try {
      await cloudHttp.delete(url, {
        headers,
        validateStatus: (s) => this.validateResponseStatus(s),
      });
    } catch (error) {
      this.reportFailure(error);
      return;
    }

    console.info('[CloudClient] Successfully deleted chat message with id', id);

    if (!CloudClient.poll) send('refreshChatMessages');
  }

  public async getKeystoneTimers(
    mapId: number,
  ): Promise<TKeystoneTimerResponse> {
    console.info('[CloudClient] Get keystone timers for', mapId);
    const url = `${CloudClient.api}/keystone/timer/${mapId}`;

    const rsp = await cloudHttp.get(url, {
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const { data } = rsp;
    const parsed = KeystoneTimerResponse.parse(data);

    console.info(
      '[CloudClient] Successfully got keystone timers for',
      mapId,
      parsed,
    );

    return parsed;
  }

  public async getGuildInfo() {
    console.info('[CloudClient] Get guild info for guild', this.guild);

    const url = `${CloudClient.api}/guild/${encodeURIComponent(this.guild)}`;
    const headers = { Authorization: this.authHeader };

    const rsp = await cloudHttp.get(url, {
      headers,
      timeout: CONFIGURE_TIMEOUT_MS,
      validateStatus: (s) => this.validateResponseStatus(s),
    });

    const info = PublicGuildInfo.parse(rsp.data);
    console.info('[CloudClient] Successfully got guild info', info);
    return info;
  }
}
