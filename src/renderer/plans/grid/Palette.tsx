// [RoomFortyRecorder] Cooldown plans, Grid: the spell palette (design D's left
// panel). Pick a raider, then drag one of their spells into a cell, or click
// it to stamp it into several cells.
import { cn } from '../../components/utils';
import { Button } from '../../components/Button/Button';
import { SPELL_CATEGORY_COLORS } from '../../brand';
import { spellsFor, planSpell, CATEGORY_LABEL, PlanSpell } from '../spells';
import { specIdOf, spellsOnRow, RowEntry } from '../layout';
import { classTokenOf, cdText, rowColor, rowSpecText } from './rowLook';
import { ChipFace } from './chips';

/** The spells to offer for a raider: their class's, plus any already on their row. */
export const paletteSpells = (
  entry: RowEntry,
  cds: Parameters<typeof spellsOnRow>[0],
): { spellId: number; spell: PlanSpell | null }[] => {
  const list = spellsFor(classTokenOf(entry.row), specIdOf(entry.row)).map(
    (s) => ({ spellId: s.spellId, spell: s as PlanSpell | null }),
  );
  spellsOnRow(cds, entry.id).forEach((id) => {
    if (!list.some((x) => x.spellId === id))
      list.push({ spellId: id, spell: planSpell(id) });
  });
  return list;
};

const Palette = ({
  raiders,
  who,
  onPick,
  stampSpell,
  onStamp,
  onDragSpell,
  onDragEnd,
  cds,
  onOrganise,
  canOrganise,
  mayOrganise,
}: {
  raiders: RowEntry[];
  who: RowEntry | null;
  onPick: (rowId: string) => void;
  stampSpell: number | null;
  onStamp: (spellId: number) => void;
  onDragSpell: (spellId: number) => void;
  onDragEnd: () => void;
  cds: Parameters<typeof spellsOnRow>[0];
  onOrganise: () => void;
  canOrganise: boolean;
  mayOrganise: boolean;
}) => {
  const color = who ? rowColor(who.row) : '';
  const spells = who ? paletteSpells(who, cds) : [];
  return (
    <aside
      aria-label="Spells to place"
      className="flex max-w-[290px] flex-[1_1_260px] flex-col gap-3 border-r border-panel-line bg-panel px-[18px] py-4"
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
            {spells.map(({ spellId, spell }) => {
              const on = stampSpell === spellId;
              return (
                <button
                  key={spellId}
                  type="button"
                  draggable
                  aria-pressed={on}
                  onClick={() => onStamp(spellId)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', String(spellId));
                    e.dataTransfer.effectAllowed = 'copy';
                    onDragSpell(spellId);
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
                    className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-md text-walnut"
                    style={{ background: color }}
                  >
                    <ChipFace
                      spellId={spellId}
                      abbr={spell?.abbr ?? '?'}
                      name={spell?.name}
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-4">
                    <span className="truncate text-[13px]">
                      {spell?.name ?? `Spell ${spellId}`}
                    </span>
                    <span className="text-xs text-foreground">
                      {spell
                        ? `${CATEGORY_LABEL[spell.category]} · ${cdText(spell.cd)}`
                        : 'Not in the catalog'}
                    </span>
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
        </>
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
