// [RoomFortyRecorder] Cooldown plans, Grid: a small floating panel next to a
// chip or button (the "+" spell menu, the cast settings popover). Placed once,
// when opened; closes on a click outside, Esc (the grid's key handler) or scroll.
import React from 'react';
import { cn } from '../../components/utils';

export type FloatPlace = { left: number; top?: number; bottom?: number };

/** Below the element, or above it when there is more room there. */
export const placeBelow = (rect: DOMRect, width = 320): FloatPlace => {
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const room = window.innerHeight - rect.bottom;
  return room < 260 && rect.top > room
    ? { left, bottom: window.innerHeight - rect.top + 4 }
    : { left, top: rect.bottom + 4 };
};

const Floating = ({
  place,
  onClose,
  label,
  className,
  children,
}: {
  place: FloatPlace;
  onClose: () => void;
  label: string;
  className?: string;
  children: React.ReactNode;
}) => {
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    const scroll = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [onClose]);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className={cn(
        'glass-overlay ag-pop fixed z-[60] max-h-[70vh] overflow-y-auto rounded-xl border border-panel-line',
        className,
      )}
      style={place}
    >
      {children}
    </div>
  );
};

export default Floating;
