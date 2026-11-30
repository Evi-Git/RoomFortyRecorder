// [RoomFortyRecorder] Server-Sent Events parser. Feed it the bytes (or text)
// of a `text/event-stream` response as they arrive, in chunks of any size;
// it gives back the events completed so far. Nothing here touches Electron
// or the network, so it can be tested on its own.
//
// Follows the WHATWG rules: lines end in LF, CRLF or a lone CR; a line that
// starts with ':' is a comment (the server's `: ping` heartbeat); a blank
// line ends an event; `data:` lines join with LF; `id:` sticks for later
// events; `retry:` is the server's reconnect delay in ms.

export type SseEvent = {
  /** The `event:` name, 'message' when the server gave none. */
  event: string;
  /** The `data:` lines joined with LF (empty string for a bare `data:`). */
  data: string;
  /** The last `id:` seen on this stream so far, or null. */
  id: string | null;
};

/** One line longer than this is a broken stream, not an event. */
export const MAX_LINE_CHARS = 1024 * 1024;
/** One event with more data than this is a broken stream too. */
export const MAX_EVENT_CHARS = 4 * 1024 * 1024;

export class SseOverflowError extends Error {
  constructor() {
    super('The event stream sent too much data without ending an event');
    this.name = 'SseOverflowError';
  }
}

export type SseParser = {
  /** Feed the next chunk; returns the events it completed (maybe none). */
  push(chunk: Uint8Array | string): SseEvent[];
  /** The last `retry:` value seen (ms), or null. */
  readonly retryMs: number | null;
  /** The last `id:` seen, or null (what to send as Last-Event-ID). */
  readonly lastEventId: string | null;
};

export const createSseParser = (): SseParser => {
  const decoder = new TextDecoder('utf-8');
  // Text received but not yet split into lines.
  let buffer = '';
  let atStart = true;
  // The event being built.
  let eventName = '';
  let dataLines: string[] = [];
  let dataChars = 0;
  let hasData = false;
  let lastId: string | null = null;
  let retry: number | null = null;

  const field = (name: string, value: string) => {
    switch (name) {
      case 'event':
        eventName = value;
        break;
      case 'data':
        hasData = true;
        dataChars += value.length + 1;
        if (dataChars > MAX_EVENT_CHARS) throw new SseOverflowError();
        dataLines.push(value);
        break;
      case 'id':
        // A NUL makes the id invalid; the spec says to ignore the line.
        if (!value.includes('\0')) lastId = value;
        break;
      case 'retry':
        if (/^\d+$/.test(value)) retry = Number(value);
        break;
      default:
        break;
    }
  };

  const line = (text: string, out: SseEvent[]) => {
    if (text === '') {
      if (hasData) {
        out.push({
          event: eventName || 'message',
          data: dataLines.join('\n'),
          id: lastId,
        });
      }
      eventName = '';
      dataLines = [];
      dataChars = 0;
      hasData = false;
      return;
    }
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    if (colon === -1) {
      field(text, '');
      return;
    }
    const value = text.slice(colon + 1);
    field(text.slice(0, colon), value.startsWith(' ') ? value.slice(1) : value);
  };

  const split = (): SseEvent[] => {
    const out: SseEvent[] = [];
    let from = 0;
    for (let i = 0; i < buffer.length; i++) {
      const ch = buffer.charCodeAt(i);
      if (ch !== 10 && ch !== 13) continue;
      // A CR at the very end may be half of a CRLF: wait for the next chunk.
      if (ch === 13 && i === buffer.length - 1) break;
      line(buffer.slice(from, i), out);
      if (ch === 13 && buffer.charCodeAt(i + 1) === 10) i += 1;
      from = i + 1;
    }
    buffer = buffer.slice(from);
    if (buffer.length > MAX_LINE_CHARS) throw new SseOverflowError();
    return out;
  };

  return {
    push(chunk) {
      let text =
        typeof chunk === 'string'
          ? chunk
          : decoder.decode(chunk, { stream: true });
      if (atStart && text.length > 0) {
        atStart = false;
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      }
      buffer += text;
      return split();
    },
    get retryMs() {
      return retry;
    },
    get lastEventId() {
      return lastId;
    },
  };
};
