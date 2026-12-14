import http from 'http';
import https from 'https';
import { app, powerMonitor } from 'electron';
import CloudClient from 'storage/CloudClient';
import { send } from './main';
import { isSendableVersion } from './appVersionHeader';
import {
  LiveConnection,
  LiveStatus,
  Transport,
  createLiveConnection,
} from './liveConnection';

/**
 * [RoomFortyRecorder] The app's one live connection to the guild server
 * (GET /api/guild/<guild>/events, Server-Sent Events). Starts when the guild
 * sign-in is connected, stops when it isn't. Every server event goes to the
 * renderer on the `liveEvent` channel; the rules for reconnecting live in
 * liveConnection.ts. Costs one idle HTTPS connection: the server sends a
 * ~7-byte ping every 20 s (about 1 KB an hour) plus the events themselves.
 */

/** Wait after wake from sleep so the network has a moment to come back. */
const RESUME_SETTLE_MS = 3_000;

/** A request over Node's http(s), no timeout (the stream is meant to idle). */
const httpTransport =
  (target: { url: string; authorization: string }): Transport =>
  (request, handlers) => {
    const url = new URL(target.url);
    const headers: Record<string, string> = {
      Authorization: target.authorization,
      Accept: 'text/event-stream',
      'Cache-Control': 'no-cache',
    };
    const version = app.getVersion();
    if (isSendableVersion(version)) headers['X-App-Version'] = version;
    if (request.lastEventId) headers['Last-Event-ID'] = request.lastEventId;

    const client = url.protocol === 'https:' ? https : http;
    let ended = false;
    const finish = (error?: { code?: string; message?: string }) => {
      if (ended) return;
      ended = true;
      handlers.onEnd(error);
    };
    const req = client.request(url, { method: 'GET', headers }, (res) => {
      handlers.onResponse(res.statusCode ?? 0);
      if (res.statusCode !== 200) {
        res.resume();
        return;
      }
      res.on('data', (chunk: Buffer) => handlers.onData(chunk));
      res.on('end', () => finish());
      res.on('error', (error: NodeJS.ErrnoException) =>
        finish({ code: error.code, message: error.message }),
      );
      res.on('close', () => finish());
    });
    req.on('error', (error: NodeJS.ErrnoException) =>
      finish({ code: error.code, message: error.message }),
    );
    req.on('socket', (socket) => {
      socket.setKeepAlive(true, 30_000);
    });
    req.end();
    return {
      abort: () => {
        ended = true;
        req.destroy();
      },
    };
  };

export default class LiveEvents {
  private static instance: LiveEvents;

  static getInstance() {
    LiveEvents.instance ??= new LiveEvents();
    return LiveEvents.instance;
  }

  private connection: LiveConnection;

  /** What the running connection was started for (a new sign-in restarts it). */
  private targetKey: string | null = null;

  private watching = false;

  private resumeTimer: ReturnType<typeof setTimeout> | null = null;

  private eventListeners = new Set<
    (event: { event: string; data: unknown; id?: string | null }) => void
  >();

  private statusListeners = new Set<(status: LiveStatus) => void>();

  private constructor() {
    this.connection = this.build();
  }

  /** Subscribe in the main process to incoming SSE events (returns unsubscribe). */
  public onEvent(
    listener: (event: {
      event: string;
      data: unknown;
      id?: string | null;
    }) => void,
  ): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  /** Subscribe in the main process to SSE connection status changes (returns unsubscribe). */
  public onStatus(listener: (status: LiveStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private build(): LiveConnection {
    return createLiveConnection({
      transport: (request, handlers) => {
        const target = CloudClient.getInstance().liveTarget();
        if (!target) {
          // Sign-in is offline or re-checking: pause quietly instead of
          // spinning in a retry loop; watch() starts again on 'connected'.
          let aborted = false;
          queueMicrotask(() => {
            if (!aborted) this.connection.pause();
          });
          return {
            abort() {
              aborted = true;
            },
          };
        }
        return httpTransport(target)(request, handlers);
      },
      onEvent: (event) => {
        send('liveEvent', event);
        this.eventListeners.forEach((fn) => {
          try {
            fn(event);
          } catch (err) {
            console.warn('[LiveEvents] Main listener failed:', String(err));
          }
        });
      },
      onStatus: (status) => {
        send('liveEvent', { event: 'liveStatus', data: status, id: null });
        this.statusListeners.forEach((fn) => {
          try {
            fn(status);
          } catch (err) {
            console.warn(
              '[LiveEvents] Main status listener failed:',
              String(err),
            );
          }
        });
      },
      onUnauthorized: () => CloudClient.getInstance().noteUnauthorized(),
      log: (message) => console.info(message),
    });
  }

  /** The state for the `liveStatus` IPC action. */
  public status(): LiveStatus {
    return this.connection.status();
  }

  /** The id the server gave this stream (for doc subscriptions), or null. */
  public connectionId(): string | null {
    const { state, connectionId } = this.connection.status();
    return state === 'open' ? connectionId : null;
  }

  /** Follow the guild sign-in: connect while it is connected. Call once. */
  public watch(client: CloudClient) {
    if (this.watching) return;
    this.watching = true;
    const apply = (state: string) => {
      if (state === 'connected') {
        const target = client.liveTarget();
        if (!target) return;
        const key = `${target.url}|${target.authorization}`;
        if (this.targetKey !== null && this.targetKey !== key) {
          // A different sign-in or guild: forget any old 401 cool-down and start over.
          this.connection.resetAuthCooldown();
          this.connection.stop();
        }
        this.targetKey = key;
        if (this.connection.status().state === 'closed') {
          // Back online while sitting on a reconnect backoff: connect right away.
          this.connection.reconnectNow();
        }
        this.connection.start();
      } else if (
        state === 'off' ||
        state === 'signedOut' ||
        state === 'expired' ||
        state === 'refused'
      ) {
        this.stop();
      }
      // 'connecting' and 'offline': leave the stream to its own retries.
    };
    client.onSignInChange((next) => apply(next.state));
    apply(client.signInSnapshot().state);

    // After sleep the TCP socket can sit half-open until the 60 s idle
    // timeout; reconnect promptly once the network has had a moment to wake.
    app
      .whenReady()
      .then(() => {
        powerMonitor.on('resume', () => {
          if (this.resumeTimer) clearTimeout(this.resumeTimer);
          this.resumeTimer = setTimeout(() => {
            this.resumeTimer = null;
            const { state } = this.connection.status();
            if (state === 'open' || state === 'closed') {
              this.connection.reconnectNow();
            }
          }, RESUME_SETTLE_MS);
        });
      })
      .catch(() => {});
  }

  public stop() {
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    this.targetKey = null;
    this.connection.resetAuthCooldown();
    this.connection.stop();
  }
}
