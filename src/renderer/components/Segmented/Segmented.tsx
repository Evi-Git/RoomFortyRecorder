import React from 'react';
import { cn } from '../utils';

/**
 * [RoomFortyRecorder] Atmospheric Glass segmented control (spec §6): one
 * bordered track with an inset accent pill that slides to the active part
 * (`ag-seg-thumb`, 200ms; snaps with reduced motion). Supports `group`
 * (toggle buttons with `aria-pressed`) and `radiogroup` (roving focus +
 * arrow keys) modes, compact/regular/tall heights, and optional semantic
 * active tones.
 */
export type SegmentItem<K extends string> = {
  key: K;
  label: React.ReactNode;
  title?: string;
  /** Accessible name override (e.g. when `label` includes decorative symbols). */
  ariaLabel?: string;
  disabled?: boolean;
  /** Semantic active colour (default uses the colorway accent). */
  tone?: 'default' | 'success' | 'error';
};

export type SegmentedSize = 'xs' | 'sm' | 'md' | 'lg';

export type SegmentedProps<K extends string> = {
  items: SegmentItem<K>[];
  /** Active key, or `null` when no option is selected (hides the thumb). */
  value: K | null;
  onChange: (key: K) => void;
  /** Accessible name for the group (optional when `ariaLabelledBy` is set). */
  label?: string;
  /** ID of an external label element (e.g. from `SettingRow` `labelId`). */
  ariaLabelledBy?: string;
  /** `group` (default, `aria-pressed`) or `radiogroup` (`role="radio"` + arrow keys). */
  role?: 'group' | 'radiogroup';
  /** `xs` (28px), `sm` (32px), `md` (34px, default), `lg` (36px). */
  size?: SegmentedSize;
  /** Shorthand for `size="lg"` (36px, level with 36px inputs). */
  tall?: boolean;
  /** Stretch items evenly across the container width. */
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
};

type Thumb = { left: number; width: number };

const TRACK_SIZE: Record<SegmentedSize, string> = {
  xs: 'h-7 p-[2px]',
  sm: 'h-8 p-[3px]',
  md: 'h-[34px] p-[3px]',
  lg: 'h-9 p-[3px]',
};

const THUMB_INSET: Record<SegmentedSize, string> = {
  xs: 'inset-y-[2px]',
  sm: 'inset-y-[3px]',
  md: 'inset-y-[3px]',
  lg: 'inset-y-[3px]',
};

const ITEM_SIZE: Record<SegmentedSize, string> = {
  xs: 'px-2 text-xs',
  sm: 'px-2.5 text-xs',
  md: 'px-2.5 text-[13px]',
  lg: 'px-3 text-[13px]',
};

const THUMB_TONE = {
  default: 'border-brand/40 bg-brand/20',
  success: 'border-success-border/60 bg-success/15',
  error: 'border-error-border/60 bg-error/15',
} as const;

const ACTIVE_TEXT = {
  default: 'font-semibold text-foreground-lighter',
  success: 'font-semibold text-success',
  error: 'font-semibold text-error-text',
} as const;

export function Segmented<K extends string>({
  items,
  value,
  onChange,
  label,
  ariaLabelledBy,
  role = 'group',
  size,
  tall = false,
  fullWidth = false,
  disabled = false,
  className,
}: SegmentedProps<K>) {
  const resolvedSize: SegmentedSize = size ?? (tall ? 'lg' : 'md');
  const groupRef = React.useRef<HTMLDivElement>(null);
  const buttonRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = React.useState<Thumb | null>(null);
  // Whether the thumb has been placed once: the first placement must not
  // slide in from the left edge.
  const [placed, setPlaced] = React.useState(false);

  const activeItem = items.find((item) => item.key === value);
  const activeTone = activeItem?.tone ?? 'default';

  // Measure the active part (labels differ in width). A part with no width
  // (the control mounted in a hidden tab, display:none) counts as not
  // measured, so the thumb never "places" at 0 and slides in from the edge.
  const measure = React.useCallback(() => {
    const group = groupRef.current;
    if (!group) return;
    const on = group.querySelector<HTMLElement>('[data-state="active"]');
    setThumb((prev) => {
      if (!on) return prev === null ? prev : null;
      if (on.offsetWidth === 0) return prev;
      const next = { left: on.offsetLeft, width: on.offsetWidth };
      return prev && prev.left === next.left && prev.width === next.width
        ? prev
        : next;
    });
  }, []);

  // After every render: a label or order change can move the active part
  // without changing the group's size. Unchanged measures don't re-render.
  React.useLayoutEffect(measure);

  // And on resizes (fonts loading, the tab being shown again).
  React.useEffect(() => {
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [measure]);

  React.useEffect(() => {
    if (thumb && thumb.width > 0 && !placed) {
      const id = requestAnimationFrame(() => setPlaced(true));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [thumb, placed]);

  const isRadio = role === 'radiogroup';
  const activeIndex = items.findIndex((item) => item.key === value);
  const firstEnabledIndex = items.findIndex((item) => !item.disabled);
  const tabIndexTarget =
    activeIndex >= 0 && !items[activeIndex].disabled
      ? activeIndex
      : firstEnabledIndex;

  const onRadioKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (!isRadio) return;
    let step = 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step = 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step = -1;
    if (!step) return;
    e.preventDefault();
    for (let i = 1; i <= items.length; i += 1) {
      const next = (index + step * i + items.length) % items.length;
      if (!disabled && !items[next].disabled) {
        onChange(items[next].key);
        buttonRefs.current[next]?.focus();
        return;
      }
    }
  };

  return (
    <div
      ref={groupRef}
      role={role}
      aria-label={label}
      aria-labelledby={ariaLabelledBy}
      className={cn(
        'relative shrink-0 overflow-hidden rounded-lg border border-panel-line bg-panel shadow-control',
        fullWidth ? 'flex w-full' : 'inline-flex',
        TRACK_SIZE[resolvedSize],
        className,
      )}
    >
      {thumb && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute left-0 rounded-[6px] border',
            THUMB_INSET[resolvedSize],
            THUMB_TONE[activeTone],
            placed && 'ag-seg-thumb',
          )}
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
          }}
        />
      )}
      {items.map((item, index) => {
        const on = item.key === value;
        const itemDisabled = disabled || item.disabled;
        const tabStop = !isRadio || (!disabled && index === tabIndexTarget);
        return (
          <button
            key={item.key}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role={isRadio ? 'radio' : undefined}
            aria-checked={isRadio ? on : undefined}
            aria-pressed={!isRadio ? on : undefined}
            aria-label={item.ariaLabel}
            tabIndex={tabStop ? 0 : -1}
            data-state={on ? 'active' : 'inactive'}
            title={item.title}
            disabled={itemDisabled}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => onRadioKeyDown(e, index)}
            className={cn(
              'relative inline-flex items-center justify-center gap-x-1.5 whitespace-nowrap rounded-[6px] transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60 disabled:opacity-50',
              ITEM_SIZE[resolvedSize],
              fullWidth && 'flex-1',
              on
                ? ACTIVE_TEXT[item.tone ?? 'default']
                : 'font-medium text-foreground hover:text-foreground-lighter',
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export default Segmented;
