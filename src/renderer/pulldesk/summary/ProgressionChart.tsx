import { nightLabel, shortNight } from 'renderer/clock';
import { bossPercent } from '../../format';
import { bestSoFar } from './format';
import React from 'react';
import { BRAND } from 'renderer/brand';
import type { Progression } from './types';

export const KILL_COLOR = '#4ade80';
export const PULL_COLOR = 'hsl(30 8% 55%)';
// A watched guild's line. Validated against the brass on the dark surface
// (CVD ΔE 26, normal-vision ΔE 29).
export const COMPARE_COLOR = '#3987e5';

export type CompareSeries = {
  name: string;
  series: { n: number; percent: number; kill: boolean; night: string }[];
};

/**
 * Boss health at the end of every pull (dots), with the best so far (brass
 * step line). Thin hairlines split nights; a crown marks the first kill.
 * Hover anywhere to snap to the nearest pull; click to open it.
 */
export const ProgressionChart = ({
  data,
  onOpenPull,
  compare,
}: {
  data: Progression;
  onOpenPull: (id: string) => void;
  compare?: CompareSeries | null;
}) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(800);
  const [hover, setHover] = React.useState<number | null>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(320, Math.floor(entry.contentRect.width))),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const height = 260;
  const pad = { left: 40, right: 16, top: 26, bottom: 24 };
  const series = data.series.filter((p) => p.percent !== null || p.kill);
  const count = Math.max(series.length, compare?.series.length ?? 0, 2);
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (i / (count - 1)) * plotW;
  const y = (v: number) =>
    pad.top + (1 - Math.min(100, Math.max(0, v)) / 100) * plotH;

  // Best so far after each pull, drawn as a step line.
  const steps = (best: number[]) =>
    best
      .flatMap((b, i) =>
        i > 0 && b < best[i - 1]
          ? [`${x(i)},${y(best[i - 1])}`, `${x(i)},${y(b)}`]
          : [`${x(i)},${y(b)}`],
      )
      .join(' ');
  const bestAt = bestSoFar(series);
  const bestPoints = steps(bestAt);
  const compareBest = compare ? bestSoFar(compare.series) : [];
  const compareKill = compare?.series.findIndex((p) => p.kill) ?? -1;

  // Night boundaries.
  const nightStarts = series
    .map((p, i) => ({ night: p.night, i }))
    .filter((p, idx, all) => idx === 0 || all[idx - 1].night !== p.night);

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((px - pad.left) / plotW) * (count - 1));
    setHover(Math.min(count - 1, Math.max(0, i)));
  };

  const hovered = hover !== null ? (series[hover] ?? null) : null;
  const tipLeft = hover !== null ? (x(hover) / width) * 100 : 0;

  return (
    <div ref={ref} className="relative w-full">
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Boss health at the end of each pull on ${data.encounterName}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={() =>
          hovered && hovered.source !== 'wcl' && onOpenPull(hovered.id)
        }
        className="cursor-pointer select-none"
      >
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(v)}
              y2={y(v)}
              stroke="currentColor"
              strokeOpacity={0.12}
            />
            <text
              x={pad.left - 6}
              y={y(v) + 4}
              textAnchor="end"
              fontSize={11}
              className="fill-foreground"
            >
              {v}%
            </text>
          </g>
        ))}

        {nightStarts.map(({ night, i }, idx) => (
          <g key={night}>
            {idx > 0 && (
              <line
                x1={(x(i) + x(i - 1)) / 2}
                x2={(x(i) + x(i - 1)) / 2}
                y1={pad.top - 14}
                y2={height - pad.bottom}
                stroke="currentColor"
                strokeOpacity={0.2}
              />
            )}
            <text
              x={idx > 0 ? (x(i) + x(i - 1)) / 2 + 4 : pad.left}
              y={pad.top - 8}
              fontSize={11}
              className="fill-foreground"
            >
              {shortNight(night)}
            </text>
          </g>
        ))}

        {compare && compareBest.length > 0 && (
          <g>
            <polyline
              points={steps(compareBest)}
              fill="none"
              stroke={COMPARE_COLOR}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {compareKill >= 0 && (
              <>
                <circle
                  cx={x(compareKill)}
                  cy={y(0)}
                  r={6}
                  fill={COMPARE_COLOR}
                  stroke="hsl(var(--background-higher))"
                  strokeWidth={2}
                />
                <text
                  x={x(compareKill)}
                  y={y(0) - 12}
                  textAnchor={compareKill > count * 0.8 ? 'end' : 'middle'}
                  fontSize={11}
                  className="fill-foreground-lighter"
                >
                  {compare.name} kill · pull {compareKill + 1}
                </text>
              </>
            )}
          </g>
        )}

        <polyline
          points={bestPoints}
          fill="none"
          stroke={BRAND}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {series.map((p, i) =>
          p.kill ? null : (
            <circle
              key={p.id}
              cx={x(i)}
              cy={y(p.percent ?? 100)}
              r={series.length > 150 ? 2.5 : 4}
              fill={PULL_COLOR}
              stroke="hsl(var(--background-higher))"
              strokeWidth={series.length > 150 ? 1 : 2}
            />
          ),
        )}

        {series.map((p, i) =>
          p.kill ? (
            <g key={p.id}>
              <circle
                cx={x(i)}
                cy={y(0)}
                r={6}
                fill={KILL_COLOR}
                stroke="hsl(var(--background-higher))"
                strokeWidth={2}
              />
              {data.firstKill?.pull === p.n && (
                <text
                  x={i > series.length * 0.8 ? x(i) + 6 : x(i)}
                  y={height - 6}
                  textAnchor={i > series.length * 0.8 ? 'end' : 'middle'}
                  fontSize={11}
                  className="fill-foreground-lighter"
                >
                  First kill · pull {p.n}
                </text>
              )}
            </g>
          ) : null,
        )}

        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={pad.top}
            y2={height - pad.bottom}
            stroke="currentColor"
            strokeOpacity={0.35}
          />
        )}

        {!(data.firstKill && data.firstKill.pull > series.length * 0.8) && (
          <text
            x={width - pad.right}
            y={height - 6}
            textAnchor="end"
            fontSize={11}
            className="fill-foreground"
          >
            Pull {count}
          </text>
        )}
        <text
          x={pad.left}
          y={height - 6}
          fontSize={11}
          className="fill-foreground"
        >
          Pull 1
        </text>
      </svg>

      {hover !== null && (hovered || compare) && (
        <div
          className="pointer-events-none absolute top-6 z-10 rounded-md border border-panel-line bg-panel-deep px-2 py-1.5 text-xs shadow-lg whitespace-nowrap"
          style={{
            left: `${tipLeft}%`,
            transform:
              tipLeft > 70
                ? 'translateX(calc(-100% - 8px))'
                : 'translateX(8px)',
          }}
        >
          {hovered ? (
            <>
              <div className="font-semibold text-sm text-foreground-lighter">
                {hovered.kill ? 'Kill' : bossPercent(hovered.percent)}
              </div>
              <div className="text-foreground">
                Pull {hovered.n} · {nightLabel(hovered.night)}
              </div>
            </>
          ) : (
            <div className="text-foreground">Pull {hover + 1}</div>
          )}
          {hover < bestAt.length && (
            <div className="flex items-center gap-x-1.5 text-foreground mt-0.5">
              <span
                className="inline-block w-3 h-[2px]"
                style={{ background: BRAND }}
              />
              <span className="text-foreground-lighter">
                {bossPercent(bestAt[hover])}
              </span>
              {compare ? 'Room Forty best' : 'best so far'}
            </div>
          )}
          {compare && hover < compareBest.length && (
            <div className="flex items-center gap-x-1.5 text-foreground mt-0.5">
              <span
                className="inline-block w-3 h-[2px]"
                style={{ background: COMPARE_COLOR }}
              />
              <span className="text-foreground-lighter">
                {compareBest[hover] === 0
                  ? 'Killed'
                  : bossPercent(compareBest[hover])}
              </span>
              {compare.name} best
            </div>
          )}
          {hovered && (
            <div className="text-foreground mt-0.5">
              {hovered.source === 'wcl'
                ? 'From Warcraft Logs'
                : 'Click to open'}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-x-4 text-xs text-foreground mt-1">
        <span className="flex items-center gap-x-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-full"
            style={{ background: PULL_COLOR }}
          />
          Boss health when the pull ended
        </span>
        <span className="flex items-center gap-x-1.5">
          <span
            className="inline-block w-4 h-[2px]"
            style={{ background: BRAND }}
          />
          {compare ? 'Room Forty best so far' : 'Best so far'}
        </span>
        {compare && (
          <span className="flex items-center gap-x-1.5">
            <span
              className="inline-block w-4 h-[2px]"
              style={{ background: COMPARE_COLOR }}
            />
            {compare.name} best so far
          </span>
        )}
        <span className="flex items-center gap-x-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-full"
            style={{ background: KILL_COLOR }}
          />
          Kill
        </span>
      </div>
    </div>
  );
};
