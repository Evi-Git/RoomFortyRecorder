import { isReset, RESET_SECONDS } from '../../renderer/resets';

describe('resets', () => {
  it('treats pulls under 10 s as resets', () => {
    expect(RESET_SECONDS).toBe(10);
    expect(isReset({ duration: 0 })).toBe(true);
    expect(isReset({ duration: 9.9 })).toBe(true);
    expect(isReset({ duration: 10 })).toBe(false);
    expect(isReset({ duration: 292 })).toBe(false);
  });

  it('never hides a pull with no known duration', () => {
    expect(isReset({})).toBe(false);
    expect(isReset({ duration: null })).toBe(false);
  });
});

// Class colour contrast per colorway: theme/colorways.test.ts.
