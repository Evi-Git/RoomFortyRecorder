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
});
