// [RoomFortyRecorder] The strategy board's map: a page's things on a grid or a
// picture, with zoom and pan. The editor builds on the handlers and `overlay`.
import React from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '../components/Button/Button';
import {
  BoardData,
  BoardKind,
  BoardPeople,
  isMine,
  itemsOn,
  MAP_H,
  MAP_W,
  Mine,
} from './model';
import { Thing } from './Things';
import { FULL_VIEW, heightOf, panBy, View, viewBoxOf, zoomAt } from './view';

export type BoardMapHandle = {
  /** A screen point as 0 to 1 of the map (may be outside it). */
  toMap(clientX: number, clientY: number): { x: number; y: number } | null;
  /** A factor above 1 zooms in, around the middle. */
  zoom(factor: number): void;
  reset(): void;
};

type Props = {
  data: BoardData;
  pageId: string;
  people: BoardPeople;
  mine: Mine;
  /** My jobs: dim the others' spots. */
  lit: boolean;
  picture: string | null;
  label: string;
  overlay?: React.ReactNode;
  onThingDown?: (id: string, e: React.PointerEvent) => void;
  onMapDown?: (e: React.PointerEvent) => void;
  children?: never;
};

const STEP = 1.15;
const DIMMED: BoardKind[] = ['raider', 'group', 'icon'];

/** Screen pixels per map unit, and where the view's corner is on screen. */
const placeOf = (box: DOMRect, view: View) => {
  const h = heightOf(view.w);
  const scale = Math.min(box.width / view.w, box.height / h);
  if (!(scale > 0)) return null;
  return {
    scale,
    left: box.left + (box.width - view.w * scale) / 2,
    top: box.top + (box.height - h * scale) / 2,
  };
};

/** In map units. */
const pointAt = (box: DOMRect, view: View, cx: number, cy: number) => {
  const place = placeOf(box, view);
  return (
    place && {
      x: view.x + (cx - place.left) / place.scale,
      y: view.y + (cy - place.top) / place.scale,
    }
  );
};

const zoomMiddle = (view: View, factor: number) =>
  zoomAt(view, factor, view.x + view.w / 2, view.y + heightOf(view.w) / 2);

const Grid = () => {
  const line = (x1: number, y1: number, x2: number, y2: number) => (
    <line key={`${x1} ${y1} ${x2}`} x1={x1} y1={y1} x2={x2} y2={y2} />
  );
  return (
    <g data-grid="" style={{ stroke: 'hsl(var(--panel-line))' }}>
      <g strokeWidth={1} opacity={0.6}>
        {Array.from({ length: MAP_W / 100 - 1 }, (_, i) =>
          line((i + 1) * 100, 0, (i + 1) * 100, MAP_H),
        )}
        {Array.from({ length: MAP_H / 100 - 1 }, (_, i) =>
          line(0, (i + 1) * 100, MAP_W, (i + 1) * 100),
        )}
      </g>
      <g strokeWidth={2.5}>
        {line(MAP_W / 2, 0, MAP_W / 2, MAP_H)}
        {line(0, MAP_H / 2, MAP_W, MAP_H / 2)}
      </g>
    </g>
  );
};

