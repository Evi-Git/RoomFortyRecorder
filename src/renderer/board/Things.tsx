// [RoomFortyRecorder] The strategy board: one thing on the map, drawn in map
// units. The units of the data are in docs/StrategyBoard.md.
import React from 'react';
import { BRAND } from '../brand';
import { classImages, roleImages, specImages } from '../images';
import { CLASS_INFO, isClassToken, specLabel } from '../roster/classData';
import { classColor } from '../roster/team/look';
import { BOARD_HALO, BOARD_INK } from '../theme/colorways';
import {
  BoardGroup,
  BoardItem,
  BoardPeople,
  clockText,
  DEFAULT_SIZE,
  GONE_RAIDER,
  MAP_H,
  MAP_W,
} from './model';

const PANEL = 'hsl(var(--panel))';
const NAME_INK = 'hsl(var(--foreground-lighter))';
const GONE_INK = 'hsl(var(--foreground))';
const PANEL_EDGE = 'hsl(var(--panel-line))';

const MARKS = [
  { name: 'Star', ink: BOARD_INK.yellow },
  { name: 'Circle', ink: BOARD_INK.orange },
  { name: 'Diamond', ink: BOARD_INK.purple },
  { name: 'Triangle', ink: BOARD_INK.green },
  { name: 'Moon', ink: BOARD_INK.gray },
  { name: 'Square', ink: BOARD_INK.blue },
  { name: 'Cross', ink: BOARD_INK.red },
  { name: 'Skull', ink: BOARD_INK.white },
];

/** In a box from -50 to 50. */
const MARK_PATHS = [
  'M0 -48L12 -16L46 -15L19 6L29 39L0 20L-29 39L-19 6L-46 -15L-12 -16Z',
  'M-44 0a44 44 0 1 0 88 0a44 44 0 1 0 -88 0Z',
  'M0 -48L36 0L0 48L-36 0Z',
  'M0 -44L46 36L-46 36Z',
  'M15 -45A46 46 0 1 0 45 25A40 40 0 0 1 15 -45Z',
  'M-38 -38H38V38H-38Z',
  'M-28 -46L0 -18L28 -46L46 -28L18 0L46 28L28 46L0 18L-28 46L-46 28L-18 0L-46 -28Z',
  'M-42 -6C-42 -34 -23 -47 0 -47S42 -34 42 -6C42 9 35 17 25 22V44H-25V22C-35 17 -42 9 -42 -6Z',
];

const own = <T,>(record: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown, fallback: number) => (isNum(v) ? v : fallback);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

const inkOf = (color: unknown, fallback: string): string =>
  own<string>(BOARD_INK, str(color)) ?? fallback;
const haloOf = (ink: string) =>
  ink === BOARD_INK.black ? BOARD_HALO.light : BOARD_HALO.dark;

const roleName = (role: string) =>
  ({ tank: 'Tank', healer: 'Healer', melee: 'Melee', ranged: 'Ranged' })[role];

/** An `icon` thing's picture and name; no picture for one we don't know. */
const iconOf = (icon: string): { name: string; src?: string } => {
  const [type, value = ''] = icon.split(':');
  if (type === 'class' && isClassToken(value))
    return { name: CLASS_INFO[value].name, src: classImages[value] };
  if (type === 'spec') {
    const id = Number(value);
    const src = id ? specImages[id as keyof typeof specImages] : undefined;
    if (src) return { name: specLabel(id) || 'Spec', src };
  }
  if (type === 'role') {
    const name = roleName(value);
    if (name)
      return {
        name,
        src:
          value === 'tank'
            ? roleImages.tank
            : value === 'healer'
              ? roleImages.healer
              : roleImages.damage,
      };
  }
  return { name: 'Unknown icon' };
};

/** What a thing is, in words. */
export const thingName = (
  item: BoardItem,
  people: BoardPeople,
  groups: Record<string, BoardGroup>,
): string => {
  const label = 'label' in item ? str(item.label) : '';
  const named = (what: string) => (label ? `${what}: ${label}` : what);
  switch (item.kind) {
    case 'raider': {
      const person = own(people, item.cid);
      return named(person ? `Raider ${person.name}` : GONE_RAIDER);
    }
    case 'icon':
      return named(iconOf(str(item.icon)).name);
    case 'marker':
      return `${MARKS[item.mark - 1]?.name ?? 'Unknown'} marker`;
    case 'boss':
      return named('Boss');
    case 'add':
      return named('Add');
    case 'group': {
      const group = own(groups, item.gid);
      return group ? `Group ${group.name}` : 'Removed group';
    }
    case 'text':
      return `Text: ${str(item.text)}`;
    case 'clock':
      return named(`Time ${clockText(num(item.t, 0))}`);
    case 'arrow':
      return 'Arrow';
    case 'line':
      return 'Line';
    case 'circle':
      return named('Circle');
    case 'donut':
      return named('Donut');
    case 'cone':
      return named('Cone');
    case 'rect':
      return named('Rectangle');
    case 'cross':
      return 'Cross mark';
    default:
      return 'Unknown thing';
  }
};

