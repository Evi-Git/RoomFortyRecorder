import {
  AUTH_COOLDOWN_MS,
  BACKOFF_MAX_MS,
  IDLE_MS,
  JITTER,
  LiveStatus,
  NO_ROUTE_RETRY_MS,
  STABLE_MS,
  Transport,
  TransportHandlers,
  backoffMs,
  createLiveConnection,
} from '../../main/liveConnection';

type Call = {
  lastEventId: string | null;
  h: TransportHandlers;
  aborted: boolean;
};

const setup = (random = () => 0) => {
  const calls: Call[] = [];
  const events: { event: string; data: unknown; id: string | null }[] = [];
  const statuses: LiveStatus[] = [];
  const logs: string[] = [];
  let unauthorized = 0;
  const transport: Transport = (req, h) => {
    const call: Call = { lastEventId: req.lastEventId, h, aborted: false };
    calls.push(call);
    return {
      abort: () => {
        call.aborted = true;
      },
    };
  };
  const conn = createLiveConnection({
    transport,
    onEvent: (e) => events.push(e),
    onStatus: (s) => statuses.push(s),
    onUnauthorized: () => {
      unauthorized += 1;
    },
    log: (m) => logs.push(m),
    random,
  });
  const last = () => calls[calls.length - 1];
  const hello = (c = last(), id = 'c1') => {
    c.h.onResponse(200);
    c.h.onData(
      `retry: 3000\n\nid: 1\nevent: hello\ndata: {"connectionId":"${id}"}\n\n`,
    );
  };
  return {
    conn,
    calls,
    events,
    statuses,
    logs,
    last,
    hello,
    unauth: () => unauthorized,
  };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('backoffMs', () => {
  it('doubles from 1 s to 30 s', () => {
    const seq = [0, 1, 2, 3, 4, 5, 6, 10].map((n) => backoffMs(n, () => 0));
    expect(seq).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('adds jitter up to the share', () => {
    for (let n = 0; n < 8; n++) {
      const base = backoffMs(n, () => 0);
      const high = backoffMs(n, () => 0.999999);
      expect(high).toBeGreaterThanOrEqual(base);
      expect(high).toBeLessThanOrEqual(base * (1 + JITTER));
    }
  });

  it('honours the server retry as a floor, capped', () => {
    expect(backoffMs(0, () => 0, 3000)).toBe(3000);
    expect(backoffMs(3, () => 0, 3000)).toBe(8000);
    expect(backoffMs(0, () => 0, 10 * 60_000)).toBe(BACKOFF_MAX_MS);
  });

  it('keeps jitter when server retry raises the floor', () => {
    const low = backoffMs(0, () => 0, 3000);
    const mid = backoffMs(0, () => 0.5, 3000);
    const high = backoffMs(0, () => 0.999999, 3000);
    expect(low).toBe(3000);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(3000 * (1 + JITTER));
  });
});

describe('createLiveConnection', () => {
  it('connects, opens on hello, and forwards other events', () => {
    const t = setup();
    t.conn.start();
    expect(t.conn.status().state).toBe('connecting');
    t.hello();
    expect(t.conn.status()).toMatchObject({
      state: 'open',
      connectionId: 'c1',
    });
    t.last().h.onData('id: 2\nevent: permissions\ndata: {}\n\n: ping\n\n');
    expect(t.events).toEqual([{ event: 'permissions', data: {}, id: '2' }]);
  });

  it('sends Last-Event-ID on reconnect', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.last().h.onData('id: 9\nevent: members\ndata: {}\n\n');
    t.last().h.onEnd();
    jest.advanceTimersByTime(60_000);
    expect(t.calls).toHaveLength(2);
    expect(t.last().lastEventId).toBe('9');
  });

  it('reconnects with growing waits, honouring retry:', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.last().h.onEnd({ code: 'ECONNRESET' });
    expect(t.conn.status().state).toBe('closed');
    // First wait is the server's 3 s (floor), not 1 s.
    jest.advanceTimersByTime(2999);
    expect(t.calls).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(t.calls).toHaveLength(2);
    t.last().h.onEnd({ code: 'ECONNREFUSED' });
    // Second wait: 2 s backoff, still lifted to the server's 3 s.
    jest.advanceTimersByTime(2999);
    expect(t.calls).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(t.calls).toHaveLength(3);
    t.last().h.onEnd();
    jest.advanceTimersByTime(3999);
    expect(t.calls).toHaveLength(3);
    jest.advanceTimersByTime(1);
    expect(t.calls).toHaveLength(4);
  });

  it('starts the backoff over after a stable minute', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.last().h.onEnd();
    jest.advanceTimersByTime(3000);
    t.hello();
    t.last().h.onData(': ping\n\n');
    jest.advanceTimersByTime(STABLE_MS - 1);
    t.last().h.onData(': ping\n\n');
    jest.advanceTimersByTime(1);
    t.last().h.onEnd();
    jest.advanceTimersByTime(3000);
    expect(t.calls).toHaveLength(3);
  });

  it('does not reset the backoff when it dropped before a stable minute', () => {
    const t = setup();
    t.conn.start();
    for (let i = 0; i < 3; i++) {
      t.hello();
      t.last().h.onEnd();
      jest.advanceTimersByTime(30_000);
    }
    // Fourth drop: attempt 3 waits 8 s, not the 3 s of a fresh start.
    t.hello();
    t.last().h.onEnd();
    jest.advanceTimersByTime(7999);
    const before = t.calls.length;
    jest.advanceTimersByTime(1);
    expect(t.calls.length).toBe(before + 1);
  });

  it('a 401 stops, tells the caller and does not loop', () => {
    const t = setup();
    t.conn.start();
    t.last().h.onResponse(401);
    expect(t.unauth()).toBe(1);
    expect(t.conn.status().state).toBe('closed');
    jest.advanceTimersByTime(10_000);
    expect(t.calls).toHaveLength(1);
    // A start right away (sign-in said connected) waits out the cool-down.
    t.conn.start();
    expect(t.calls).toHaveLength(1);
    jest.advanceTimersByTime(AUTH_COOLDOWN_MS);
    expect(t.calls).toHaveLength(2);
  });

  it('a 503 backs off like any failure', () => {
    const t = setup();
    t.conn.start();
    t.last().h.onResponse(503);
    expect(t.last().aborted).toBe(true);
    jest.advanceTimersByTime(999);
    expect(t.calls).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(t.calls).toHaveLength(2);
    t.last().h.onResponse(503);
    jest.advanceTimersByTime(2000);
    expect(t.calls).toHaveLength(3);
  });

  it('a 404 (older server) retries every 5 min and logs once', () => {
    const t = setup();
    t.conn.start();
    for (let i = 0; i < 4; i++) {
      t.last().h.onResponse(404);
      jest.advanceTimersByTime(NO_ROUTE_RETRY_MS - 1);
      expect(t.calls).toHaveLength(i + 1);
      jest.advanceTimersByTime(1);
      expect(t.calls).toHaveLength(i + 2);
    }
    expect(t.logs.filter((l) => /no live channel/.test(l))).toHaveLength(1);
    expect(t.logs).toHaveLength(1);
  });

  it('no bytes for 60 s counts as dead and reconnects', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    jest.advanceTimersByTime(IDLE_MS - 1);
    t.last().h.onData(': ping\n\n');
    jest.advanceTimersByTime(IDLE_MS - 1);
    expect(t.calls).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(t.calls[0].aborted).toBe(true);
    expect(t.conn.status().state).toBe('closed');
    jest.advanceTimersByTime(60_000);
    expect(t.calls).toHaveLength(2);
  });

  it('a connect that never answers also times out', () => {
    const t = setup();
    t.conn.start();
    jest.advanceTimersByTime(IDLE_MS);
    jest.advanceTimersByTime(1000);
    expect(t.calls).toHaveLength(2);
  });

  it('stop() cancels every timer and ignores late callbacks', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    const first = t.last();
    t.conn.stop();
    expect(first.aborted).toBe(true);
    expect(t.conn.status()).toMatchObject({ state: 'off', connectionId: null });
    first.h.onEnd();
    first.h.onData('event: x\ndata: 1\n\n');
    jest.advanceTimersByTime(10 * 60_000);
    expect(t.calls).toHaveLength(1);
    expect(t.events).toHaveLength(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stop() while waiting to reconnect cancels the wait', () => {
    const t = setup();
    t.conn.start();
    t.last().h.onEnd();
    t.conn.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a bad stream (too long a line) reconnects', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.last().h.onData('x'.repeat(2 * 1024 * 1024));
    expect(t.conn.status().state).toBe('closed');
  });

  it('reconnectNow connects again at once', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.conn.reconnectNow();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[0].aborted).toBe(true);
  });

  it('keeps the log short during a long outage', () => {
    const t = setup();
    t.conn.start();
    for (let i = 0; i < 40; i++) {
      t.last().h.onEnd({ code: 'ECONNREFUSED' });
      jest.advanceTimersByTime(BACKOFF_MAX_MS * 2);
    }
    expect(t.logs.length).toBeLessThanOrEqual(8);
  });

  it('start() twice does not open two connections', () => {
    const t = setup();
    t.conn.start();
    t.conn.start();
    expect(t.calls).toHaveLength(1);
  });

  it('sends resync after a re-connect, not after the first open', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    expect(t.events.filter((e) => e.event === 'resync')).toHaveLength(0);
    t.last().h.onEnd();
    jest.advanceTimersByTime(60_000);
    t.hello(t.last(), 'c2');
    expect(t.conn.status()).toMatchObject({
      state: 'open',
      connectionId: 'c2',
    });
    expect(t.events).toEqual([{ event: 'resync', data: {}, id: null }]);
    // The open status came first.
    expect(t.statuses[t.statuses.length - 1].state).toBe('open');
  });

  it('a fresh start after stop() is a first open again', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.conn.stop();
    t.conn.start();
    t.hello();
    expect(t.events).toHaveLength(0);
  });

  it('resetAuthCooldown lets a fresh sign-in connect right away after 401', () => {
    const t = setup();
    t.conn.start();
    t.last().h.onResponse(401);
    t.conn.resetAuthCooldown();
    t.conn.start();
    expect(t.calls).toHaveLength(2);
    expect(t.conn.status().state).toBe('connecting');
  });

  it('reconnectNow does not bypass the 401 cool-down', () => {
    const t = setup();
    t.conn.start();
    t.last().h.onResponse(401);
    t.conn.start();
    t.conn.reconnectNow();
    expect(t.calls).toHaveLength(1);
    jest.advanceTimersByTime(AUTH_COOLDOWN_MS);
    expect(t.calls).toHaveLength(2);
  });

  it('pause() stops retrying while preserving Last-Event-ID and resync', () => {
    const t = setup();
    t.conn.start();
    t.hello();
    t.last().h.onData('id: 17\nevent: members\ndata: {}\n\n');
    t.conn.pause();
    expect(t.conn.status().state).toBe('closed');
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(10 * 60_000);
    expect(t.calls).toHaveLength(1);

    t.conn.start();
    expect(t.calls).toHaveLength(2);
    expect(t.last().lastEventId).toBe('17');
    t.hello(t.last(), 'c2');
    expect(t.events[t.events.length - 1]).toEqual({
      event: 'resync',
      data: {},
      id: null,
    });
  });
});