export const BoardMap = React.forwardRef<BoardMapHandle, Props>(
  (
    {
      data,
      pageId,
      people,
      mine,
      lit,
      picture,
      label,
      overlay,
      onThingDown,
      onMapDown,
    },
    ref,
  ) => {
    const svg = React.useRef<SVGSVGElement>(null);
    const drag = React.useRef<{ id: number; x: number; y: number } | null>(
      null,
    );
    const space = React.useRef(false);
    const [state, setState] = React.useState({ pageId, view: FULL_VIEW });
    // Another page starts at the whole map.
    if (state.pageId !== pageId) setState({ pageId, view: FULL_VIEW });
    const view = state.pageId === pageId ? state.view : FULL_VIEW;

    React.useImperativeHandle(
      ref,
      () => ({
        toMap: (clientX, clientY) => {
          const box = svg.current?.getBoundingClientRect();
          const at = box && pointAt(box, view, clientX, clientY);
          return at ? { x: at.x / MAP_W, y: at.y / MAP_H } : null;
        },
        zoom: (factor) =>
          setState((s) => ({ ...s, view: zoomMiddle(s.view, factor) })),
        reset: () => setState((s) => ({ ...s, view: FULL_VIEW })),
      }),
      [view],
    );

    // React's wheel listener is passive, so it can't stop the page scrolling.
    React.useEffect(() => {
      const el = svg.current;
      if (!el) return undefined;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const notches = Math.max(-1, Math.min(1, -e.deltaY / 100));
        const box = el.getBoundingClientRect();
        setState((s) => {
          const at = pointAt(box, s.view, e.clientX, e.clientY);
          return at
            ? { ...s, view: zoomAt(s.view, STEP ** notches, at.x, at.y) }
            : s;
        });
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, []);

    /** A press that pans even where the editor would take it. */
    const forcesPan = (e: React.PointerEvent) =>
      e.button === 1 || (e.button === 0 && space.current);

    const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      // Keys (Space) only reach the map while it has the focus.
      e.currentTarget.parentElement?.focus({ preventScroll: true });
      if (forcesPan(e) || (e.button === 0 && !onMapDown)) {
        e.preventDefault();
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        return;
      }
      onMapDown?.(e);
    };

    const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const from = drag.current;
      if (!from || from.id !== e.pointerId) return;
      const place = placeOf(e.currentTarget.getBoundingClientRect(), view);
      if (!place) return;
      const dx = (from.x - e.clientX) / place.scale;
      const dy = (from.y - e.clientY) / place.scale;
      drag.current = { id: from.id, x: e.clientX, y: e.clientY };
      setState((s) => ({ ...s, view: panBy(s.view, dx, dy) }));
    };

    const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
      if (drag.current?.id !== e.pointerId) return;
      drag.current = null;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const onKey = (e: React.KeyboardEvent, down: boolean) => {
      // Space on a focused button presses it.
      if (e.key !== ' ' || e.target !== e.currentTarget) return;
      e.preventDefault();
      space.current = down;
    };

    return (
      <div
        className="relative h-full w-full outline-none"
        tabIndex={-1}
        onKeyDown={(e) => onKey(e, true)}
        onKeyUp={(e) => onKey(e, false)}
        onBlur={() => {
          space.current = false;
        }}
      >
        <svg
          ref={svg}
          className={`h-full w-full touch-none ${onMapDown ? '' : 'cursor-grab active:cursor-grabbing'}`}
          viewBox={viewBoxOf(view)}
          role="group"
          aria-label={label}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <rect
            width={MAP_W}
            height={MAP_H}
            strokeWidth={1}
            style={{
              fill: 'hsl(var(--panel-deep))',
              stroke: 'hsl(var(--panel-line))',
            }}
          />
          {picture ? (
            <image
              href={picture}
              width={MAP_W}
              height={MAP_H}
              preserveAspectRatio="xMidYMid meet"
            />
          ) : (
            <Grid />
          )}
          {itemsOn(data, pageId).map(([id, item]) => {
            const ours = isMine(item, mine);
            return (
              <Thing
                key={id}
                id={id}
                item={item}
                people={people}
                groups={data.groups ?? {}}
                mine={ours}
                dim={lit && !ours && DIMMED.includes(item.kind)}
                onPointerDown={
                  onThingDown
                    ? (e) => {
                        if (forcesPan(e)) return;
                        e.stopPropagation();
                        onThingDown(id, e);
                      }
                    : undefined
                }
              />
            );
          })}
          {overlay}
        </svg>
      </div>
    );
  },
);
BoardMap.displayName = 'BoardMap';

/** Beside the map, so they never cover a corner of it. */
export const ZoomButtons = ({
  map,
}: {
  map: React.RefObject<BoardMapHandle | null>;
}) => (
  <>
    <Button
      variant="ghost"
      size="xs"
      aria-label="Zoom in"
      title="Zoom in (or the mouse wheel)"
      onClick={() => map.current?.zoom(STEP)}
    >
      <ZoomIn size={16} />
    </Button>
    <Button
      variant="ghost"
      size="xs"
      aria-label="Zoom out"
      title="Zoom out"
      onClick={() => map.current?.zoom(1 / STEP)}
    >
      <ZoomOut size={16} />
    </Button>
    <Button
      variant="ghost"
      size="xs"
      aria-label="Whole map"
      title="Whole map"
      onClick={() => map.current?.reset()}
    >
      <Maximize size={16} />
    </Button>
  </>
);