const Words = ({
  x,
  y,
  size,
  fill,
  halo = PANEL,
  anchor = 'middle',
  children,
}: {
  x: number;
  y: number;
  size: number;
  fill: string;
  halo?: string;
  anchor?: 'start' | 'middle';
  children: React.ReactNode;
}) => (
  <text
    x={x}
    y={y}
    fontSize={size}
    fontWeight={600}
    textAnchor={anchor}
    dominantBaseline="central"
    style={{
      fill,
      stroke: halo,
      strokeWidth: size * 0.22,
      strokeLinejoin: 'round',
      paintOrder: 'stroke',
      userSelect: 'none',
    }}
  >
    {children}
  </text>
);

const Ring = ({
  x,
  y,
  r,
  ink,
  width,
  dash,
}: {
  x: number;
  y: number;
  r: number;
  ink: string;
  width: number;
  dash?: string;
}) => (
  <>
    <circle
      cx={x}
      cy={y}
      r={r}
      fill="none"
      strokeWidth={width + 4}
      style={{ stroke: haloOf(ink) }}
    />
    <circle
      cx={x}
      cy={y}
      r={r}
      fill="none"
      strokeWidth={width}
      strokeDasharray={dash}
      style={{ stroke: ink }}
    />
  </>
);

const MineRing = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g data-ring="mine" fill="none" style={{ stroke: BRAND }}>
    <circle cx={x} cy={y} r={r} strokeWidth={20} opacity={0.35} />
    <circle cx={x} cy={y} r={r} strokeWidth={8} />
  </g>
);

/** A round token: a disc with a picture or a letter, ringed, with words below. */
const Token = ({
  x,
  y,
  d,
  src,
  letter,
  ring,
  ringWidth = 5,
  dash,
  outer,
  mine,
  name,
  nameInk = NAME_INK,
  label,
}: {
  x: number;
  y: number;
  d: number;
  src?: string;
  letter: string;
  ring: string;
  ringWidth?: number;
  dash?: string;
  outer?: string;
  mine: boolean;
  name?: string;
  nameInk?: string;
  label?: string;
}) => {
  const r = d / 2;
  const font = Math.max(20, d * 0.36);
  const mineR = r + (outer ? 14 : 10);
  const below = (mine ? mineR + 10 : r + (outer ? 8 : 4)) + font * 0.6;
  return (
    <>
      {mine && <MineRing x={x} y={y} r={mineR} />}
      <circle cx={x} cy={y} r={r} style={{ fill: PANEL }} />
      {src ? (
        <image
          href={src}
          x={x - r}
          y={y - r}
          width={d}
          height={d}
          style={{ clipPath: 'circle(50%)' }}
        />
      ) : (
        <Words x={x} y={y} size={d * 0.5} fill={NAME_INK}>
          {letter}
        </Words>
      )}
      <Ring x={x} y={y} r={r} ink={ring} width={ringWidth} dash={dash} />
      {outer && <Ring x={x} y={y} r={r + 6} ink={outer} width={3} />}
      {name && (
        <Words x={x} y={y + below} size={font} fill={nameInk}>
          {name}
        </Words>
      )}
      {label && (
        <Words
          x={x}
          y={y + below + (name ? font * 0.95 : 0)}
          size={Math.max(22, font * 0.8)}
          fill={NAME_INK}
        >
          {label}
        </Words>
      )}
    </>
  );
};

/** A zone's or cross's outline: ink on a wider halo, faintly filled. */
const Area = ({ d, ink, fill }: { d: string; ink: string; fill: boolean }) => (
  <>
    <path
      d={d}
      fill="none"
      strokeWidth={8}
      strokeLinejoin="round"
      style={{ stroke: haloOf(ink) }}
    />
    <path
      d={d}
      fillRule="evenodd"
      fillOpacity={0.28}
      strokeWidth={4}
      strokeLinejoin="round"
      style={{ fill: fill ? ink : 'none', stroke: ink }}
    />
  </>
);

