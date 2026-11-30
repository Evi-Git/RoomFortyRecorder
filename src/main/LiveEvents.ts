import http from 'http';
import https from 'https';
import { app } from 'electron';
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

  private constructor() {
    this.connection = this.build();
  }

  private build(): LiveConnection {
    return createLiveConnection({
      transport: (request, handlers) => {
        const target = CloudClient.getInstance().liveTarget();
        if (!target) {
          // Signed out between start and connect: not an error to retry on.
          setTimeout(() => handlers.onEnd({ message: 'not signed in' }), 0);
          return { abort() {} };
        }
        return httpTransport(target)(request, handlers);
      },
      onEvent: (event) => send('liveEvent', event),
      onStatus: (status) => {
        send('liveEvent', { event: 'liveStatus', data: status, id: null });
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
          // A different sign-in or guild: start over.
          this.connection.stop();
        }
        this.targetKey = key;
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
  }

  public stop() {
    this.targetKey = null;
    this.connection.stop();
  }
}
