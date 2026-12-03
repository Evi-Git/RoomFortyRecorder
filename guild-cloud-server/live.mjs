// [RoomFortyRecorder] The live channel: one Server-Sent Events stream per
// open app, so the server can tell apps "your permissions changed", "this
// document changed" without the apps polling.
//
// Memory and connection bounds (this server is on a home PC):
//   - at most `maxTotal` (300) open streams; a new one past that gets 503
//   - at most `maxPerPerson` (4) per person; the oldest is closed
//   - at most `maxTopics` (100) subscriptions per stream
//   - a stream whose socket buffer passes `maxBufferBytes` (1 MB), or stays
//     backed up across two heartbeats, is dropped
//   - one timer for the whole hub (heartbeat, access re-checks), not one per
//     stream; every timer is unref'd so it never keeps the process alive
// Each event is serialized once and the same string written to every
// receiver. Nothing is replayed: a client that missed events catches up from
// the documents' own `ops?since=` route (collab.mjs).
import crypto from 'node:crypto';

export const RETRY_MS = 3000;

/**
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {number} [options.heartbeatMs] ping every stream this often (20 s)
 * @param {(discordId: string) => Promise<boolean>|boolean} [options.stillAllowed]
 *        false closes that person's streams (after a `signedOut` event)
 * @param {number} [options.recheckMs] ask stillAllowed at most this often per person (5 min)
 * @param {number} [options.recheckPerTick] ... and for at most this many people per heartbeat
 */
