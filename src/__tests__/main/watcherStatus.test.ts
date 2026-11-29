import { withWatcherState } from '../../main/watcherStatus';

const ok = { advanced: true, latestLogAgeMs: 5 };
const status = { retail: ok, retailPtr: { ...ok, advanced: false } };
const down = { reason: 'ENOENT', folder: 'D:\\Logs' };

describe('withWatcherState', () => {
  it('leaves a status with no problems as it was', () => {
    expect(withWatcherState(status, {})).toEqual(status);
    expect(withWatcherState(status, { retail: null, retailPtr: null })).toEqual(
      status,
    );
  });

  it('marks only the flavour whose watcher is down', () => {
    const next = withWatcherState(status, { retailPtr: down });
    expect(next.retail).toEqual(ok);
    expect(next.retailPtr).toEqual({
      advanced: false,
      latestLogAgeMs: 5,
      watcherDown: down,
    });
  });

  it('clears a mark when the watcher is back', () => {
    const marked = withWatcherState(status, { retail: down });
    expect(withWatcherState(marked, { retail: null }).retail).toEqual(ok);
    expect('watcherDown' in withWatcherState(marked, {}).retail).toBe(false);
  });

  it('does not change the status it is given', () => {
    const copy = JSON.parse(JSON.stringify(status));
    withWatcherState(status, { retail: down });
    expect(status).toEqual(copy);
  });
});
