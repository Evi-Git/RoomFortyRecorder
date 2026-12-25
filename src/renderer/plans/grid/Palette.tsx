// [RoomFortyRecorder] Cooldown plans, Grid: the spell palette (design D's left
// panel). Pick a raider, then drag one of their spells into a cell, or click
// it to stamp it into several cells. Items (potions, healthstone, gear) have
// their own group, with a picker to add one.
import React from 'react';
import { cn } from '../../components/utils';
import { Button } from '../../components/Button/Button';
import { SPELL_CATEGORY_COLORS } from '../../brand';
import { spellsFor, planSpell, CATEGORY_LABEL, PlanSpell } from '../spells';
import { specIdOf, spellsOnRow, itemsOnRow, RowEntry } from '../layout';
import ItemPicker from '../ItemPicker';
import { useItems } from '../itemInfo';
import { cdName, itemAbbr } from '../planItems';
import { classTokenOf, cdText, rowColor, rowSpecText } from './rowLook';
import { ChipFace } from './chips';

export type PaletteItem = { spellId: number; itemId: number };

/**
 * The spells to offer for a raider: their class's, plus any already on their
 * row. `itemsApart`: a spell the row only has as an item is left to Items.
 */
export const paletteSpells = (
  entry: RowEntry,
  cds: Parameters<typeof spellsOnRow>[0],
  itemsApart = false,
): { spellId: number; spell: PlanSpell | null }[] => {
  const list = spellsFor(classTokenOf(entry.row), specIdOf(entry.row)).map(
    (s) => ({ spellId: s.spellId, spell: s as PlanSpell | null }),
  );
  const plain = new Set(
    Object.values(cds.cds)
      .filter((cd) => cd.row === entry.id && cd.itemId === undefined)
      .map((cd) => cd.spellId),
  );
  spellsOnRow(cds, entry.id).forEach((id) => {
    if (itemsApart && !plain.has(id)) return;
    if (!list.some((x) => x.spellId === id))
      list.push({ spellId: id, spell: planSpell(id) });
  });
  return list;
};

/** One thing to drag or stamp. */
const PaletteButton = ({
  spellId,
  itemId,
  abbr,
  name,
  sub,
  dot,
  color,
  on,
  onStamp,
  onDragSpell,
  onDragEnd,
}: {
  spellId: number;
  itemId?: number;
  abbr: string;
  name: string;
  sub: string;
  dot?: string;
  color: string;
  on: boolean;
  onStamp: (spellId: number, itemId?: number) => void;
  onDragSpell: (spellId: number, itemId?: number) => void;
  onDragEnd: () => void;
}) => (
  <button
    type="button"
    draggable
    aria-pressed={on}
    onClick={() => onStamp(spellId, itemId)}
    onDragStart={(e) => {
      e.dataTransfer.setData('text/plain', String(spellId));
      e.dataTransfer.effectAllowed = 'copy';
      onDragSpell(spellId, itemId);
    }}
    onDragEnd={onDragEnd}
    className={cn(
      'flex min-h-10 items-center gap-2.5 rounded-lg border py-0 pl-1.5 pr-2.5 text-left text-foreground-lighter',
      on
        ? 'border-brand bg-brand/10'
        : 'border-panel-line bg-panel-raised hover:border-foreground',
    )}
  >
    <span
      className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-md text-primary-foreground"
      style={{ background: color }}
    >
      <ChipFace spellId={spellId} itemId={itemId} abbr={abbr} name={name} />
    </span>
    <span className="flex min-w-0 flex-1 flex-col leading-4">
      <span className="truncate text-[13px]" title={name}>
        {name}
      </span>
      <span className="text-xs text-foreground">{sub}</span>
    </span>
    {dot && (
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-sm"
        style={{ background: dot }}
      />
    )}
  </button>
);

