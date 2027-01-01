// [RoomFortyRecorder] Aura sounds: pick a sound from a searchable list, with a
// Play button beside each one the app can play.
import React from 'react';
import { ChevronDown, Play } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { cn } from '../../components/utils';
import { planText } from '../planItems';
import { LIMITS, shortSound, soundFile, soundGroups } from './model';
import playSound from './play';

const Entry = ({
  name,
  text,
  current,
  onPick,
}: {
  name: string;
  text: string;
  current: boolean;
  onPick: (name: string) => void;
}) => {
  const file = soundFile(name);
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        data-pick=""
        aria-pressed={current}
        onClick={() => onPick(name)}
        className={cn(
          'min-w-0 flex-1 truncate rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-[13px] text-foreground-lighter hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
          current && 'bg-row-selected',
        )}
      >
        {text}
      </button>
      {file && (
        <button
          type="button"
          aria-label={`Hear ${name}`}
          title="Play"
          onClick={() => playSound(file)}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-md border-0 bg-transparent text-foreground hover:bg-panel-raised hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        >
          <Play size={12} />
        </button>
      )}
    </li>
  );
};

const PickerBody = ({
  value,
  inUse,
  onPick,
  onNone,
}: {
  value?: string;
  inUse: readonly string[];
  onPick: (name: string) => void;
  onNone?: () => void;
}) => {
  const [search, setSearch] = React.useState('');
  const box = React.useRef<HTMLDivElement>(null);
  const typed = planText(search).slice(0, LIMITS.sound);
  const wanted = typed.toLowerCase();
  const all = soundGroups(inUse);
  // A whole name, with or without the pack's ending, comes first: "In" is
  // also inside "Raid Warning".
  const isWanted = (n: string) =>
    n.toLowerCase() === wanted || shortSound(n).toLowerCase() === wanted;
  const exact = all.flatMap((g) => g.names).filter(isWanted);
  const groups = [
    // Under "Match" the ending stays: an alert and a clip can share a name.
    { label: 'Match', names: exact },
    ...all.map((g) => ({
      ...g,
      names: g.names.filter(
        (n) => n.toLowerCase().includes(wanted) && !exact.includes(n),
      ),
    })),
  ].filter((g) => g.names.length);
  // A SharedMedia sound is picked by typing its whole name.
  const custom = !!typed && !exact.length;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...box.current!.querySelectorAll<HTMLElement>('[data-pick]')];
    if (e.key === 'Enter') {
      // A button clicks itself; the search box picks the first one.
      if ((e.target as HTMLElement).tagName !== 'INPUT') return;
      e.preventDefault();
      if (typed) rows[0]?.click();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    // From a Play button too: its row's place.
    const row = (document.activeElement as HTMLElement).closest('li');
    const at = rows.findIndex((r) => r.closest('li') === row);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = at < 0 && step < 0 ? rows.length - 1 : at + step;
    rows[(next + rows.length) % rows.length]?.focus();
  };

  return (
    <div
      ref={box}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-col gap-2"
    >
      <input
        aria-label="Search sounds"
        placeholder="Search sounds"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="h-8 shrink-0 rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter"
      />
      {onNone && !typed && (
        <button
          type="button"
          onClick={onNone}
          className="shrink-0 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-[13px] text-foreground-lighter hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        >
          No sound, only the picture
        </button>
      )}
      <div className="min-h-0 overflow-y-auto">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label}>
            <div className="px-1.5 pb-0.5 pt-1 text-xs font-medium text-foreground">
              {g.label}
            </div>
            <ul className="m-0 list-none p-0">
              {g.names.map((n) => (
                <Entry
                  key={n}
                  name={n}
                  text={g.label === 'Match' ? n : shortSound(n)}
                  current={n === value}
                  onPick={onPick}
                />
              ))}
            </ul>
          </div>
        ))}
        {custom && (
          <ul className="m-0 list-none p-0">
            <Entry
              name={typed}
              text={`Use “${typed}”`}
              current={false}
              onPick={onPick}
            />
          </ul>
        )}
      </div>
    </div>
  );
};

const SoundPicker = ({
  value,
  inUse,
  disabled,
  onPick,
  onNone,
}: {
  /** Absent: the rule has no sound. */
  value?: string;
  /** The sounds this list's rules use. */
  inUse: readonly string[];
  disabled?: boolean;
  onPick: (name: string) => void;
  /** Takes the sound off; absent when the rule can't do without. */
  onNone?: () => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const shown = value ?? 'No sound';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={`Sound: ${shown}`}
          title={shown}
          className="flex h-8 w-full items-center gap-1 rounded-md border border-input bg-walnut px-2 text-left text-[13px] text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="min-w-0 flex-1 truncate">{shown}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {open && (
        <PopoverContent
          aria-label="Pick a sound"
          align="start"
          collisionPadding={8}
          className="flex max-h-[min(60vh,var(--radix-popover-content-available-height))] w-[300px] flex-col p-2"
        >
          <PickerBody
            value={value}
            inUse={inUse}
            onPick={(name) => {
              setOpen(false);
              if (name !== value) onPick(name);
            }}
            onNone={
              onNone &&
              (() => {
                setOpen(false);
                onNone();
              })
            }
          />
        </PopoverContent>
      )}
    </Popover>
  );
};

export default SoundPicker;