const circlePath = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const ZoneLabel = ({ x, y, label }: { x: number; y: number; label: string }) =>
  label ? (
    <Words x={x} y={y} size={24} fill={BOARD_INK.white} halo={BOARD_HALO.dark}>
      {label}
    </Words>
  ) : null;

/** The picture of a thing, or null for one that can't be drawn. */
const draw = (
  item: BoardItem,
  people: BoardPeople,
  groups: Record<string, BoardGroup>,
  mine: boolean,
): React.ReactNode => {
  if (!isNum(item.x) || !isNum(item.y)) return null;
  const x = item.x * MAP_W;
  const y = item.y * MAP_H;
  const rawSize = 'size' in item ? item.size : undefined;
  const size = num(rawSize, DEFAULT_SIZE[item.kind] ?? 0.07) * MAP_H;
  const rot = num('rot' in item ? item.rot : undefined, 0);
  const color = 'color' in item ? item.color : undefined;
  const label = 'label' in item ? str(item.label) : '';
  const turned = rot ? `rotate(${rot} ${x} ${y})` : undefined;

  switch (item.kind) {
    case 'raider': {
      const person = own(people, item.cid);
      const ink = person ? classColor(person.class) : BOARD_INK.gray;
      const spec = person?.spec
        ? specImages[person.spec as keyof typeof specImages]
        : undefined;
      return (
        <Token
          x={x}
          y={y}
          d={size}
          src={spec}
          letter={person ? person.name.charAt(0).toUpperCase() : '?'}
          ring={ink}
          dash={person ? undefined : '10 7'}
          outer={color ? inkOf(color, BOARD_INK.white) : undefined}
          mine={mine}
          name={person ? person.name : GONE_RAIDER}
          nameInk={person ? ink : GONE_INK}
          label={label}
        />
      );
    }
    case 'icon': {
      const icon = str(item.icon);
      const { src } = iconOf(icon);
      const role = icon === 'role:melee' || icon === 'role:ranged';
      return (
        <Token
          x={x}
          y={y}
          d={size}
          src={src}
          letter="?"
          ring={PANEL_EDGE}
          ringWidth={3}
          mine={mine}
          name={role ? iconOf(icon).name : undefined}
          label={label}
        />
      );
    }
    case 'marker': {
      const mark = MARKS[item.mark - 1];
      if (!mark) return null;
      const path = MARK_PATHS[item.mark - 1];
      return (
        <>
          {mine && <MineRing x={x} y={y} r={size / 2 + 10} />}
          <g transform={`translate(${x} ${y}) scale(${size / 100})`}>
            <path
              d={path}
              strokeWidth={14}
              strokeLinejoin="round"
              style={{ fill: BOARD_HALO.dark, stroke: BOARD_HALO.dark }}
            />
            <path d={path} style={{ fill: mark.ink }} />
            {item.mark === 8 && (
              <g style={{ fill: BOARD_HALO.dark }}>
                <circle cx={-17} cy={-4} r={11} />
                <circle cx={17} cy={-4} r={11} />
                <path d="M0 8L7 20H-7ZM-11 30h4v14h-4ZM7 30h4v14h-4Z" />
              </g>
            )}
          </g>
        </>
      );
    }
    case 'boss':
    case 'add': {
      const ink = item.kind === 'boss' ? BOARD_INK.red : BOARD_INK.orange;
      const r = size / 2;
      const font = Math.max(20, size * 0.18);
      const below = (mine ? r + 20 : r + 6) + font * 0.6;
      return (
        <>
          {mine && <MineRing x={x} y={y} r={r + 10} />}
          <circle cx={x} cy={y} r={r} style={{ fill: PANEL }} />
          <Ring x={x} y={y} r={r} ink={ink} width={size * 0.08} />
          <Words x={x} y={y} size={size * 0.26} fill={NAME_INK}>
            {item.kind === 'boss' ? 'BOSS' : 'ADD'}
          </Words>
          {isNum(item.rot) && (
            <path
              data-facing=""
              d={`M${x} ${y - r - size * 0.26}l${size * 0.13} ${size * 0.16}h${-size * 0.26}Z`}
              transform={`rotate(${rot} ${x} ${y})`}
              strokeWidth={3}
              style={{ fill: ink, stroke: BOARD_HALO.dark }}
            />
          )}
          {label && (
            <Words x={x} y={y + below} size={font} fill={NAME_INK}>
              {label}
            </Words>
          )}
        </>
      );
    }
    case 'group': {
      const group = own(groups, item.gid);
      if (!group) return null;
      const ink = inkOf(group.color, BOARD_INK.gray);
      const name = str(group.name);
      const font = Math.max(20, size * 0.45);
      const h = Math.max(size, font * 1.6);
      const w = name.length * font * 0.58 + h + font;
      const left = x - w / 2;
      const top = y - h / 2;
      return (
        <>
          {mine && (
            <g data-ring="mine" fill="none" style={{ stroke: BRAND }}>
              {[
                [20, 0.35],
                [8, 1],
              ].map(([width, opacity]) => (
                <rect
                  key={width}
                  x={left - 6}
                  y={top - 6}
                  width={w + 12}
                  height={h + 12}
                  rx={h / 2}
                  strokeWidth={width}
                  opacity={opacity}
                />
              ))}
            </g>
          )}
          <rect
            x={left}
            y={top}
            width={w}
            height={h}
            rx={h * 0.25}
            strokeWidth={3}
            style={{ fill: PANEL, stroke: haloOf(ink) }}
          />
          <rect
            x={left}
            y={top}
            width={8}
            height={h}
            rx={4}
            style={{ fill: ink }}
          />
          <circle cx={left + h / 2} cy={y} r={h * 0.18} style={{ fill: ink }} />
          <Words
            x={left + h * 0.85}
            y={y}
            size={font}
            fill={NAME_INK}
            anchor="start"
          >
            {name}
          </Words>
        </>
      );
    }
    case 'text': {
      const ink = inkOf(color, BOARD_INK.white);
      const lines = str(item.text).split('\n');
      const line = size * 1.2;
      return (
        <g transform={turned}>
          <Words x={x} y={y} size={size} fill={ink} halo={haloOf(ink)}>
            {lines.map((part, i) => (
              <tspan key={i} x={x} y={y + (i - (lines.length - 1) / 2) * line}>
                {part}
              </tspan>
            ))}
          </Words>
        </g>
      );
    }
    case 'clock': {
      if (!isNum(item.t)) return null;
      const ink = inkOf(color, BOARD_INK.yellow);
      const time = clockText(item.t);
      const font = Math.max(20, size * 0.7);
      const r = font * 0.5;
      const w = 2 * r + 8 + time.length * font * 0.58;
      const cx = x - w / 2 + r;
      return (
        <>
          <Ring x={cx} y={y} r={r} ink={ink} width={4} />
          <path
            d={`M${cx} ${y - r * 0.6}V${y}H${cx + r * 0.5}`}
            fill="none"
            strokeWidth={4}
            style={{ stroke: ink }}
          />
          <Words
            x={cx + r + 8}
            y={y}
            size={font}
            fill={ink}
            halo={haloOf(ink)}
            anchor="start"
          >
            {time}
          </Words>
          {label && (
            <Words
              x={x}
              y={y + font * 1.1}
              size={Math.max(20, font * 0.7)}
              fill={ink}
              halo={haloOf(ink)}
            >
              {label}
            </Words>
          )}
        </>
      );
    }
    case 'arrow':
    case 'line': {
      if (!isNum(item.x2) || !isNum(item.y2)) return null;
      const ink = inkOf(color, BOARD_INK.white);
      const width = [4, 7, 10, 14][num(item.thick, 2) - 1] ?? 7;
      let endX = item.x2 * MAP_W;
      let endY = item.y2 * MAP_H;
      let head = '';
      const length = Math.hypot(endX - x, endY - y);
      if (item.kind === 'arrow' && length > 0) {
        const long = Math.min(length, Math.max(18, width * 3.5));
        const ux = (endX - x) / length;
        const uy = (endY - y) / length;
        const bx = endX - ux * long;
        const by = endY - uy * long;
        const half = long * 0.5;
        head = `M${endX} ${endY}L${bx - uy * half} ${by + ux * half}L${bx + uy * half} ${by - ux * half}Z`;
        // The shaft stops inside the head so its end doesn't poke out.
        endX = bx;
        endY = by;
      }
      const shaft = `M${x} ${y}L${endX} ${endY}`;
      const dash = item.dash ? `${width * 2.5} ${width * 1.8}` : undefined;
      return (
        <>
          {/* Easier to press than the line itself. */}
          <path d={shaft} strokeWidth={36} fill="none" stroke="transparent" />
          <g fill="none" strokeDasharray={dash}>
            <path
              d={shaft}
              strokeWidth={width + 5}
              style={{ stroke: haloOf(ink) }}
            />
            <path d={shaft} strokeWidth={width} style={{ stroke: ink }} />
          </g>
          {head && (
            <>
              <path
                d={head}
                strokeWidth={5}
                strokeLinejoin="round"
                style={{ fill: haloOf(ink), stroke: haloOf(ink) }}
              />
              <path d={head} data-head="" style={{ fill: ink }} />
            </>
          )}
        </>
      );
    }
    case 'circle':
    case 'donut': {
      if (!isNum(item.w) || item.w <= 0) return null;
      const r = (item.w * MAP_W) / 2;
      let d = circlePath(x, y, r);
      if (item.kind === 'donut') {
        if (!isNum(item.inner) || item.inner <= 0 || item.inner >= 1)
          return null;
        d += circlePath(x, y, r * item.inner);
      }
      return (
        <>
          <Area
            d={d}
            ink={inkOf(color, BOARD_INK.red)}
            fill={item.fill !== false}
          />
          <ZoneLabel
            x={x}
            // In the ring itself: the boss often stands in the hole.
            y={item.kind === 'donut' ? y + (r * (1 + item.inner)) / 2 : y}
            label={label}
          />
        </>
      );
    }
    case 'cone': {
      if (!isNum(item.w) || !isNum(item.angle)) return null;
      if (item.w <= 0 || item.angle <= 0) return null;
      const long = item.w * MAP_W;
      const half = (Math.min(item.angle, 360) * Math.PI) / 360;
      const dx = long * Math.sin(half);
      const end = y - long * Math.cos(half);
      const d =
        item.angle >= 360
          ? circlePath(x, y, long)
          : `M${x} ${y}L${x - dx} ${end}A${long} ${long} 0 ${item.angle > 180 ? 1 : 0} 1 ${x + dx} ${end}Z`;
      const way = (rot * Math.PI) / 180;
      return (
        <>
          <g transform={turned}>
            <Area
              d={d}
              ink={inkOf(color, BOARD_INK.red)}
              fill={item.fill !== false}
            />
          </g>
          <ZoneLabel
            x={x + long * 0.6 * Math.sin(way)}
            y={y - long * 0.6 * Math.cos(way)}
            label={label}
          />
        </>
      );
    }
    case 'rect': {
      if (!isNum(item.w) || !isNum(item.h) || item.w <= 0 || item.h <= 0)
        return null;
      const w = item.w * MAP_W;
      const h = item.h * MAP_H;
      return (
        <>
          <g transform={turned}>
            <Area
              d={`M${x - w / 2} ${y - h / 2}h${w}v${h}h${-w}Z`}
              ink={inkOf(color, BOARD_INK.red)}
              fill={item.fill !== false}
            />
          </g>
          <ZoneLabel x={x} y={y} label={label} />
        </>
      );
    }
    case 'cross': {
      if (!isNum(item.w) || item.w <= 0) return null;
      const ink = inkOf(color, BOARD_INK.red);
      const half = (item.w * MAP_W) / 2;
      const width = Math.max(4, half * 0.28);
      const d = `M${x - half} ${y - half}L${x + half} ${y + half}M${x + half} ${y - half}L${x - half} ${y + half}`;
      return (
        <g transform={turned} fill="none" strokeLinecap="round">
          <path d={d} strokeWidth={width + 6} style={{ stroke: haloOf(ink) }} />
          <path d={d} strokeWidth={width} style={{ stroke: ink }} />
        </g>
      );
    }
    default:
      return null;
  }
};

export const Thing = ({
  id,
  item,
  people,
  groups,
  mine,
  dim,
  onPointerDown,
}: {
  id: string;
  item: BoardItem;
  people: BoardPeople;
  groups: Record<string, BoardGroup>;
  mine: boolean;
  dim: boolean;
  onPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
}) => {
  const picture = draw(item, people, groups, mine);
  if (!picture) return null;
  return (
    <g
      data-thing={id}
      data-kind={item.kind}
      data-mine={mine ? '' : undefined}
      opacity={dim ? 0.35 : undefined}
      onPointerDown={onPointerDown}
    >
      <title>{thingName(item, people, groups)}</title>
      {picture}
    </g>
  );
};
