// [RoomFortyRecorder] Strategy board: pick one of the board's ink colours.
import React, { useId } from 'react';
import { BOARD_HALO, BOARD_INK } from '../theme/colorways';
import { BOARD_COLORS, BoardColor } from './model';

const DOT =
  'h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 checked:ring-2 checked:ring-brand checked:ring-offset-2 checked:ring-offset-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand';

/** A dot's paint: its halo makes black and white show on any theme. */
export const dotStyle = (color: BoardColor) => ({
  backgroundColor: BOARD_INK[color],
  borderColor: color === 'black' ? BOARD_HALO.light : BOARD_HALO.dark,
});

const Swatches = ({
  value,
  onPick,
  onClear,
  label,
}: {
  /** undefined: no colour set. null: the picked things differ. */
  value: BoardColor | null | undefined;
  onPick: (color: BoardColor) => void;
  onClear?: () => void;
  label: string;
}) => {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex flex-wrap items-center gap-2 p-1"
      // Arrows move between colours here, not things on the map.
      onKeyDown={(e) => e.stopPropagation()}
    >
      {BOARD_COLORS.map((color) => {
        const words = color.charAt(0).toUpperCase() + color.slice(1);
        return (
          <input
            key={color}
            type="radio"
            name={name}
            aria-label={words}
            title={words}
            checked={value === color}
            onChange={() => onPick(color)}
            className={DOT}
            style={dotStyle(color)}
          />
        );
      })}
      {onClear && (
        <label className="flex cursor-pointer items-center gap-1 text-xs text-foreground">
          <input
            type="radio"
            name={name}
            checked={value === undefined}
            onChange={onClear}
            className="accent-brand"
          />
          No color
        </label>
      )}
    </div>
  );
};

export default Swatches;
