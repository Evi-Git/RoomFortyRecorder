// [RoomFortyRecorder] Cooldown plans, Grid view (wave 2b, design D
// BlendGrid.dc.html): raiders down, the boss's casts across, a cooldown is a
// chip in the cell it covers. Place from the spell palette (drag, stamp) or a
// cell's "+", move by dragging, remove with right-click. The pure parts are
// in gridModel.ts.
import React from 'react';
import { Plus } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { MECH_COLORS, SPELL_CATEGORY_COLORS } from '../../brand';
import { hasModalDialog, isTyping, usePlanEditor } from '../editor';
import CastSettings from '../CastSettings';
import { cdSettingsOf } from '../look';
import {
  clock,
  groupedRows,
  itemsOnRow,
  onCooldownIds,
  phaseFieldsFor,
  ROLE_LABEL,
} from '../layout';
import { newId, PLAN_LIMITS, removeCd, PlanCd } from '../model';
import { CATEGORY_LABEL, planSpell } from '../spells';
import { useItems } from '../itemInfo';
import {
  cdName,
  itemAbbr,
  panelLine,
  shownItem,
  shownSpell,
} from '../planItems';
import {
  buildCells,
  buildColumns,
  buildCoverage,
  cellKey,
  GridColumn,
  moveToCellOps,
  organiseOps,
  phaseSpans,
  placeOps,
} from './gridModel';
import { cdText, rowColor, rowSpecText, tint } from './rowLook';
import { BossChip, ChipFace, SpellChip } from './chips';
import Floating, { FloatPlace, placeBelow } from './Floating';
import { pasteNotice, tenth } from '../timeline/geometry';
import RosterButton from '../roster/RosterButton';
import Palette, { paletteSpells } from './Palette';

const NAME_W = 170;
const COL_W = 52;

type Drag =
  | { kind: 'spell'; spellId: number; itemId?: number; rowId: string }
  | { kind: 'cd'; cdId: string }
  | null;

type Open =
  | { kind: 'add'; rowId: string; col: number; place: FloatPlace }
  | { kind: 'settings'; cdId: string; place: FloatPlace }
  | null;

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded border border-b-2 border-panel-line bg-panel-raised px-1.5 font-sans text-xs text-foreground-lighter">
    {children}
  </kbd>
);

