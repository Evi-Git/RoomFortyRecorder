// [RoomFortyRecorder] The "what next" rules for the guild server's live event
// stream (GET /events): connecting, reconnecting with backoff, noticing a dead
// connection, and what each kind of answer means. The actual HTTP request is
// handed in as a `transport`, so nothing here touches Electron or the network
// and it can be tested with fake timers (see LiveEvents.ts for the real one).
import { createSseParser, SseEvent } from './sseParser';

export type LiveState = 'connecting' | 'open' | 'closed' | 'off';

export type LiveStatus = {
  state: LiveState;
  connectionId: string | null;
  /** Epoch ms when `state` last changed. */
  since: number;
};

/** Wait before reconnect try 1 (then doubles) up to the max, plus jitter. */
export const BACKOFF_MIN_MS = 1_000;
export const BACKOFF_MAX_MS = 30_000;
/** Up to this share of the wait is added at random. */
export const JITTER = 0.25;
/** The server pings every 20 s; this long with no bytes means it is dead. */
export const IDLE_MS = 60_000;
/** Open this long counts as recovered: the backoff starts over. */
export const STABLE_MS = 60_000;
/** An older server without /events (404): look again this rarely. */
export const NO_ROUTE_RETRY_MS = 5 * 60_000;
/** After a 401, don't start again sooner than this (no sign-in loops). */
export const AUTH_COOLDOWN_MS = 60_000;

/** Wait before reconnect try `attempt` (0 is the first). */
export const backoffMs = (
  attempt: number,
  random: () => number = Math.random,
  serverRetryMs: number | null = null,
): number => {
  const n = Math.max(0, Math.floor(attempt));
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** Math.min(n, 20));
  // The server's `retry:` is a floor, but a silly value can't park us.
  const floor =
    serverRetryMs !== null && serverRetryMs > 0
      ? Math.min(serverRetryMs, BACKOFF_MAX_MS)
      : 0;
  const base = Math.max(exp, floor);
  return base + Math.floor(random() * base * JITTER);
};

export type TransportHandlers = {
  /** The response headers arrived. */
  onResponse(status: number): void;
  onData(chunk: Uint8Array | string): void;
  /** The connection ended, or the request failed (then with the error). */
  onEnd(error?: { code?: string; message?: string }): void;
};

export type Transport = (
  request: { lastEventId: string | null },
  handlers: TransportHandlers,
) => { abort(): void };

export type LiveConnectionOptions = {
  transport: Transport;
  /** Every server event except `hello`. */
  onEvent(event: { event: string; data: unknown; id: string | null }): void;
  onStatus(status: LiveStatus): void;
  /** The server said 401: the sign-in needs checking. We have stopped. */
  onUnauthorized?(): void;
  log?(message: string): void;
  now?(): number;
  random?(): number;
};

