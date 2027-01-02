// [RoomFortyRecorder] Strategy board editor: what lies over the map: outlines
// of what is picked, its handles, the rubber band and the snapping lines.
import React from 'react';
import { BRAND } from '../brand';
import { boxOf, centreOf, cornersOf, Handle, handlesOf } from './geometry';
import { BoardData, MAP_H, MAP_W } from './model';
import type { useCanvas } from './useCanvas';

const PANEL = 'hsl(var(--panel))';
const NAMES: Record<Handle['kind'], string> = {
  size: 'Pull to resize',
  turn: 'Pull to turn (Alt: freely)',
  start: 'Pull to move the start',
  end: 'Pull to move the end',
};

const Overlay = ({
  data,
  selected,
  band,
  along,
  onHandleDown,
}: {
  data: BoardData;
  selected: readonly string[];
} & Pick<ReturnType<typeof useCanvas>, 'band' | 'along' | 'onHandleDown'>) => {
  const picked = selected.flatMap((id) => {
    const item = data.items[id];
    if (!item) return [];
    const group = item.kind === 'group' ? data.groups[item.gid]?.name : '';
    return [{ id, item, group }];
  });
  const one = picked.length === 1 ? picked[0] : null;
  return (
    <g data-overlay="" style={{ stroke: BRAND }}>
      <g pointerEvents="none" fill="none" strokeWidth={3}>
        {along?.x !== undefined && (
          <path d={`M${along.x} 0V${MAP_H}`} strokeWidth={2} />
        )}
        {along?.y !== undefined && (
          <path d={`M0 ${along.y}H${MAP_W}`} strokeWidth={2} />
        )}
        {picked.map(({ id, item, group }) => (
          <polygon
            key={id}
            data-picked={id}
            strokeDasharray="10 6"
            points={cornersOf(boxOf(item, group))
              .map((p) => `${p.x},${p.y}`)
              .join(' ')}
          />
        ))}
        {band && (
          <rect
            data-band=""
            x={Math.min(band[0].x, band[1].x)}
            y={Math.min(band[0].y, band[1].y)}
            width={Math.abs(band[0].x - band[1].x)}
            height={Math.abs(band[0].y - band[1].y)}
            fillOpacity={0.12}
            style={{ fill: BRAND }}
          />
        )}
      </g>
      {one &&
        handlesOf(one.item, one.group).map((h) => {
          const from = centreOf(one.item);
          return (
            <g key={h.kind}>
              {h.kind === 'turn' && (
                <path
                  pointerEvents="none"
                  strokeWidth={2}
                  strokeDasharray="4 6"
                  d={`M${from.x} ${from.y}L${h.x} ${h.y}`}
                />
              )}
              <circle
                data-handle={h.kind}
                cx={h.x}
                cy={h.y}
                r={12}
                strokeWidth={5}
                className={h.kind === 'turn' ? 'cursor-grab' : 'cursor-pointer'}
                style={{ fill: PANEL }}
                onPointerDown={(e) => onHandleDown(h.kind, e)}
              >
                <title>{NAMES[h.kind]}</title>
              </circle>
            </g>
          );
        })}
    </g>
  );
};

export default Overlay;