const GridView = () => {
  const {
    plan,
    doc,
    timeline: tl,
    mayEditCd,
    mayEditAll,
    selection,
    setSelection,
    clipboard,
    setClipboard,
    active,
    pickTimelinePull,
    reloadTimeline,
    lookSupported,
  } = usePlanEditor();
  const items = useItems(Object.values(plan.cds).map((cd) => cd.itemId));
  const nameOf = (cd: Parameters<typeof cdName>[0]) =>
    cdName(cd, items.get(shownItem(cd)).info?.name);
  // Plans tabs stay mounted while hidden: keys do nothing unless this one shows.
  const activeRef = React.useRef(active);
  React.useEffect(() => {
    activeRef.current = active;
  });
  const [notice, setNotice] = React.useState('');

  const [picked, setPicked] = React.useState<string | null>(null);
  const [stamp, setStamp] = React.useState<{
    rowId: string;
    spellId: number;
    itemId?: number;
  } | null>(null);
  const [drag, setDrag] = React.useState<Drag>(null);
  const [open, setOpen] = React.useState<Open>(null);
  const hover = React.useRef<{ rowId: string; col: number } | null>(null);

  const timeline = tl.timeline;
  const columns = React.useMemo(
    () => (timeline ? buildColumns(timeline, plan) : []),
    [timeline, plan],
  );
  const map = buildCells(plan, columns);
  const coverage = buildCoverage(plan, columns, map);
  const onCd = onCooldownIds(plan);
  const groups = groupedRows(plan);
  const editable = groups
    .flatMap((g) => g.rows)
    .filter((e) => mayEditCd(null, e.id));
  const who = editable.find((e) => e.id === picked) ?? editable[0] ?? null;
  const activeStamp =
    active && stamp && who && stamp.rowId === who.id ? stamp : null;
  const full = Object.keys(plan.cds).length >= PLAN_LIMITS.cds;
  const settingsFor =
    open?.kind === 'settings' ? panelLine(open.cdId, selection, plan) : null;
  const organise = organiseOps(plan);

  const stop = () => setStamp(null);
  const flash = (text: string) => {
    setNotice(text);
    if (text) setTimeout(() => setNotice((n) => (n === text ? '' : n)), 6000);
  };

  // ---- Changes ----------------------------------------------------------------
  const place = (
    rowId: string,
    spellId: number,
    col: number,
    itemId?: number,
  ) => {
    const column = columns[col];
    if (!timeline || !column || full || !mayEditCd(null, rowId)) return;
    const here = map.cells.get(cellKey(rowId, col)) ?? [];
    if (here.some((id) => plan.cds[id]?.spellId === spellId)) return;
    const extra = itemId === undefined ? {} : { itemId };
    doc.send(placeOps(timeline, rowId, spellId, column, newId('c'), extra));
  };
  const moveTo = (cdId: string, rowId: string, col: number) => {
    const cd = plan.cds[cdId];
    const column = columns[col];
    if (!timeline || !cd || !column || !mayEditCd(cd, rowId)) return;
    if (map.column.get(cdId) === col && cd.row === rowId) return;
    doc.send(moveToCellOps(timeline, cd, cdId, rowId, column));
  };
  const remove = (cdId: string) => {
    const cd = plan.cds[cdId];
    if (!cd || !mayEditCd(cd)) return;
    doc.send(removeCd(cdId));
    setSelection([...selection].filter((id) => id !== cdId));
  };

  // ---- Keys: Esc, Ctrl+C / Ctrl+V, arrows on one selected chip -------------------
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!activeRef.current || isTyping(e.target) || hasModalDialog()) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (stamp) setStamp(null);
        if (open) setOpen(null);
        return;
      }
      if (ctrl && key === 'c') {
        const items = [...selection]
          .filter((id) => Object.hasOwn(plan.cds, id))
          .map((id) => plan.cds[id]);
        if (!items.length || window.getSelection()?.toString()) return;
        const first = Math.min(...items.map((cd) => cd.t));
        e.preventDefault();
        setClipboard({
          items: items.map((cd) => ({
            row: cd.row,
            spellId: cd.spellId,
            dt: Math.round((cd.t - first) * 10) / 10,
            settings: cdSettingsOf(cd),
          })),
        });
      } else if (ctrl && key === 'v') {
        const at = hover.current;
        const column = at ? columns[at.col] : undefined;
        if (!clipboard || !at || !column || !timeline) return;
        e.preventDefault();
        const oneRow = new Set(clipboard.items.map((i) => i.row)).size === 1;
        const added: string[] = [];
        let skipped = 0;
        let missing = 0;
        const ops = clipboard.items.flatMap((item) => {
          const rowId = oneRow ? at.rowId : item.row;
          if (!Object.hasOwn(plan.rows, rowId)) {
            missing += 1;
            return [];
          }
          if (
            !mayEditCd(null, rowId) ||
            Object.keys(plan.cds).length + added.length >= PLAN_LIMITS.cds
          ) {
            skipped += 1;
            return [];
          }
          const id = newId('c');
          added.push(id);
          if (item.dt === 0)
            return placeOps(
              timeline,
              rowId,
              item.spellId,
              column,
              id,
              item.settings,
            );
          const t = Math.min(PLAN_LIMITS.maxTime, tenth(column.t + item.dt));
          const cd: PlanCd = {
            ...item.settings,
            row: rowId,
            spellId: item.spellId,
            t,
            ...(phaseFieldsFor(timeline, t) ?? {}),
          };
          return [{ op: 'set' as const, path: ['cds', id], value: cd }];
        });
        if (ops.length) {
          doc.send(ops);
          setSelection(added);
        }
        flash(
          pasteNotice(
            { items: added.map(() => null as never), skipped, missing },
            clipboard.items.length,
          ),
        );
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !ctrl &&
        !open &&
        selection.size === 1
      ) {
        const id = [...selection][0];
        const cd = plan.cds[id];
        const at = map.column.get(id);
        if (!cd || at === undefined || !mayEditCd(cd)) return;
        const next = at + (e.key === 'ArrowLeft' ? -1 : 1);
        if (next < 0 || next >= columns.length) return;
        e.preventDefault();
        moveTo(id, cd.row, next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- States -----------------------------------------------------------------
  if (tl.status === 'loading')
    return <LoadingState label="Loading the boss's casts…" shape="table" />;
  const pinned = plan.timeline.pullId !== null;
  if (tl.status === 'failed')
    return (
      <ErrorState
        error={tl.error ?? ''}
        what={
          pinned
            ? "Couldn't load the timeline of this plan's pull"
            : "Couldn't load the boss's casts"
        }
        onRetry={reloadTimeline}
      />
    );
  if (tl.status === 'none')
    return (
      <EmptyState
        action={
          pinned && mayEditAll ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => pickTimelinePull(null)}
            >
              Use the newest kill
            </Button>
          ) : undefined
        }
      >
        {pinned
          ? "The timeline of the pull this plan is laid on isn't available."
          : `${tl.error ?? 'No kill with a full log yet for this boss'}.`}{' '}
        The grid needs the boss&apos;s casts to lay cooldowns on.
      </EmptyState>
    );
  if (!timeline || !columns.length)
    return (
      <EmptyState>
        This boss has no casts to show. Unhide abilities in the Timeline view.
      </EmptyState>
    );
  if (!groups.length)
    return (
      <EmptyState action={<RosterButton />}>
        No raiders in the plan yet.
        {mayEditAll && ' Add them with Edit roster.'}
      </EmptyState>
    );

  // ---- Cell behaviour -----------------------------------------------------------
  const dropOk = (rowId: string, col: number) => {
    if (!drag) return false;
    if (drag.kind === 'spell') {
      if (drag.rowId !== rowId || full) return false;
      return !(map.cells.get(cellKey(rowId, col)) ?? []).some(
        (id) => plan.cds[id]?.spellId === drag.spellId,
      );
    }
    const cd = plan.cds[drag.cdId];
    return !!cd && mayEditCd(cd, rowId);
  };
  const stampOk = (rowId: string, col: number) =>
    !!activeStamp &&
    activeStamp.rowId === rowId &&
    !full &&
    !(map.cells.get(cellKey(rowId, col)) ?? []).some(
      (id) => plan.cds[id]?.spellId === activeStamp.spellId,
    );

  const openAdd = (
    e: React.MouseEvent<HTMLElement>,
    rowId: string,
    col: number,
  ) => {
    setOpen({
      kind: 'add',
      rowId,
      col,
      place: placeBelow(e.currentTarget.getBoundingClientRect(), 260),
    });
  };

  const columnTitle = (c: GridColumn) =>
    `${c.name}, ${clock(c.t)}${timeline.phases.length > 1 ? `, phase ${c.ph} +${clock(c.pt)}` : ''}`;
  const cols = `${NAME_W}px repeat(${columns.length}, minmax(${COL_W}px, 1fr))`;
  const minWidth = NAME_W + columns.length * COL_W;
  const spans = phaseSpans(timeline, columns);
  const sticky = 'sticky left-0 z-10 bg-panel';
  const headBg = 'bg-panel-deep';
  const canEditAny = editable.length > 0;
  const addRow = open?.kind === 'add' ? plan.rows[open.rowId] : undefined;

  return (
    <div className="flex shrink-0 items-stretch">
      {canEditAny && (
        <Palette
          raiders={editable}
          who={who}
          onPick={(id) => {
            setPicked(id);
            setStamp(null);
          }}
          stamp={activeStamp}
          withItems={lookSupported}
          onStamp={(spellId, itemId) =>
            who &&
            setStamp(
              activeStamp?.spellId === spellId && activeStamp.itemId === itemId
                ? null
                : { rowId: who.id, spellId, itemId },
            )
          }
          onDragSpell={(spellId, itemId) =>
            who && setDrag({ kind: 'spell', spellId, itemId, rowId: who.id })
          }
          onDragEnd={() => setDrag(null)}
          cds={plan}
          onOrganise={() => doc.send(organise)}
          canOrganise={organise.length > 0}
          mayOrganise={mayEditAll}
        />
      )}
      <section
        aria-label="Cooldown grid"
        className="flex min-w-0 flex-1 flex-col gap-3 px-4 py-3.5"
      >
        {mayEditAll && (
          <div className="flex justify-end">
            <RosterButton />
          </div>
        )}
        {activeStamp && who && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2.5 rounded-lg border border-brand bg-brand/10 px-3 py-2"
          >
            <span
              className="grid h-[22px] w-[22px] place-items-center rounded-[5px] text-primary-foreground"
              style={{ background: rowColor(who.row) }}
            >
              <ChipFace
                spellId={activeStamp.spellId}
                itemId={activeStamp.itemId}
                abbr={
                  activeStamp.itemId === undefined
                    ? (planSpell(activeStamp.spellId)?.abbr ?? '?')
                    : itemAbbr(nameOf(activeStamp))
                }
              />
            </span>
            <span className="font-medium">
              Stamping {nameOf(activeStamp)} for {who.row.name}
            </span>
            <span className="text-[13px] text-foreground">
              Click cells in {who.row.name}&apos;s row · <Kbd>Esc</Kbd> or
              right-click stops
            </span>
            <div className="flex-1" />
            <button
              type="button"
              onClick={stop}
              className="h-7 rounded-md border border-brand bg-transparent px-2.5 text-xs text-foreground-lighter"
            >
              Stop
            </button>
          </div>
        )}

        <div className="surface-card shrink-0 overflow-x-auto">
          <div
            role="table"
            aria-label="Cooldown grid"
            style={{ minWidth }}
            onMouseLeave={() => {
              hover.current = null;
            }}
            onContextMenu={(e) => {
              if (activeStamp) {
                e.preventDefault();
                stop();
              }
            }}
          >
            {spans.length > 0 && (
              <div
                role="row"
                className={cn('grid', headBg)}
                style={{ gridTemplateColumns: cols }}
              >
                <span
                  role="columnheader"
                  className={cn(
                    sticky,
                    headBg,
                    'px-3 py-1.5 text-xs text-foreground',
                  )}
                >
                  Phase
                </span>
                {spans.map((s) => (
                  <span
                    key={s.ph}
                    role="columnheader"
                    className="border-l-2 border-brand bg-panel-raised px-2 py-1.5 text-xs"
                    style={{ gridColumn: `${s.from + 2} / span ${s.span}` }}
                  >
                    {s.label}
                  </span>
                ))}
              </div>
            )}
            <div
              role="row"
              className={cn('grid border-b border-panel-line', headBg)}
              style={{ gridTemplateColumns: cols }}
            >
              <span
                role="columnheader"
                className={cn(
                  sticky,
                  headBg,
                  'self-end px-3 py-1.5 text-xs text-foreground',
                )}
              >
                Boss
              </span>
              {columns.map((c) => (
                <span
                  key={c.key}
                  role="columnheader"
                  title={columnTitle(c)}
                  aria-label={columnTitle(c)}
                  className="flex flex-col items-center gap-[3px] border-l border-panel-line pb-2 pt-1.5"
                >
                  <BossChip spellId={c.spellId} kind={c.kind} name={c.name} />
                  <span className="text-xs tabular-nums text-foreground">
                    {clock(c.t)}
                  </span>
                </span>
              ))}
            </div>

            {groups.map((g) => (
              <React.Fragment key={g.group}>
                <div role="row" className="border-t border-panel-line bg-panel">
                  <span className="sticky left-0 inline-block px-3 pb-1 pt-2 font-display text-[15px] font-bold">
                    {ROLE_LABEL[g.group]}
                  </span>
                </div>
                {g.rows.map(({ id: rowId, row }) => {
                  const color = rowColor(row);
                  const mine = mayEditCd(null, rowId);
                  const isWho = who?.id === rowId && canEditAny;
                  const rowTint = tint(color, 10);
                  return (
                    <div
                      key={rowId}
                      role="row"
                      className="grid border-t border-panel-line"
                      style={{
                        gridTemplateColumns: cols,
                        background: isWho ? tint(color, 7) : undefined,
                      }}
                    >
                      <span
                        role="rowheader"
                        className={cn(
                          sticky,
                          'flex flex-col justify-center px-3 py-1 leading-4',
                        )}
                        style={{
                          backgroundImage: `linear-gradient(${rowTint}, ${rowTint})`,
                          boxShadow: `inset 4px 0 0 ${row.inactive ? tint(color, 40) : color}`,
                        }}
                      >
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
                          {row.inactive ? 'Absent' : rowSpecText(row)}
                        </span>
                      </span>
                      {columns.map((c, col) => {
                        const ids = map.cells.get(cellKey(rowId, col)) ?? [];
                        const canDrop = dropOk(rowId, col);
                        const canStamp = stampOk(rowId, col);
                        const dimmed =
                          (activeStamp && activeStamp.rowId !== rowId) ||
                          (drag && !canDrop);
                        return (
                          <div
                            key={c.key}
                            role="cell"
                            data-cell={`${rowId}:${col}`}
                            className={cn(
                              'group relative flex min-h-[44px] flex-wrap content-center justify-center gap-[3px] border-l border-panel-line p-[3px]',
                              (canDrop || canStamp) && 'bg-brand/10',
                              canStamp && 'cursor-copy',
                              dimmed && 'bg-panel-deep',
                            )}
                            onMouseEnter={() => {
                              hover.current = { rowId, col };
                            }}
                            onClick={() => {
                              if (canStamp && activeStamp)
                                place(
                                  rowId,
                                  activeStamp.spellId,
                                  col,
                                  activeStamp.itemId,
                                );
                            }}
                            onDragOver={(e) => {
                              if (!canDrop) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect =
                                drag?.kind === 'spell' ? 'copy' : 'move';
                            }}
                            onDrop={(e) => {
                              if (!canDrop || !drag) return;
                              e.preventDefault();
                              if (drag.kind === 'spell')
                                place(rowId, drag.spellId, col, drag.itemId);
                              else moveTo(drag.cdId, rowId, col);
                              setDrag(null);
                            }}
                          >
                            {ids.map((cdId) => {
                              const cd = plan.cds[cdId];
                              const spell = planSpell(shownSpell(cd));
                              const itemId = shownItem(cd);
                              const name = nameOf(cd);
                              const late = onCd.has(cdId);
                              const may = mayEditCd(cd);
                              const label = `${name} for ${row.name} at ${clock(cd.t)}${late ? ', still on cooldown' : ''}`;
                              return (
                                <SpellChip
                                  key={cdId}
                                  spellId={shownSpell(cd)}
                                  itemId={itemId}
                                  abbr={
                                    itemId === undefined
                                      ? (spell?.abbr ?? '?')
                                      : itemAbbr(name)
                                  }
                                  name={name}
                                  color={color}
                                  selected={selection.has(cdId)}
                                  onCooldown={late}
                                  muted={row.inactive}
                                  data-cd={cdId}
                                  aria-label={label}
                                  title={
                                    spell && itemId === undefined
                                      ? undefined
                                      : label
                                  }
                                  aria-pressed={selection.has(cdId)}
                                  draggable={may && !activeStamp}
                                  onMouseEnter={() => {
                                    hover.current = { rowId, col };
                                  }}
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData('text/plain', cdId);
                                    e.dataTransfer.effectAllowed = 'move';
                                    setDrag({ kind: 'cd', cdId });
                                  }}
                                  onDragEnd={() => setDrag(null)}
                                  onClick={(e) => {
                                    if (activeStamp) return;
                                    e.stopPropagation();
                                    if (e.ctrlKey || e.metaKey || e.shiftKey)
                                      setSelection(
                                        selection.has(cdId)
                                          ? [...selection].filter(
                                              (x) => x !== cdId,
                                            )
                                          : [...selection, cdId],
                                      );
                                    else setSelection([cdId]);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      setOpen({
                                        kind: 'settings',
                                        cdId,
                                        place: placeBelow(
                                          e.currentTarget.getBoundingClientRect(),
                                        ),
                                      });
                                    }
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    if (activeStamp) {
                                      stop();
                                      e.stopPropagation();
                                      return;
                                    }
                                    e.stopPropagation();
                                    if (e.altKey)
                                      setOpen({
                                        kind: 'settings',
                                        cdId,
                                        place: placeBelow(
                                          e.currentTarget.getBoundingClientRect(),
                                        ),
                                      });
                                    else remove(cdId);
                                  }}
                                />
                              );
                            })}
                            {mine && !full && !activeStamp && !drag && (
                              <button
                                type="button"
                                aria-label={`Add a spell for ${row.name} at ${clock(c.t)}`}
                                tabIndex={isWho ? 0 : -1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openAdd(e, rowId, col);
                                }}
                                className={cn(
                                  'grid h-6 w-6 place-items-center rounded-[5px] border border-dashed border-brand bg-panel p-0 text-brand opacity-0 focus-visible:opacity-100 group-hover:opacity-100',
                                  ids.length > 0 &&
                                    'absolute bottom-0 right-0 z-[1] h-4 w-4',
                                )}
                              >
                                <Plus size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </React.Fragment>
            ))}

            <div
              role="row"
              className={cn('grid border-t-2 border-panel-line', headBg)}
              style={{ gridTemplateColumns: cols }}
            >
              <span
                role="rowheader"
                className={cn(
                  sticky,
                  headBg,
                  'flex flex-col justify-center px-3 py-1.5 leading-4',
                )}
              >
                <span className="font-medium">Coverage</span>
                <span className="text-xs text-foreground">
                  healing CDs + raid DR
                </span>
              </span>
              {columns.map((c, i) => {
                const cv = coverage[i];
                const warn = c.kind === 'raid' && cv.count === 0;
                const list = cv.items
                  .map(
                    (it) =>
                      `${plan.rows[it.rowId].name}: ${planSpell(it.spellId)?.name ?? it.spellId}`,
                  )
                  .join('\n');
                const text = cv.count
                  ? `${cv.count} CD${cv.count === 1 ? '' : 's'}`
                  : warn
                    ? 'None'
                    : '·';
                return (
                  <span
                    key={c.key}
                    role="cell"
                    title={
                      list ||
                      (warn ? 'No healing cooldown or raid DR' : undefined)
                    }
                    aria-label={`${c.name} at ${clock(c.t)}: ${cv.count ? list.replace(/\n/g, ', ') : 'no cooldowns'}`}
                    className={cn(
                      'grid place-items-center border-l border-panel-line text-xs font-semibold tabular-nums',
                      warn && 'text-warning',
                      !warn && cv.count >= 2 && 'text-brand',
                      !warn &&
                        cv.count < 2 &&
                        cv.count > 0 &&
                        'text-foreground-lighter',
                      !warn && cv.count === 0 && 'text-foreground',
                    )}
                  >
                    {text}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-foreground">
          {canEditAny && (
            <>
              <span>
                Right-click a placed spell to remove it · <Kbd>Alt</Kbd> +
                right-click for its settings
              </span>
              <span>
                <Kbd>Ctrl</Kbd> <Kbd>C</Kbd> / <Kbd>V</Kbd> copy a spell with
                its settings · <Kbd>←</Kbd> <Kbd>→</Kbd> move the selected one
              </span>
            </>
          )}
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] ring-2 ring-error-text" />
            still on cooldown
          </span>
          <span className="flex items-center gap-1.5">
            {(['raid', 'tank', 'soak', 'debuff', 'move'] as const).map((k) => (
              <span
                key={k}
                className="h-2 w-2 rounded-sm"
                style={{ background: MECH_COLORS[k] }}
              />
            ))}
            boss ability kind (set in the Timeline)
          </span>
        </div>
        {notice && (
          <p className="m-0 text-xs text-foreground-lighter" role="status">
            {notice}
          </p>
        )}
        {full && canEditAny && (
          <p className="m-0 text-xs text-warning" role="status">
            This plan holds the most cooldowns it can ({PLAN_LIMITS.cds}).
            Remove some to add more.
          </p>
        )}
      </section>

      {open?.kind === 'add' && addRow && columns[open.col] && (
        <Floating
          place={open.place}
          label={`Add a spell for ${addRow.name}`}
          className="w-[260px] p-2"
          onClose={() => setOpen(null)}
        >
          <p className="m-0 px-1 pb-1.5 text-xs text-foreground">
            {addRow.name} at {clock(columns[open.col].t)} ·{' '}
            {columns[open.col].name}
          </p>
          <div className="flex flex-col gap-1">
            {[
              ...paletteSpells(
                { id: open.rowId, row: addRow },
                plan,
                lookSupported,
              ).map((s) => ({ ...s, itemId: undefined as number | undefined })),
              ...(lookSupported ? itemsOnRow(plan, open.rowId) : []).map(
                (i) => ({ ...i, spell: planSpell(i.spellId) }),
              ),
            ]
              .filter(
                ({ spellId }) =>
                  !(map.cells.get(cellKey(open.rowId, open.col)) ?? []).some(
                    (id) => plan.cds[id]?.spellId === spellId,
                  ),
              )
              .map(({ spellId, spell, itemId }) => {
                const name = nameOf({ spellId, itemId });
                return (
                  <button
                    key={`${spellId}|${itemId ?? ''}`}
                    type="button"
                    className="flex items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground-lighter hover:bg-panel-raised"
                    onClick={() => {
                      place(open.rowId, spellId, open.col, itemId);
                      setOpen(null);
                    }}
                  >
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-[5px] text-primary-foreground"
                      style={{ background: rowColor(addRow) }}
                    >
                      <ChipFace
                        spellId={spellId}
                        itemId={itemId}
                        abbr={
                          itemId === undefined
                            ? (spell?.abbr ?? '?')
                            : itemAbbr(name)
                        }
                        name={name}
                      />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col leading-4">
                      <span className="truncate text-[13px]">{name}</span>
                      {itemId !== undefined && (
                        <span className="text-xs text-foreground">Item</span>
                      )}
                      {spell && itemId === undefined && (
                        <span className="text-xs text-foreground">
                          {CATEGORY_LABEL[spell.category]} · {cdText(spell.cd)}
                        </span>
                      )}
                    </span>
                    {spell && (
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-sm"
                        style={{
                          background: SPELL_CATEGORY_COLORS[spell.category],
                        }}
                      />
                    )}
                  </button>
                );
              })}
          </div>
        </Floating>
      )}
      {open?.kind === 'settings' && settingsFor && (
        <Floating
          place={open.place}
          label="Cooldown settings"
          className="w-[320px]"
          onClose={() => setOpen(null)}
        >
          <CastSettings
            cdId={settingsFor}
            variant="popover"
            onClose={() => setOpen(null)}
          />
        </Floating>
      )}
    </div>
  );
};

export default GridView;