export type LiveConnection = {
  /** Connect now (or after the 401 cool-down). Does nothing if running. */
  start(): void;
  /** Stop retrying while waiting for sign-in to return (keeps resync state). */
  pause(): void;
  /** Close and stay closed until start() is called again. */
  stop(): void;
  /** Drop the connection (if any) and connect again right away. */
  reconnectNow(): void;
  /** Forget any 401 cool-down (call on sign-out or new credentials). */
  resetAuthCooldown(): void;
  status(): LiveStatus;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export const createLiveConnection = (
  options: LiveConnectionOptions,
): LiveConnection => {
  const { transport, onEvent, onStatus, onUnauthorized } = options;
  const log = options.log ?? (() => {});
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;

  let running = false;
  let status: LiveStatus = { state: 'off', connectionId: null, since: now() };
  // Bumped for every connection, so a late callback from an old one is ignored.
  let generation = 0;
  let handle: { abort(): void } | null = null;
  let parser = createSseParser();
  let lastEventId: string | null = null;
  let serverRetryMs: number | null = null;
  let attempt = 0;
  let lastUnauthorizedAt = -Infinity;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let stableTimer: ReturnType<typeof setTimeout> | null = null;
  // Log hygiene: a long outage must not fill the log.
  let failureStreak = 0;
  let lastFailure = '';
  let loggedNoRoute = false;
  // Opened at least once since start-up or the last stop(): a later open is a
  // re-connect, and the server doesn't replay what was missed in the gap.
  let hasOpened = false;

  const setStatus = (state: LiveState, connectionId: string | null = null) => {
    if (status.state === state && status.connectionId === connectionId) return;
    status = { state, connectionId, since: now() };
    onStatus(status);
  };

  const clearTimers = () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (idleTimer) clearTimeout(idleTimer);
    if (stableTimer) clearTimeout(stableTimer);
    reconnectTimer = null;
    idleTimer = null;
    stableTimer = null;
  };

  const drop = () => {
    generation += 1;
    clearTimers();
    const h = handle;
    handle = null;
    try {
      h?.abort();
    } catch {
      // Already gone.
    }
  };

  const armIdle = (mine: number) => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (mine !== generation) return;
      fail('no data for 60 s', mine);
    }, IDLE_MS);
  };

  // The connection is over (or never worked): tell the log once in a while,
  // and come back after the backoff.
  function fail(
    reason: string,
    mine: number,
    fixedDelayMs?: number,
    quiet = false,
  ) {
    if (mine !== generation || !running) return;
    drop();
    const delay = fixedDelayMs ?? backoffMs(attempt, random, serverRetryMs);
    attempt += 1;
    failureStreak = reason === lastFailure ? failureStreak + 1 : 1;
    lastFailure = reason;
    if (!quiet && (failureStreak <= 3 || failureStreak % 10 === 0)) {
      log(
        `[LiveEvents] Disconnected (${reason}); reconnecting in ${Math.round(delay / 1000)} s` +
          (failureStreak > 3 ? ` (${failureStreak} tries in a row)` : ''),
      );
    }
    setStatus('closed');
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  const deliver = (mine: number, events: SseEvent[]) => {
    for (const ev of events) {
      if (mine !== generation) return;
      if (ev.id !== null) lastEventId = ev.id;
      if (ev.event === 'hello') {
        const body = parseJson(ev.data) as { connectionId?: unknown } | string;
        const id =
          typeof body === 'object' && typeof body?.connectionId === 'string'
            ? body.connectionId
            : null;
        setStatus('open', id);
        if (hasOpened) {
          // After the `open` status, so pages refetch over a live stream.
          try {
            onEvent({ event: 'resync', data: {}, id: null });
          } catch (error) {
            log(`[LiveEvents] Event handler failed: ${String(error)}`);
          }
        }
        hasOpened = true;
        if (!stableTimer) {
          stableTimer = setTimeout(() => {
            stableTimer = null;
            attempt = 0;
            failureStreak = 0;
            lastFailure = '';
            loggedNoRoute = false;
          }, STABLE_MS);
        }
        log('[LiveEvents] Connected');
        continue;
      }
      try {
        onEvent({ event: ev.event, data: parseJson(ev.data), id: ev.id });
      } catch (error) {
        log(`[LiveEvents] Event handler failed: ${String(error)}`);
      }
    }
  };

  function connect() {
    if (!running) return;
    drop();
    const mine = generation;
    parser = createSseParser();
    setStatus('connecting');
    armIdle(mine);
    handle = transport(
      { lastEventId },
      {
        onResponse(code) {
          if (mine !== generation) return;
          if (code === 200) return;
          if (code === 401) {
            drop();
            running = false;
            lastUnauthorizedAt = now();
            log('[LiveEvents] The server refused the sign-in (401); stopping');
            setStatus('closed');
            onUnauthorized?.();
            return;
          }
          if (code === 404) {
            // An older guild server: no live channel yet. Quiet and rare.
            if (!loggedNoRoute) {
              loggedNoRoute = true;
              log(
                '[LiveEvents] The guild server has no live channel (older version); checking every 5 min',
              );
            }
            fail('404', mine, NO_ROUTE_RETRY_MS, true);
            return;
          }
          fail(String(code), mine);
        },
        onData(chunk) {
          if (mine !== generation) return;
          armIdle(mine);
          let events: SseEvent[];
          try {
            events = parser.push(chunk);
          } catch (error) {
            fail(`bad stream: ${(error as Error).message}`, mine);
            return;
          }
          if (parser.retryMs !== null) serverRetryMs = parser.retryMs;
          deliver(mine, events);
        },
        onEnd(error) {
          if (mine !== generation) return;
          fail(error?.code || error?.message || 'closed by the server', mine);
        },
      },
    );
  }

  return {
    start() {
      if (running) return;
      running = true;
      attempt = 0;
      failureStreak = 0;
      lastFailure = '';
      const wait = lastUnauthorizedAt + AUTH_COOLDOWN_MS - now();
      if (wait > 0) {
        setStatus('closed');
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, wait);
        return;
      }
      connect();
    },
    pause() {
      running = false;
      drop();
      setStatus('closed');
    },
    stop() {
      running = false;
      drop();
      lastEventId = null;
      serverRetryMs = null;
      hasOpened = false;
      setStatus('off');
    },
    reconnectNow() {
      if (!running) return;
      if (lastUnauthorizedAt + AUTH_COOLDOWN_MS - now() > 0) return;
      attempt = 0;
      connect();
    },
    resetAuthCooldown() {
      lastUnauthorizedAt = -Infinity;
    },
    status: () => status,
  };
};
