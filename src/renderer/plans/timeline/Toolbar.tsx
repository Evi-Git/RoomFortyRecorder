// [RoomFortyRecorder] Cooldown plans, Timeline view: the toolbar (row detail,
// category chips, zoom, roster, where the boss timeline comes from).
import React from 'react';
import { Minus, Plus, X } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { SPELL_CATEGORY_COLORS } from '../../brand';
import { cn } from '../../components/utils';
import { usePlanEditor } from '../editor';
import { CATEGORY_LABEL, SPELL_CATEGORIES } from '../spells';
import { clock } from '../layout';
import RosterButton from '../roster/RosterButton';
import type { RowMode } from './context';
import { nightLabel, TimeWindow } from './geometry';

const MODES: { key: RowMode; label: string }[] = [
  { key: 'default', label: 'Default' },
  { key: 'condensed', label: 'Condensed' },
  { key: 'assigned', label: 'Assigned' },
];

const seg = (on: boolean) =>
  cn(
    'h-7 rounded-md px-3 text-[13px] font-medium',
    on
      ? 'bg-panel-line text-foreground-lighter'
      : 'text-foreground hover:text-foreground-lighter',
  );

const Toolbar = ({
  mode,
  setMode,
  win,
  full,
  zoomPhase,
  zoomStep,
  zoomFull,
  isFull,
  onlyName,
  clearOnly,
}: {
  mode: RowMode;
  setMode: (m: RowMode) => void;
  win: TimeWindow;
  full: TimeWindow;
  zoomPhase: (a: number, b: number) => void;
  zoomStep: (factor: number) => void;
  zoomFull: () => void;
  isFull: boolean;
  onlyName: string | null;
  clearOnly: () => void;
}) => {
  const {
    timeline,
    plan,
    hiddenCategories,
    setHiddenCategories,
    mayEditAll,
    pickTimelinePull,
  } = usePlanEditor();
  const tl = timeline.timeline;
  const phases = tl ? [...tl.phases].sort((a, b) => a.t - b.t) : [];
  const [menu, setMenu] = React.useState(false);
  const current = plan.timeline?.pullId ?? null;
  return (
    <div className="flex flex-col gap-2" data-testid="tl-toolbar">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Row detail"
          className="flex rounded-lg border border-panel-line bg-panel p-0.5"
        >
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={mode === m.key}
              className={seg(mode === m.key)}
              onClick={() => setMode(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span aria-hidden="true" className="mx-1 h-[22px] w-px bg-panel-line" />
        {SPELL_CATEGORIES.map((c) => {
          const on = !hiddenCategories.has(c);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = new Set(hiddenCategories);
                if (on) next.add(c);
                else next.delete(c);
                setHiddenCategories(next);
              }}
              className={cn(
                'flex h-[30px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium',
                on
                  ? 'border-input bg-panel-raised text-foreground-lighter'
                  : 'border-panel-line text-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-[2px]"
                style={{ background: SPELL_CATEGORY_COLORS[c] }}
              />
              {CATEGORY_LABEL[c]}
            </button>
          );
        })}
        {hiddenCategories.size > 0 && (
          <button
            type="button"
            onClick={() => setHiddenCategories([])}
            className="text-xs text-brand hover:text-brand-soft"
          >
            Show all
          </button>
        )}
        {onlyName && (
          <button
            type="button"
            onClick={clearOnly}
            className="flex h-[30px] items-center gap-1 rounded-full border border-brand px-2.5 text-xs text-foreground-lighter"
          >
            Showing only {onlyName} <X size={12} aria-label="Show everyone" />
          </button>
        )}
        <div className="flex-1" />
        <RosterButton />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-foreground">
        {tl && timeline.pull && (
          <span data-testid="tl-source">
            From the {nightLabel(timeline.pull.night)} {timeline.pull.result} (
            {clock(timeline.pull.duration)})
          </span>
        )}
        {mayEditAll && timeline.pulls.length > 0 && (
          <Popover open={menu} onOpenChange={setMenu}>
            <PopoverTrigger className="text-brand hover:text-brand-soft">
              Change pull
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="flex max-h-72 w-72 flex-col gap-0.5 overflow-y-auto border-panel-line bg-panel-raised p-1"
            >
              <button
                type="button"
                aria-pressed={current === null}
                onClick={() => {
                  pickTimelinePull(null);
                  setMenu(false);
                }}
                className={cn(
                  'rounded px-2 py-1.5 text-left text-[13px] hover:bg-panel-line',
                  current === null ? 'text-brand' : 'text-foreground-lighter',
                )}
              >
                Newest kill
              </button>
              {timeline.pulls.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={current === p.id}
                  onClick={() => {
                    pickTimelinePull(p.id);
                    setMenu(false);
                  }}
                  className={cn(
                    'flex justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-panel-line',
                    current === p.id ? 'text-brand' : 'text-foreground-lighter',
                  )}
                >
                  <span>
                    {nightLabel(p.night)} ·{' '}
                    {p.result === 'kill' ? 'Kill' : 'Wipe'}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {clock(p.duration)}
                  </span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        )}
        <div className="flex-1" />
        <span className="text-xs">Zoom</span>
        <div
          role="group"
          aria-label="Zoom"
          className="flex items-center rounded-lg border border-panel-line bg-walnut p-0.5"
        >
          <button
            type="button"
            aria-pressed={isFull}
            className={seg(isFull)}
            onClick={zoomFull}
          >
            Full fight
          </button>
          {phases.length > 1 &&
            phases.map((p, i) => {
              const end = phases[i + 1]?.t ?? full.b;
              const on =
                !isFull &&
                Math.abs(win.a - p.t) < 0.5 &&
                Math.abs(win.b - end) < 0.5;
              return (
                <button
                  key={p.n}
                  type="button"
                  aria-pressed={on}
                  className={seg(on)}
                  onClick={() => zoomPhase(p.t, end)}
                >
                  P{p.n}
                </button>
              );
            })}
          <button
            type="button"
            aria-label="Zoom out"
            className="grid h-7 w-7 place-items-center rounded-md text-foreground hover:text-foreground-lighter"
            onClick={() => zoomStep(1.5)}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            className="grid h-7 w-7 place-items-center rounded-md text-foreground hover:text-foreground-lighter"
            onClick={() => zoomStep(1 / 1.5)}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Toolbar;
