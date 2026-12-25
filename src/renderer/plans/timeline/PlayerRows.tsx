// [RoomFortyRecorder] Cooldown plans, Timeline view: players grouped Tanks /
// Healers / DPS, a class strip each, then one sunken sub-row per spell with
// its casts (active bar, recharge bar, icon chip).
import React from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { getWoWClassColor } from '../../rendererutils';
import type { WoWCharacterClassType } from 'main/constants';
import { cn } from '../../components/utils';
import { SPELL_CATEGORY_COLORS } from '../../brand';
import { usePlanEditor } from '../editor';
import {
  castWindows,
  clock,
  groupedRows,
  itemOnLane,
  ROLE_LABEL,
  RoleGroup,
  RowEntry,
  specIdOf,
  spellsOnRow,
} from '../layout';
import { planSpell } from '../spells';
import ItemPicker from '../ItemPicker';
import { useItems } from '../itemInfo';
import { cdName, itemAbbr, shownItem, shownSpell } from '../planItems';
import ChipIcon from './ChipIcon';
import {
  rowClass,
  rowSpecLabel,
  spanPct,
  pct,
  subRowsFor,
  DEFAULT_CATEGORIES,
  withAlpha,
  inWindow,
  phaseLabel,
} from './geometry';
import { useTl } from './context';
import { NAME_COL } from './TimeHeader';

const classHex = (token: string) =>
  getWoWClassColor((token || 'UNKNOWN') as WoWCharacterClassType);

type SubRowProps = {
  rowId: string;
  rowName: string;
  spellId: number;
  /** The item this lane is about. */
  itemId?: number;
  color: string;
  height: number;
  editable: boolean;
  faded?: boolean;
};

