import React from 'react';

/**
 * [RoomFortyRecorder] Atmospheric Glass segmented control (spec §6): one
 * bordered group with an accent thumb that slides to the active part
 * (`ag-seg-thumb`, 200ms; snaps with reduced motion). 34px tall (36px with
 * `tall`, to sit level with 36px inputs).
 */
export type SegmentItem<K extends string> = {
  key: K;
  label: React.ReactNode;
  title?: string;
  disabled?: boolean;
};

type Thumb = { left: number; width: number };

export function Segmented<K extends string>({
  items,
  value,
  onChange,
  label,
  tall = false,
}: {
  items: SegmentItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** For screen readers, e.g. "Friendlies or enemies". */
  label: string;
  tall?: boolean;
}) {
  const groupRef = React.useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = React.useState<Thumb | null>(null);
  // Whether the thumb has been placed once: the first placement must not
  // slide in from the left edge.
  const [placed, setPlaced] = React.useState(false);

  // Measure the active part (labels differ in width) and follow resizes.
  React.useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return undefined;
    const measure = () => {
      const on = group.querySelector<HTMLElement>('[data-state="active"]');
      setThumb((prev) => {
        if (!on) return prev === null ? prev : null;
        const next = { left: on.offsetLeft, width: on.offsetWidth };
        return prev && prev.left === next.left && prev.width === next.width
          ? prev
          : next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [value, items.length]);

  React.useEffect(() => {
    if (thumb && !placed) {
      const id = requestAnimationFrame(() => setPlaced(true));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [thumb, placed]);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={label}
      className={`relative inline-flex ${
        tall ? 'h-9' : 'h-[34px]'
      } shrink-0 overflow-hidden rounded-lg border border-panel-line bg-panel`}
    >
      {thumb && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-y-0 left-0 border-x border-brand/40 bg-brand/20 ${
            placed ? 'ag-seg-thumb' : ''
          }`}
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
          }}
        />
      )}
      {items.map((item) => {
        const on = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={on}
            data-state={on ? 'active' : 'inactive'}
            title={item.title}
            disabled={item.disabled}
            onClick={() => onChange(item.key)}
            className={`relative inline-flex items-center gap-x-1.5 px-2.5 text-[13px] transition-colors disabled:opacity-50 ${
              on
                ? 'font-semibold text-foreground-lighter'
                : 'font-medium text-foreground hover:text-foreground-lighter'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
