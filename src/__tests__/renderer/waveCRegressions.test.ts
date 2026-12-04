import { compileExpression } from '../../renderer/logs/expression';
import {
  applyPreviewOverlayChange,
  resetPreviewOverlayState,
} from '../../renderer/usePreviewOverlay';

describe('Wave C renderer regressions', () => {
  describe('compileExpression strict operator validation (A2#6)', () => {
    it('rejects "not" before operators other than "in"', () => {
      expect(() => compileExpression('ability.name not ~ "melee"')).toThrow(
        /Expected "in" after "ability\.name not"/,
      );
      expect(() => compileExpression('ability.name not = "melee"')).toThrow(
        /Expected "in" after "ability\.name not"/,
      );
      expect(() => compileExpression('type not = "damage"')).toThrow(
        /Expected "in" after "not"/,
      );
    });

    it('rejects non-equality operators on type', () => {
      expect(() => compileExpression('type ~ "damage"')).toThrow(
        /Expected =, !=, "in" or "not in" after type/,
      );
      expect(() => compileExpression('type > "heal"')).toThrow(
        /Expected =, !=, "in" or "not in" after type/,
      );
      expect(() => compileExpression('type <= "death"')).toThrow(
        /Expected =, !=, "in" or "not in" after type/,
      );
    });

    it('still compiles valid type and "not in" expressions', () => {
      expect(compileExpression('type = "damage"')).toBeInstanceOf(Function);
      expect(compileExpression('type == "damage"')).toBeInstanceOf(Function);
      expect(compileExpression('type != "heal"')).toBeInstanceOf(Function);
      expect(compileExpression('type in ("damage", "heal")')).toBeInstanceOf(
        Function,
      );
      expect(compileExpression('type not in ("death")')).toBeInstanceOf(
        Function,
      );
      expect(compileExpression('ability.name not in ("Melee")')).toBeInstanceOf(
        Function,
      );
    });
  });

  describe('applyPreviewOverlayChange ref-counting (A5#7)', () => {
    beforeEach(() => {
      resetPreviewOverlayState();
    });

    const makePreviewState = (initial: boolean) => {
      let current = initial;
      const setPreview = jest.fn(
        (next: boolean | ((prev: boolean) => boolean)) => {
          current = typeof next === 'function' ? next(current) : next;
        },
      );
      return {
        get: () => current,
        setPreview,
      };
    };

    it('preserves preview=false when an overlay opens and closes', () => {
      const state = makePreviewState(false);

      const openA = applyPreviewOverlayChange(false, true, state.setPreview);
      expect(openA).toBe(true);
      expect(state.get()).toBe(false);

      const closedA = applyPreviewOverlayChange(openA, false, state.setPreview);
      expect(closedA).toBe(false);
      expect(state.get()).toBe(false);
    });

    it('hides preview=true while open and restores true on close', () => {
      const state = makePreviewState(true);

      const openA = applyPreviewOverlayChange(false, true, state.setPreview);
      expect(openA).toBe(true);
      expect(state.get()).toBe(false);

      const closedA = applyPreviewOverlayChange(openA, false, state.setPreview);
      expect(closedA).toBe(false);
      expect(state.get()).toBe(true);
    });

    it('keeps preview hidden while overlapping overlays remain open', () => {
      const state = makePreviewState(true);

      let a = applyPreviewOverlayChange(false, true, state.setPreview);
      let b = applyPreviewOverlayChange(false, true, state.setPreview);
      expect(state.get()).toBe(false);

      // Closing overlay A while B is still open must not reveal preview.
      a = applyPreviewOverlayChange(a, false, state.setPreview);
      expect(a).toBe(false);
      expect(state.get()).toBe(false);

      // Closing the last overlay restores the saved value.
      b = applyPreviewOverlayChange(b, false, state.setPreview);
      expect(b).toBe(false);
      expect(state.get()).toBe(true);
    });

    it('ignores duplicate transitions and undefined setters', () => {
      const state = makePreviewState(true);

      // Undefined setter must not increment the shared count.
      expect(applyPreviewOverlayChange(false, true, undefined)).toBe(false);

      const a1 = applyPreviewOverlayChange(false, true, state.setPreview);
      const a2 = applyPreviewOverlayChange(a1, true, state.setPreview);
      expect(a2).toBe(true);
      expect(state.get()).toBe(false);

      // Single close restores preview because the duplicate open did not double-count.
      const closed = applyPreviewOverlayChange(a2, false, state.setPreview);
      expect(closed).toBe(false);
      expect(state.get()).toBe(true);

      // Redundant close is a no-op.
      expect(applyPreviewOverlayChange(closed, false, state.setPreview)).toBe(
        false,
      );
      expect(state.get()).toBe(true);
    });
  });
});
