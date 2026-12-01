import { planTarget } from '../../renderer/palette/../pulldesk/target';
import type { PullSummary } from '../../renderer/pulldesk/types';

const pull = (id: string, duration: number): PullSummary =>
  ({ id, duration }) as PullSummary;

describe('planTarget (Dashboard at a night / pull)', () => {
  const pulls = [pull('reset', 3), pull('real', 200), pull('older', 150)];

  it('selects the named pull and keeps it open', () => {
    expect(
      planTarget(
        { night: '2026-11-28', pullId: 'older' },
        undefined,
        [],
        false,
      ),
    ).toEqual({ night: '2026-11-28', selectedId: 'older', opened: 'older' });
  });

  it('on another night: clears the pull so the list picks the newest', () => {
    expect(
      planTarget({ night: '2026-11-28' }, '2026-11-20', pulls, false),
    ).toEqual({ night: '2026-11-28', selectedId: null, opened: null });
  });

  it('on the shown night: the newest pull, skipping resets while hidden', () => {
    expect(
      planTarget({ night: '2026-11-28' }, '2026-11-28', pulls, false)
        .selectedId,
    ).toBe('real');
    expect(
      planTarget({ night: '2026-11-28' }, '2026-11-28', pulls, true).selectedId,
    ).toBe('reset');
  });

  it('on the shown night with nothing loaded yet: leaves it to the list', () => {
    expect(
      planTarget({ night: '2026-11-28' }, '2026-11-28', [], false).selectedId,
    ).toBeNull();
  });
});
