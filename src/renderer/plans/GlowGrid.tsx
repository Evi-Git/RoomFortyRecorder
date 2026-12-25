// [RoomFortyRecorder] Cooldown plans: whose raid frames glow, as a grid of the
// raid by class color. Click adds a raider to every line, click again removes
// them from every line; dashed = on some of the lines.
import React from 'react';
import { cn } from '../components/utils';
import { getRoster, type RosterPlayer } from './api';
import { usePlanEditor } from './editor';
import { glowCells, toggleGlow, type GlowCell } from './glowModel';
import { classColorOf, tint } from './grid/rowLook';
import { LOOK_LIMITS } from './look';

export type GlowLists = Readonly<Record<string, readonly string[]>>;

export type GlowGridProps = {
  /** Each edited line's names (line id -> `glowUnits`, [] when it has none). */
  lists: GlowLists;
  disabled?: boolean;
  /** Only the lines that change, with their whole new list. */
  onChange: (next: Record<string, string[]>) => void;
};

/** Raiders in the boss's last pulls; none when the server can't say. */
const useSeen = (encounterId: number, difficultyId: number) => {
  const key = `${encounterId}-${difficultyId}`;
  const [seen, setSeen] = React.useState<{
    key: string;
    players: RosterPlayer[];
  }>({ key: '', players: [] });
  React.useEffect(() => {
    let live = true;
    getRoster(encounterId, difficultyId).then((r) => {
      if (live && r.ok) setSeen({ key, players: r.data.players ?? [] });
    });
    return () => {
      live = false;
    };
  }, [encounterId, difficultyId, key]);
  return seen.key === key ? seen.players : [];
};

const Cell = ({
  cell,
  disabled,
  onClick,
}: {
  cell: GlowCell;
  disabled?: boolean;
  onClick: () => void;
}) => {
  const color = cell.class ? classColorOf(cell.class) : undefined;
  const all = cell.on === 'all';
  return (
    <button
      type="button"
      data-glow={cell.name}
      data-on={cell.on}
      aria-pressed={cell.on === 'some' ? 'mixed' : all}
      title={cell.absent ? `${cell.name} (absent)` : cell.name}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-8 min-w-0 flex-col justify-center rounded-md border px-1.5 py-0.5 text-left text-[13px] leading-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
        cell.absent ? 'bg-panel-deep' : 'bg-row-selected',
        cell.on === 'none' && 'border-transparent',
        all && 'border-2 font-semibold text-foreground-lighter',
        cell.on === 'some' && 'border-2 border-dashed',
        !disabled && 'hover:brightness-110',
      )}
      style={{
        // Absent raiders are on a plain surface, where class colors are too faint.
        color: all || cell.absent ? undefined : color,
        borderColor: cell.on === 'none' ? undefined : (color ?? 'currentColor'),
        backgroundImage:
          all && color
            ? `linear-gradient(${tint(color, 28)}, ${tint(color, 28)})`
            : undefined,
      }}
    >
      <span className="truncate">{cell.label}</span>
      {cell.absent && (
        <span className="text-[11px] font-normal text-foreground">Absent</span>
      )}
    </button>
  );
};

const GlowGrid = ({ lists, disabled, onChange }: GlowGridProps) => {
  const { plan, encounterId, difficultyId } = usePlanEditor();
  const seen = useSeen(encounterId, difficultyId);
  const lines = Object.keys(lists).length;
  // How many lines the last click couldn't add to (for these lines).
  const lineKey = Object.keys(lists).join(',');
  const [skipped, setSkipped] = React.useState({ lineKey: '', full: 0 });
  const full = skipped.lineKey === lineKey ? skipped.full : 0;
  const groups = glowCells(plan.rows, seen, lists);

  const click = (cell: GlowCell) => {
    const result = toggleGlow(lists, cell.name, cell.stored);
    setSkipped({ lineKey, full: result.full });
    if (Object.keys(result.next).length) onChange(result.next);
  };

  return (
    <div
      role="group"
      aria-label="Raid frames that glow"
      className="flex flex-col gap-1.5"
    >
      {groups.length === 0 ? (
        <p className="m-0 text-xs text-foreground">
          Add raiders to the plan first.
        </p>
      ) : (
        <>
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.label}>
              <div className="pb-0.5 text-xs text-foreground">{g.label}</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1">
                {g.cells.map((cell) => (
                  <Cell
                    key={cell.name}
                    cell={cell}
                    disabled={disabled}
                    onClick={() => click(cell)}
                  />
                ))}
              </div>
            </div>
          ))}
          <p className="m-0 text-xs text-foreground">
            {lines > 1
              ? `Click to add to all ${lines} lines, again to remove. Dashed = on some of them.`
              : 'Click to add, again to remove.'}
          </p>
        </>
      )}
      {full > 0 && (
        <p role="status" className="m-0 text-xs text-warning">
          {`A line can glow ${LOOK_LIMITS.glowUnits} raiders at most; ${full} ${full === 1 ? 'line is' : 'lines are'} full.`}
        </p>
      )}
    </div>
  );
};

export default GlowGrid;
