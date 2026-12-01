// [RoomFortyRecorder] Cooldown plans, Timeline view: the time ruler (drag to
// zoom), the phase strip with its brass marks, and the hairlines that run
// down every row (phase starts, selected casts).
import React from 'react';
import { clock } from '../layout';
import { inWindow, pct, spanPct, ticksFor, TimeWindow } from './geometry';
import type { Timeline } from '../model';

export const NAME_COL = 192;

export const Ruler = ({
  win,
  timeAt,
  onZoomRange,
  timeRef,
}: {
  win: TimeWindow;
  timeAt: (clientX: number) => number;
  onZoomRange: (a: number, b: number) => void;
  timeRef: React.RefObject<HTMLDivElement | null>;
}) => {
  const box = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<{ a: number; b: number } | null>(null);
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t0 = timeAt(e.clientX);
    const x0 = e.clientX;
    let on = false;
    const move = (m: PointerEvent) => {
      if (!on && Math.abs(m.clientX - x0) < 4) return;
      on = true;
      const t1 = timeAt(m.clientX);
      setDrag({ a: Math.min(t0, t1), b: Math.max(t0, t1) });
    };
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!on) return;
      const t1 = timeAt(u.clientX);
      onZoomRange(Math.min(t0, t1), Math.max(t0, t1));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const shown = drag ? spanPct(win, drag.a, drag.b) : null;
  return (
    <div
      ref={(el) => {
        box.current = el;
        timeRef.current = el;
      }}
      data-testid="tl-ruler"
      title="Drag across the ruler to zoom"
      onPointerDown={start}
      className="relative h-5 cursor-zoom-in select-none"
    >
      {ticksFor(win).map((s) => (
        <span
          key={s}
          className="absolute top-0 -translate-x-1/2 text-xs tabular-nums text-foreground"
          style={{ left: pct(win, s) }}
        >
          {clock(s)}
        </span>
      ))}
      {shown && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 rounded bg-brand/25"
          style={{ left: shown.left, width: shown.width }}
        />
      )}
    </div>
  );
};

export const PhaseStrip = ({
  win,
  phases,
  duration,
}: {
  win: TimeWindow;
  phases: Timeline['phases'];
  duration: number;
}) => {
  const sorted = [...phases].sort((a, b) => a.t - b.t);
  return (
    <div className="relative mt-1 h-[22px]">
      {sorted.map((p, i) => {
        const end = sorted[i + 1]?.t ?? Math.max(duration, win.b);
        const s = spanPct(win, p.t, end);
        if (!s) return null;
        return (
          <span
            key={p.n}
            title={p.label || `Phase ${p.n}`}
            className={`absolute inset-y-0 overflow-hidden whitespace-nowrap rounded pl-2 text-xs leading-[22px] text-foreground-lighter ${i % 2 ? 'bg-panel-line' : 'bg-panel-raised'}`}
            style={{ left: s.left, width: s.width }}
          >
            {p.label && p.label.length <= 14 ? p.label : `P${p.n}`}
          </span>
        );
      })}
      {sorted
        .slice(1)
        .map(
          (p) =>
            inWindow(win, p.t) && (
              <span
                key={`h${p.n}`}
                aria-hidden="true"
                className="absolute -top-[3px] h-7 w-3 -translate-x-1/2 rounded border-2 border-walnut bg-brand"
                style={{ left: pct(win, p.t) }}
              />
            ),
        )}
    </div>
  );
};

/** Lines down all rows: phase starts and the selected casts' times. */
export const Hairlines = ({
  win,
  phaseTimes,
  selectedTimes,
}: {
  win: TimeWindow;
  phaseTimes: number[];
  selectedTimes: number[];
}) => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-y-0 right-0 z-[5]"
    style={{ left: NAME_COL }}
  >
    {phaseTimes
      .filter((t) => inWindow(win, t))
      .map((t) => (
        <span
          key={`p${t}`}
          className="absolute inset-y-0 w-px bg-panel-line"
          style={{ left: pct(win, t) }}
        />
      ))}
    {selectedTimes
      .filter((t) => inWindow(win, t))
      .map((t) => (
        <span
          key={`s${t}`}
          data-testid="tl-hairline"
          className="absolute inset-y-0 w-px bg-brand"
          style={{ left: pct(win, t) }}
        />
      ))}
  </div>
);
