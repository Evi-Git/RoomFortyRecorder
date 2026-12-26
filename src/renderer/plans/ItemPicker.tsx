// [RoomFortyRecorder] Cooldown plans: pick an item (health potion, healthstone,
// on-use gear) from a short list or by its ID. A cooldown line needs the item's
// use spell, so an item without one can't be picked.
import React from 'react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';
import { GameIcon } from '../AbilityCard';
import { cn } from '../components/utils';
import { retryItems, useItem, useItems, type ItemLookup } from './itemInfo';
import { itemAbbr, PLAN_ITEMS, type PlanItem } from './planItems';

export type PickedItem = {
  itemId: number;
  /** Its use spell: a cooldown line needs one (`PlanCd.spellId`). */
  spellId: number;
  name: string;
};

export type ItemPickerProps = {
  /** The button that opens it. */
  children: React.ReactElement;
  onPick: (item: PickedItem) => void;
  disabled?: boolean;
};

const GROUPS = ['Healing', 'Mana', 'Combat potions'] as const;
const NO_USE =
  "Blizzard lists no use effect for this item, so it can't go on the plan";
const OLD = 'The guild server needs an update for items.';

/** Why a row can't be picked. `listed`: it is on the short list. */
const reasonFor = (state: ItemLookup['state'], listed: boolean) => {
  if (state === 'ready') return NO_USE;
  if (state === 'old') return OLD;
  if (state === 'failed') return "Couldn't get it from the guild server";
  if (state === 'missing')
    return listed
      ? 'The guild server has no details for this item'
      : 'No such item';
  return 'Looking it up…';
};

const Row = ({
  itemId,
  listed,
  lookup,
  onPick,
}: {
  itemId: number;
  listed: PlanItem | undefined;
  lookup: ItemLookup;
  onPick: (item: PickedItem) => void;
}) => {
  const { state, info } = lookup;
  const name = info?.name || listed?.name || `Item ${itemId}`;
  // A server without the item route also refuses items on a plan.
  const spellId =
    state === 'old' ? 0 : info?.useSpellId || listed?.spellId || 0;
  const reason = spellId ? '' : reasonFor(state, !!listed);
  const unknown = !info && !listed;
  return (
    <button
      type="button"
      data-pick=""
      data-item={itemId}
      aria-disabled={!spellId}
      onClick={() => {
        if (spellId) onPick({ itemId, spellId, name });
      }}
      className={cn(
        'flex min-h-9 w-full items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
        spellId ? 'hover:bg-panel-raised' : 'cursor-default',
      )}
    >
      <span
        aria-hidden="true"
        className="relative grid h-6 w-6 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-panel-raised text-[10px] font-semibold"
      >
        {unknown ? '?' : itemAbbr(name)}
        {info?.icon && (
          <GameIcon
            icon={info.icon}
            className="absolute inset-0 h-full w-full rounded-[5px]"
          />
        )}
      </span>
      <span className="flex min-w-0 flex-col leading-4">
        {!unknown && <span className="truncate text-[13px]">{name}</span>}
        {reason && <span className="text-xs text-foreground">{reason}</span>}
      </span>
    </button>
  );
};

/** The row for a typed ID, asked once the typing pauses. */
const Typed = ({
  text,
  onPick,
}: {
  text: string;
  onPick: (item: PickedItem) => void;
}) => {
  const [settled, setSettled] = React.useState(text);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const itemId = text && text === settled ? Number(text) : 0;
  const lookup = useItem(itemId || undefined);
  // The box is at the bottom of a scrolling list: keep its answer in view.
  const shown = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    shown.current?.scrollIntoView?.({ block: 'nearest' });
  }, [itemId, lookup.state]);
  if (!itemId) return null;
  return (
    <div ref={shown} data-typed="" aria-live="polite">
      <Row
        itemId={itemId}
        listed={PLAN_ITEMS.find((i) => i.itemId === itemId)}
        lookup={lookup}
        onPick={onPick}
      />
    </div>
  );
};

const PickerBody = ({ onPick }: { onPick: (item: PickedItem) => void }) => {
  const items = useItems(PLAN_ITEMS.map((i) => i.itemId));
  const [text, setText] = React.useState('');
  const box = React.useRef<HTMLDivElement>(null);
  const old = PLAN_ITEMS.some((i) => items.get(i.itemId).state === 'old');

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...box.current!.querySelectorAll<HTMLElement>('[data-pick]')];
    if (e.key === 'Enter') {
      // A row button clicks itself; the box picks the typed item.
      if ((e.target as HTMLElement).tagName !== 'INPUT') return;
      e.preventDefault();
      box.current!.querySelector<HTMLElement>('[data-typed] button')?.click();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = at < 0 && step < 0 ? rows.length - 1 : at + step;
    rows[(next + rows.length) % rows.length]?.focus();
  };

  return (
    <div ref={box} onKeyDown={onKeyDown} className="flex flex-col gap-1">
      {old && (
        <p role="status" className="m-0 px-1.5 text-xs text-warning">
          {OLD}
        </p>
      )}
      {GROUPS.map((group) => (
        <div key={group} role="group" aria-label={group}>
          <div className="px-1.5 pb-0.5 pt-1 text-xs font-medium text-foreground">
            {group}
          </div>
          {PLAN_ITEMS.filter((i) => i.group === group).map((i) => (
            <Row
              key={i.itemId}
              itemId={i.itemId}
              listed={i}
              lookup={items.get(i.itemId)}
              onPick={onPick}
            />
          ))}
        </div>
      ))}
      <label className="mt-1 flex flex-col gap-1 border-t border-panel-line px-1.5 pt-2 text-xs text-foreground">
        Item ID
        <input
          data-pick=""
          inputMode="numeric"
          value={text}
          maxLength={7}
          onChange={(e) =>
            setText(e.target.value.replace(/\D/g, '').replace(/^0+/, ''))
          }
          className="h-8 rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter"
        />
      </label>
      <Typed text={text} onPick={onPick} />
    </div>
  );
};

const ItemPicker = ({ children, onPick, disabled }: ItemPickerProps) => {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) retryItems();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        {children}
      </PopoverTrigger>
      {open && (
        <PopoverContent
          aria-label="Pick an item"
          align="start"
          collisionPadding={8}
          className="max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[300px] overflow-y-auto p-2"
        >
          <PickerBody
            onPick={(item) => {
              setOpen(false);
              onPick(item);
            }}
          />
        </PopoverContent>
      )}
    </Popover>
  );
};

export default ItemPicker;
