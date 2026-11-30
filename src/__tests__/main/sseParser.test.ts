import {
  MAX_LINE_CHARS,
  SseEvent,
  SseOverflowError,
  createSseParser,
} from '../../main/sseParser';

const feedAll = (text: string) => createSseParser().push(text);

const feedBytes = (bytes: Buffer, size: number) => {
  const parser = createSseParser();
  const out: SseEvent[] = [];
  for (let i = 0; i < bytes.length; i += size) {
    out.push(...parser.push(bytes.subarray(i, i + size)));
  }
  return out;
};

const STREAM =
  'retry: 3000\n\n' +
  'id: 1\nevent: hello\ndata: {"serverTime":1,"connectionId":"abc"}\n\n' +
  ': ping\n\n' +
  'id: 2\nevent: permissions\ndata: {}\n\n' +
  'id: 3\nevent: doc\ndata: {"a":\ndata: "ü漢😀"}\n\n';

describe('createSseParser', () => {
  it('parses named events with ids', () => {
    expect(feedAll(STREAM)).toEqual([
      {
        event: 'hello',
        data: '{"serverTime":1,"connectionId":"abc"}',
        id: '1',
      },
      { event: 'permissions', data: '{}', id: '2' },
      { event: 'doc', data: '{"a":\n"ü漢😀"}', id: '3' },
    ]);
  });

  it('handles CRLF, LF and lone CR line ends', () => {
    const lf = feedAll('event: a\ndata: x\n\n');
    expect(feedAll('event: a\r\ndata: x\r\n\r\n')).toEqual(lf);
    expect(feedAll('event: a\rdata: x\r\r: c\n')).toEqual(lf);
  });

  it('joins multi-line data with LF and keeps an empty data line', () => {
    expect(feedAll('data: a\ndata: b\ndata\n\n')[0].data).toBe('a\nb\n');
    expect(feedAll('data:\n\n')).toEqual([
      { event: 'message', data: '', id: null },
    ]);
  });

  it('strips only one leading space', () => {
    expect(feedAll('data:  x\n\n')[0].data).toBe(' x');
    expect(feedAll('data:x\n\n')[0].data).toBe('x');
  });

  it('ignores comments and blocks without data', () => {
    expect(feedAll(': ping\n\n: ping\nevent: x\n\n')).toEqual([]);
  });

  it('does not dispatch a half event', () => {
    const p = createSseParser();
    expect(p.push('event: a\ndata: x\n')).toEqual([]);
    expect(p.push('\n')).toHaveLength(1);
  });

  it('remembers id and retry', () => {
    const p = createSseParser();
    expect(p.retryMs).toBeNull();
    p.push('retry: 3000\n\nid: 7\ndata: x\n\ndata: y\n\n');
    expect(p.retryMs).toBe(3000);
    expect(p.lastEventId).toBe('7');
    const [, second] = createSseParser().push('id: 7\ndata: x\n\ndata: y\n\n');
    expect(second.id).toBe('7');
  });

  it('ignores a bad retry and an id with NUL', () => {
    const p = createSseParser();
    p.push('retry: soon\nid: a\0b\ndata: x\n\n');
    expect(p.retryMs).toBeNull();
    expect(p.lastEventId).toBeNull();
  });

  it('strips a leading BOM', () => {
    expect(feedAll('﻿data: x\n\n')).toHaveLength(1);
  });

  it('a CR at the end of a chunk waits for a following LF', () => {
    const p = createSseParser();
    expect(p.push('data: x\r\n\r')).toEqual([]);
    expect(p.push('\ndata: y\n\n')).toHaveLength(2);
  });

  it('feeding byte by byte equals feeding it whole', () => {
    const bytes = Buffer.from(STREAM.replace(/\n/g, '\r\n'), 'utf8');
    const whole = feedBytes(bytes, bytes.length);
    expect(whole).toHaveLength(3);
    for (const size of [1, 2, 3, 5, 7]) {
      expect(feedBytes(bytes, size)).toEqual(whole);
    }
  });

  it('keeps UTF-8 characters split across chunks', () => {
    const bytes = Buffer.from('data: 😀漢\n\n', 'utf8');
    expect(feedBytes(bytes, 1)[0].data).toBe('😀漢');
  });

  it('throws on a line that never ends', () => {
    const p = createSseParser();
    expect(() => p.push('data: ' + 'x'.repeat(MAX_LINE_CHARS + 1))).toThrow(
      SseOverflowError,
    );
  });
});
