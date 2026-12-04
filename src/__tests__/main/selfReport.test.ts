import { createSelfReporter } from '../../main/selfReport';

const self = {
  guid: 'Player-3674-09579123',
  name: 'Vutar',
  realm: 'TwistingNether',
  region: 'EU',
};

describe('createSelfReporter', () => {
  it('posts once per guid', async () => {
    const post = jest.fn().mockResolvedValue({ linked: true });
    const r = createSelfReporter({ post });
    await r.report(self);
    await r.report(self);
    await r.report({ ...self, guid: 'Player-3674-0AAAAAAA', name: 'Other' });
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenNthCalledWith(1, {
      guid: self.guid,
      name: 'Vutar',
      realm: 'TwistingNether',
      region: 'EU',
    });
  });

  it('leaves region out when the log has none, and ignores no character', async () => {
    const post = jest.fn().mockResolvedValue({});
    const r = createSelfReporter({ post });
    await r.report(undefined);
    await r.report({ ...self, region: null });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).not.toHaveProperty('region');
  });

  it('never throws, logs a failure once, and tries again later', async () => {
    const post = jest.fn().mockRejectedValue({ code: 'ECONNREFUSED' });
    const log = jest.fn();
    const r = createSelfReporter({ post, log });
    await expect(r.report(self)).resolves.toBeUndefined();
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('does not keep asking an older server (404)', async () => {
    const post = jest.fn().mockRejectedValue({ response: { status: 404 } });
    const r = createSelfReporter({ post, log: () => {} });
    await r.report(self);
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not post twice while the first is in flight', async () => {
    let done: () => void = () => {};
    const post = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        }),
    );
    const r = createSelfReporter({ post });
    const first = r.report(self);
    await r.report(self);
    done();
    await first;
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('reset() clears sent and warned state for a new session', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ linked: true })
      .mockRejectedValueOnce({ code: 'ECONNREFUSED' })
      .mockRejectedValueOnce({ code: 'ECONNREFUSED' });
    const log = jest.fn();
    const r = createSelfReporter({ post, log });
    await r.report(self);
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(1);

    r.reset();
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);

    r.reset();
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('reset() ignores an in-flight failure from the previous session', async () => {
    let failFirst: (err: unknown) => void = () => {};
    const post = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            failFirst = reject;
          }),
      )
      .mockResolvedValueOnce({ linked: true });
    const log = jest.fn();
    const r = createSelfReporter({ post, log });

    const first = r.report(self);
    r.reset();
    await r.report(self);
    failFirst({ code: 'ECONNRESET' });
    await first;

    // Stale failure did not log or remove the new session's sent entry.
    expect(log).not.toHaveBeenCalled();
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('retries once per run when the server refuses a claim, then stops', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ linked: false, reason: 'claimed' })
      .mockResolvedValueOnce({ linked: false, reason: 'claimed' })
      .mockResolvedValueOnce({ linked: true });
    const log = jest.fn();
    const r = createSelfReporter({ post, log });

    await r.report(self);
    await r.report(self);
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);

    r.reset();
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('links on retry once an officer reassigns a refused claim', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ linked: false, reason: 'manual' })
      .mockResolvedValueOnce({ linked: true });
    const r = createSelfReporter({ post, log: () => {} });

    await r.report(self);
    await r.report(self);
    await r.report(self);
    expect(post).toHaveBeenCalledTimes(2);
  });
});