export const createLiveHub = ({
  now = Date.now,
  heartbeatMs = 20000,
  stillAllowed = null,
  recheckMs = 5 * 60 * 1000,
  recheckPerTick = 10,
  maxPerPerson = 4,
  maxTotal = 300,
  maxTopics = 100,
  maxBufferBytes = 1024 * 1024,
  presenceDebounceMs = 10000,
  log = console.warn,
} = {}) => {
  /** connectionId -> connection */
  const conns = new Map();
  /** discordId -> connections, oldest first */
  const byPerson = new Map();
  /** topic -> Set<connection> */
  const topics = new Map();
  const listeners = new Set();
  /** discordId -> timer: gone, not yet announced as offline */
  const offlineTimers = new Map();
  /** people announced as online */
  const announced = new Set();
  /** discordId -> last access check (ms) */
  const lastCheck = new Map();
  // Ids stay increasing across restarts, so a client's Last-Event-ID is
  // never "ahead" of a restarted server.
  let counter = Math.floor(now());
  let timer = null;
  let checking = false;
  let closed = false;

  const nextId = () => {
    counter += 1;
    return counter;
  };

  const frame = (event, data) =>
    `id: ${nextId()}\nevent: ${event}\ndata: ${JSON.stringify(data ?? {})}\n\n`;

  const emitPresence = (discordId, online) => {
    for (const listener of listeners) {
      try {
        listener(discordId, online);
      } catch (error) {
        log('[guild-cloud] live presence listener failed', error?.message || error);
      }
    }
  };

  const endConnection = (conn, { graceful = false } = {}) => {
    try {
      if (!conn.res.writableEnded) conn.res.end();
    } catch {
      // already gone
    }
    if (graceful) {
      const kill = setTimeout(() => {
        try {
          if (!conn.res.destroyed) conn.res.destroy();
        } catch {
          // already gone
        }
      }, 1000);
      kill.unref?.();
      conn.res.once?.('close', () => clearTimeout(kill));
      return;
    }
    try {
      conn.res.destroy();
    } catch {
      // already gone
    }
  };

  // Idempotent; called from every close/error path.
  const drop = (conn, opts) => {
    if (conn.dropped) return;
    conn.dropped = true;
    conns.delete(conn.id);
    for (const topic of conn.topics) {
      const set = topics.get(topic);
      if (set) {
        set.delete(conn);
        if (set.size === 0) topics.delete(topic);
      }
    }
    conn.topics.clear();
    const list = byPerson.get(conn.discordId);
    if (list) {
      const i = list.indexOf(conn);
      if (i !== -1) list.splice(i, 1);
      if (list.length === 0) {
        byPerson.delete(conn.discordId);
        lastCheck.delete(conn.discordId);
        if (announced.has(conn.discordId) && !closed) {
          const id = conn.discordId;
          const t = setTimeout(() => {
            offlineTimers.delete(id);
            if (!byPerson.has(id) && announced.delete(id)) emitPresence(id, false);
          }, presenceDebounceMs);
          t.unref?.();
          offlineTimers.set(id, t);
        }
      }
    }
    endConnection(conn, opts);
    stopTimerIfIdle();
  };

  /** Write a ready frame; drops the stream when it can't keep up. */
  const write = (conn, text) => {
    if (conn.dropped) return false;
    try {
      // Still backed up past the limit from earlier events: the client is
      // not reading. (One big event on its own is let through.)
      if (conn.res.writableLength > maxBufferBytes) {
        drop(conn);
        return false;
      }
      const ok = conn.res.write(text);
      if (!ok && conn.stalledSince === null) conn.stalledSince = now();
      return true;
    } catch {
      drop(conn);
      return false;
    }
  };

  const toMatching = (match, event, data) => {
    const text = frame(event, data);
    let sent = 0;
    for (const conn of [...conns.values()]) {
      let wanted = false;
      try {
        wanted = match(conn.person, conn);
      } catch {
        wanted = false;
      }
      if (wanted && write(conn, text)) sent += 1;
    }
    return sent;
  };

  const send = (filter, event, data) => toMatching(filter, event, data);
  const sendTo = (discordId, event, data) => {
    const list = byPerson.get(String(discordId));
    if (!list) return 0;
    const text = frame(event, data);
    let sent = 0;
    for (const conn of [...list]) if (write(conn, text)) sent += 1;
    return sent;
  };
  const sendToOwners = (event, data) => toMatching((person) => person.owner, event, data);
  const broadcast = (event, data) => toMatching(() => true, event, data);

  const subscribe = (connectionId, topic) => {
    const conn = conns.get(connectionId);
    if (!conn || typeof topic !== 'string' || !topic || topic.length > 200) return false;
    if (conn.topics.has(topic)) return true;
    if (conn.topics.size >= maxTopics) return false;
    conn.topics.add(topic);
    if (!topics.has(topic)) topics.set(topic, new Set());
    topics.get(topic).add(conn);
    return true;
  };

  const unsubscribe = (connectionId, topic) => {
    const conn = conns.get(connectionId);
    if (!conn || !conn.topics.delete(topic)) return false;
    const set = topics.get(topic);
    if (set) {
      set.delete(conn);
      if (set.size === 0) topics.delete(topic);
    }
    return true;
  };

  const publish = (topic, event, data) => {
    const set = topics.get(topic);
    if (!set) return 0;
    const text = frame(event, data);
    let sent = 0;
    for (const conn of [...set]) if (write(conn, text)) sent += 1;
    return sent;
  };

  const topicsOf = (connectionId) => [...(conns.get(connectionId)?.topics ?? [])];

  const isOnline = (discordId) => byPerson.has(String(discordId)) || announced.has(String(discordId));
  const onlineIds = () => [...new Set([...byPerson.keys(), ...announced])];

  const connections = () =>
    [...conns.values()].map((conn) => ({
      connectionId: conn.id,
      discordId: conn.discordId,
      userName: conn.person.userName,
      owner: Boolean(conn.person.owner),
      since: conn.since,
    }));

  /** Tell a person's streams `signedOut` and close them. */
  const closePerson = (discordId, { notify = true } = {}) => {
    const list = byPerson.get(String(discordId));
    if (!list) return 0;
    const text = notify ? frame('signedOut', {}) : null;
    const all = [...list];
    for (const conn of all) {
      if (text) write(conn, text);
      drop(conn, { graceful: Boolean(text) });
    }
    return all.length;
  };

  const recheckAccess = async () => {
    if (!stillAllowed || checking) return;
    checking = true;
    try {
      const at = now();
      const due = [];
      for (const [discordId, list] of byPerson) {
        if (list.length === 0) continue;
        const last = lastCheck.get(discordId) ?? list[0].since;
        if (at - last >= recheckMs) due.push({ discordId, last });
      }
      // Longest-waiting first, so nobody is starved by the per-tick cap.
      due.sort((x, y) => x.last - y.last);
      due.length = Math.min(due.length, recheckPerTick);
      for (const { discordId } of due) {
        if (!byPerson.has(discordId)) continue;
        lastCheck.set(discordId, at);
        let allowed = true;
        try {
          allowed = (await stillAllowed(discordId)) !== false;
        } catch {
          allowed = true; // a lookup that failed is not a revocation
        }
        if (!allowed) closePerson(discordId);
      }
    } finally {
      checking = false;
    }
  };

  const tick = () => {
    const at = now();
    for (const conn of [...conns.values()]) {
      // Backed up for two heartbeats: the client is not reading.
      if (conn.stalledSince !== null) {
        if (conn.res.writableLength === 0 && !conn.res.writableNeedDrain) conn.stalledSince = null;
        else if (at - conn.stalledSince >= heartbeatMs * 2) {
          drop(conn);
          continue;
        }
      }
      write(conn, ': ping\n\n');
    }
    recheckAccess().catch(() => {});
  };

  const startTimer = () => {
    if (timer || closed) return;
    timer = setInterval(tick, heartbeatMs);
    timer.unref?.();
  };

  const stopTimerIfIdle = () => {
    if (timer && conns.size === 0) {
      clearInterval(timer);
      timer = null;
    }
  };

  /** Serve GET /events for `person` = { discordId, userName, owner }. */
  const handle = (req, res, person) => {
    const discordId = String(person.discordId);
    if (closed || conns.size >= maxTotal) {
      // A person already at their own cap swaps streams, so only a new
      // stream is refused: but at the total cap even that is refused for
      // someone with none open.
      const list = byPerson.get(discordId);
      if (closed || !list || list.length < maxPerPerson) {
        const body = JSON.stringify({ error: 'Too many live connections. Try again shortly.' });
        res.writeHead(503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          'Retry-After': '5',
          'Cache-Control': 'no-store',
        });
        res.end(body);
        return null;
      }
    }

    const existing = byPerson.get(discordId) ?? [];
    while (existing.length >= maxPerPerson) drop(existing[0]);

    // No server timeout may cut a stream: it is idle by design.
    req.socket?.setTimeout?.(0);
    req.socket?.setNoDelay?.(true);
    req.socket?.setKeepAlive?.(true, 30000);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.flushHeaders?.();

    const conn = {
      id: crypto.randomBytes(12).toString('hex'),
      discordId,
      person: { discordId, userName: person.userName ?? '', owner: Boolean(person.owner) },
      req,
      res,
      since: now(),
      topics: new Set(),
      stalledSince: null,
      dropped: false,
    };
    conns.set(conn.id, conn);
    if (!byPerson.has(discordId)) byPerson.set(discordId, []);
    byPerson.get(discordId).push(conn);

    const onGone = () => drop(conn);
    req.on('close', onGone);
    req.on('error', onGone);
    res.on('close', onGone);
    res.on('error', onGone);
    res.on('drain', () => {
      conn.stalledSince = null;
    });
    req.socket?.on?.('error', onGone);

    write(conn, `retry: ${RETRY_MS}\n\n`);
    write(conn, frame('hello', { serverTime: now(), connectionId: conn.id }));
    startTimer();

    // Presence: a reconnect inside the debounce cancels the pending "offline".
    const pending = offlineTimers.get(discordId);
    if (pending) {
      clearTimeout(pending);
      offlineTimers.delete(discordId);
    }
    if (!announced.has(discordId)) {
      announced.add(discordId);
      emitPresence(discordId, true);
    }
    return conn.id;
  };

  const onPresence = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const close = () => {
    closed = true;
    if (timer) clearInterval(timer);
    timer = null;
    for (const t of offlineTimers.values()) clearTimeout(t);
    offlineTimers.clear();
    for (const conn of [...conns.values()]) drop(conn);
    listeners.clear();
    announced.clear();
  };

  return {
    handle,
    send,
    sendTo,
    sendToOwners,
    broadcast,
    subscribe,
    unsubscribe,
    publish,
    topicsOf,
    isOnline,
    onlineIds,
    connections,
    closePerson,
    onPresence,
    close,
  };
};