const SubRow = ({
  rowId,
  rowName,
  spellId,
  itemId,
  color,
  height,
  editable,
  faded,
}: SubRowProps) => {
  const {
    win,
    timeline,
    panelCd,
    rowPointerDown,
    rowClick,
    chipPointerDown,
    chipClick,
    chipDoubleClick,
    chipContext,
    mode,
  } = useTl();
  const { plan, selection } = usePlanEditor();
  const spell = planSpell(spellId);
  const items = useItems([
    itemId,
    ...Object.values(plan.cds).map((cd) => cd.itemId),
  ]);
  const nameOf = (cd: Parameters<typeof cdName>[0]) =>
    cdName(cd, items.get(shownItem(cd)).info?.name);
  const name = nameOf({ spellId, itemId });
  const windows = castWindows(plan, rowId, spellId);
  const chip = height >= 30 ? 22 : 18;
  return (
    <div
      className="grid border-t border-panel-line bg-row-sub"
      style={{ gridTemplateColumns: `${NAME_COL}px minmax(0,1fr)`, height }}
      data-testid="tl-subrow"
      data-spell={spellId}
    >
      <div className="sticky left-0 z-10 flex min-w-0 items-center gap-1.5 bg-row-sub pl-[22px] pr-2">
        {itemId === undefined ? (
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-[2px]"
            style={{
              background: SPELL_CATEGORY_COLORS[spell?.category ?? 'utility'],
            }}
          />
        ) : (
          <ChipIcon
            spellId={spellId}
            itemId={itemId}
            size={16}
            mark={itemAbbr(name)}
            className="text-[8px]"
          />
        )}
        <span className="truncate text-xs text-foreground-lighter" title={name}>
          {name}
        </span>
        {itemId === undefined &&
          spell &&
          spell.cd >= 60 &&
          mode !== 'condensed' && (
            <span className="shrink-0 text-xs text-foreground">
              {Math.round(spell.cd / 60)} min
            </span>
          )}
        {itemId !== undefined && mode !== 'condensed' && (
          <span className="shrink-0 text-xs text-foreground">Item</span>
        )}
      </div>
      <div
        data-timecol=""
        data-lane-row={rowId}
        data-lane-spell={spellId}
        aria-label={editable ? `Place ${name} for ${rowName}` : undefined}
        onPointerDown={(e) => rowPointerDown(e, rowId)}
        onClick={(e) => rowClick(e, rowId, spellId, itemId)}
        className={cn(
          'relative',
          editable && 'cursor-copy hover:bg-panel-deep',
        )}
      >
        {windows.map((w) => {
          const cd = plan.cds[w.cdId];
          if (!cd) return null;
          const rech = spanPct(win, w.t, w.readyAt);
          const act = spanPct(
            win,
            w.t,
            w.activeEnd > w.t ? w.activeEnd : w.t + 2,
          );
          const here = inWindow(win, w.t);
          const selected = selection.has(w.cdId);
          const mayMove = editable;
          const castName = nameOf(cd);
          return (
            <React.Fragment key={w.cdId}>
              {rech && (
                <span
                  aria-hidden="true"
                  data-cd-el={w.cdId}
                  className="pointer-events-none absolute"
                  style={{
                    ...rech,
                    top: height / 2 - 7,
                    height: 14,
                    borderRadius: 4,
                    background: withAlpha(color, 0.1),
                    opacity: faded ? 0.55 : undefined,
                  }}
                />
              )}
              {act && (
                <span
                  aria-hidden="true"
                  data-cd-el={w.cdId}
                  className="pointer-events-none absolute"
                  style={{
                    ...act,
                    top: height / 2 - 7,
                    height: 14,
                    borderRadius: 4,
                    background: withAlpha(color, 0.38),
                    opacity: faded ? 0.55 : undefined,
                  }}
                />
              )}
              {here && (
                <button
                  type="button"
                  data-chip=""
                  data-cd-el={w.cdId}
                  data-cd={w.cdId}
                  data-selected={selected ? '1' : undefined}
                  data-oncd={w.onCooldown ? '1' : undefined}
                  aria-label={`${castName} at ${clock(w.t)}${w.onCooldown ? ', still on cooldown' : ''}${cd.note ? `, ${cd.note}` : ''}`}
                  title={
                    w.onCooldown
                      ? `${castName} at ${clock(w.t)}. Still on cooldown: ready at ${clock(w.readyFrom ?? w.t)}`
                      : `${castName} at ${clock(w.t)}${phaseLabel(cd, timeline) ? ` (${phaseLabel(cd, timeline)})` : ''}`
                  }
                  onPointerDown={(e) => chipPointerDown(e, w.cdId)}
                  onClick={(e) => chipClick(e, w.cdId)}
                  onDoubleClick={(e) => chipDoubleClick(e, w.cdId)}
                  onContextMenu={(e) => chipContext(e, w.cdId)}
                  className={cn(
                    'absolute z-[6] flex items-center gap-1 border-0 bg-transparent p-0 text-foreground-lighter',
                    mayMove ? 'cursor-grab' : 'cursor-pointer',
                  )}
                  style={{ left: pct(win, w.t), top: (height - chip) / 2 }}
                >
                  <ChipIcon
                    spellId={shownSpell(cd)}
                    itemId={shownItem(cd)}
                    size={chip}
                    mark={
                      shownItem(cd) === undefined
                        ? planSpell(shownSpell(cd))?.abbr
                        : itemAbbr(castName)
                    }
                    className={cn(
                      faded && 'opacity-[0.55]',
                      selected && 'ring-2 ring-brand',
                      !selected && w.onCooldown && 'ring-2 ring-error-text',
                      panelCd === w.cdId && !selected && 'ring-2 ring-brand',
                    )}
                    style={{ background: color }}
                  />
                  <span
                    className={cn(
                      'rounded-[3px] bg-row-sub px-[3px] text-xs tabular-nums',
                      w.onCooldown && 'text-error-text',
                      !w.onCooldown && faded && 'text-foreground',
                      !w.onCooldown && !faded && 'text-foreground-lighter',
                    )}
                  >
                    {clock(w.t)}
                  </span>
                </button>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

const PlayerCard = ({ entry }: { entry: RowEntry }) => {
  const { mode, onlyRow, setOnlyRow } = useTl();
  const { plan, mayEditCd, hiddenCategories, lookSupported } = usePlanEditor();
  const { id, row } = entry;
  const token = rowClass(row);
  const color = classHex(token);
  const placed = spellsOnRow(plan, id);
  const count = Object.values(plan.cds).filter((c) => c.row === id).length;
  const [showAll, setShowAll] = React.useState(false);
  // Items picked here: an empty lane each until it has a cast, and the item
  // the lane's next click places.
  const [added, setAdded] = React.useState<ReadonlyMap<number, number>>(
    new Map(),
  );
  const all = subRowsFor(placed, token, specIdOf(row), hiddenCategories);
  const basic =
    mode === 'default' && !showAll
      ? all.filter(
          (s) =>
            placed.includes(s.spellId) || DEFAULT_CATEGORIES.has(s.category),
        )
      : all;
  const more = mode === 'default' ? all.length - basic.length : 0;
  const subs = basic.filter(
    (s) => mode !== 'assigned' || placed.includes(s.spellId),
  );
  const height = mode === 'condensed' ? 24 : 32;
  const editable = mayEditCd(null, id);
  const lanes = [
    ...subs.map((s) => s.spellId),
    ...[...added.keys()].filter(
      (spellId) => !subs.some((s) => s.spellId === spellId),
    ),
  ];
  const addItems = editable && lookSupported;
  const toggles = more > 0 || (showAll && mode === 'default');
  const only = onlyRow === id;
  return (
    <div
      data-testid="tl-player"
      data-row={id}
      className="overflow-clip rounded-lg ring-1 ring-panel-line"
    >
      <div
        className="grid min-h-[34px] items-center"
        style={{
          gridTemplateColumns: `${NAME_COL}px minmax(0,1fr)`,
          background: withAlpha(color, row.inactive ? 0.04 : 0.1),
          boxShadow: `inset 4px 0 0 ${row.inactive ? withAlpha(color, 0.5) : color}`,
        }}
      >
        <button
          type="button"
          aria-pressed={only}
          title={only ? 'Show everyone again' : `Show only ${row.name}`}
          onClick={() => setOnlyRow(only ? null : id)}
          className="flex min-w-0 items-center gap-2 py-1 pl-3 text-left"
        >
          <span className="flex min-w-0 flex-col leading-4">
            <span
              className={cn(
                'truncate font-semibold',
                row.inactive && 'text-foreground',
              )}
              style={row.inactive ? undefined : { color }}
            >
              {row.name}
            </span>
            <span className="truncate text-xs text-foreground">
              {rowSpecLabel(row)}
            </span>
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-2 py-1 pr-2.5 text-xs text-foreground">
          <span>{count} placed</span>
          {row.inactive && (
            <span className="rounded border border-input bg-panel-raised px-1.5 text-foreground-lighter">
              Absent · not in the note
            </span>
          )}
        </div>
      </div>
      {lanes.map((spellId) => (
        <SubRow
          key={spellId}
          rowId={id}
          rowName={row.name}
          spellId={spellId}
          itemId={added.get(spellId) ?? itemOnLane(plan, id, spellId)}
          color={color}
          height={height}
          editable={editable}
          faded={row.inactive}
        />
      ))}
      {(toggles || addItems) && (
        <div className="flex h-6 w-full items-center gap-4 border-t border-panel-line bg-row-sub pl-[22px] text-xs">
          {toggles && (
            <button
              type="button"
              data-testid="tl-more"
              onClick={() => setShowAll(!showAll)}
              className="sticky left-[22px] h-full border-0 bg-transparent p-0 text-foreground hover:text-foreground-lighter"
            >
              {showAll ? 'Show fewer' : `+${more} more`}
            </button>
          )}
          {addItems && (
            <ItemPicker
              onPick={({ itemId, spellId }) =>
                setAdded((was) => new Map(was).set(spellId, itemId))
              }
            >
              <button
                type="button"
                aria-label={`Add an item for ${row.name}`}
                className="flex h-full items-center gap-1 border-0 bg-transparent p-0 text-foreground hover:text-foreground-lighter"
              >
                <Plus size={12} aria-hidden="true" />
                Add an item
              </button>
            </ItemPicker>
          )}
        </div>
      )}
    </div>
  );
};

const PlayerRows = () => {
  const { onlyRow } = useTl();
  const { plan } = usePlanEditor();
  const [closed, setClosed] = React.useState<ReadonlySet<RoleGroup>>(new Set());
  const groups = groupedRows(plan);
  return (
    <div className="flex flex-col gap-3" data-testid="tl-players">
      {groups.map((g) => {
        const rows = onlyRow ? g.rows.filter((r) => r.id === onlyRow) : g.rows;
        if (!rows.length) return null;
        const open = !closed.has(g.group);
        return (
          <section key={g.group} aria-label={ROLE_LABEL[g.group]}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                const next = new Set(closed);
                if (open) next.add(g.group);
                else next.delete(g.group);
                setClosed(next);
              }}
              className="sticky left-0 mb-1.5 flex items-center gap-2 py-1 text-foreground-lighter"
            >
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span className="font-display text-lg font-bold">
                {ROLE_LABEL[g.group]}
              </span>
              <span className="text-xs text-foreground">{rows.length}</span>
            </button>
            {open && (
              <div className="flex flex-col gap-1.5">
                {rows.map((r) => (
                  <PlayerCard key={r.id} entry={r} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};

export default PlayerRows;