const Palette = ({
  raiders,
  who,
  onPick,
  stamp,
  onStamp,
  onDragSpell,
  onDragEnd,
  cds,
  onOrganise,
  canOrganise,
  mayOrganise,
  withItems,
}: {
  raiders: RowEntry[];
  who: RowEntry | null;
  onPick: (rowId: string) => void;
  stamp: { spellId: number; itemId?: number } | null;
  onStamp: (spellId: number, itemId?: number) => void;
  onDragSpell: (spellId: number, itemId?: number) => void;
  onDragEnd: () => void;
  cds: Parameters<typeof spellsOnRow>[0];
  onOrganise: () => void;
  canOrganise: boolean;
  mayOrganise: boolean;
  /** The server takes items (`lookSupported`). */
  withItems: boolean;
}) => {
  const color = who ? rowColor(who.row) : '';
  const spells = who ? paletteSpells(who, cds, withItems) : [];
  // Items picked for a raider that may not be placed yet.
  const [added, setAdded] = React.useState<
    Readonly<Record<string, PaletteItem[]>>
  >({});
  const own: PaletteItem[] =
    who && withItems
      ? [...itemsOnRow(cds, who.id), ...(added[who.id] ?? [])].filter(
          (a, i, all) => all.findIndex((b) => b.itemId === a.itemId) === i,
        )
      : [];
  const items = useItems(own.map((i) => i.itemId));
  return (
    <aside
      aria-label="Spells to place"
      className="flex w-[240px] shrink-0 flex-col gap-3 border-r border-panel-line bg-panel px-4 py-4"
    >
      <h2 className="m-0 font-display text-lg font-bold">Spells</h2>
      <p className="m-0 text-[13px] text-foreground">
        Pick a raider, then drag a spell into a cell, or click it to stamp it
        into several.
      </p>
      <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
        {raiders.map((r) => {
          const c = rowColor(r.row);
          const on = who?.id === r.id;
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(r.id)}
              className={cn(
                'flex h-8 shrink-0 items-center gap-2 rounded-md border-0 px-2 text-left',
                on ? 'bg-panel-raised' : 'bg-transparent hover:bg-panel-raised',
              )}
              style={{ boxShadow: on ? `inset 3px 0 0 ${c}` : undefined }}
            >
              <span className="font-medium" style={{ color: c }}>
                {r.row.name}
              </span>
              <span className="flex-1 truncate text-xs text-foreground">
                {r.row.inactive ? 'Absent' : rowSpecText(r.row)}
              </span>
            </button>
          );
        })}
      </div>
      {who && (
        <>
          <h3 className="m-0 mt-1.5 text-[13px] font-medium text-foreground">
            {who.row.name}&apos;s spells
          </h3>
          <div className="flex flex-col gap-1.5">
            {spells.length === 0 && (
              <p className="m-0 text-[13px] text-foreground">
                No spells known for this class yet.
              </p>
            )}
            {spells.map(({ spellId, spell }) => (
              <PaletteButton
                key={spellId}
                spellId={spellId}
                abbr={spell?.abbr ?? '?'}
                name={spell?.name ?? `Spell ${spellId}`}
                sub={
                  spell
                    ? `${CATEGORY_LABEL[spell.category]} · ${cdText(spell.cd)}`
                    : 'Not in the catalog'
                }
                dot={
                  spell
                    ? (SPELL_CATEGORY_COLORS[spell.category] ?? undefined)
                    : undefined
                }
                color={color}
                on={stamp?.spellId === spellId && stamp.itemId === undefined}
                onStamp={onStamp}
                onDragSpell={onDragSpell}
                onDragEnd={onDragEnd}
              />
            ))}
          </div>
        </>
      )}
      {who && withItems && (
        <div role="group" aria-label="Items" className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[13px] font-medium text-foreground">Items</h3>
          {own.map(({ spellId, itemId }) => {
            const name = cdName(
              { spellId, itemId },
              items.get(itemId).info?.name,
            );
            return (
              <PaletteButton
                key={itemId}
                spellId={spellId}
                itemId={itemId}
                abbr={itemAbbr(name)}
                name={name}
                sub="Item"
                color={color}
                on={stamp?.itemId === itemId}
                onStamp={onStamp}
                onDragSpell={onDragSpell}
                onDragEnd={onDragEnd}
              />
            );
          })}
          <ItemPicker
            onPick={({ itemId, spellId }) =>
              setAdded((was) => ({
                ...was,
                [who.id]: [...(was[who.id] ?? []), { spellId, itemId }],
              }))
            }
          >
            <Button variant="outline" size="xs">
              Add an item
            </Button>
          </ItemPicker>
        </div>
      )}
      <div className="flex-1" />
      {mayOrganise && (
        <Button
          variant="outline"
          size="xs"
          disabled={!canOrganise}
          onClick={onOrganise}
          title={
            canOrganise
              ? 'Number each group 1, 2, 3… in the order shown'
              : 'The rows are already numbered in order'
          }
        >
          Organise rows
        </Button>
      )}
    </aside>
  );
};

export default Palette;
