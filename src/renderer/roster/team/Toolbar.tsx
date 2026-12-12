// [RoomFortyRecorder] Roster, Raid team: the toolbar row (wave 3): add a
// player, the Mains / Alts / All filter of the overview, the gear floor, undo
// and redo, and the sync line.
import React from 'react';
import { Pencil, Plus, Redo2, Undo2 } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { Segmented } from '../../components/Segmented/Segmented';
import { cn } from '../../components/utils';
import { fieldClass } from './look';
import { TEAM_FILTERS, TeamFilter } from './overview';

const GearFloor = ({
  floor,
  mayEdit,
  onSave,
}: {
  floor: number;
  mayEdit: boolean;
  onSave: (floor: number | null) => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const value = Number(text);
  const valid =
    text.trim() === '' ||
    (Number.isInteger(value) && value >= 1 && value <= 999);
  return (
    <div
      className="flex items-center gap-1 text-sm text-foreground"
      data-testid="gear-floor"
    >
      <span>Gear floor</span>
      <b className="font-semibold tabular-nums text-foreground-lighter">
        {floor || 'none'}
      </b>
      {mayEdit && (
        <Popover
          open={open}
          onOpenChange={(next) => {
            if (next) setText(floor ? String(floor) : '');
            setOpen(next);
          }}
        >
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Edit the gear floor"
              className="h-7 w-7 p-0"
            >
              <Pencil size={14} />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-64 border-panel-line p-3 text-foreground-lighter"
          >
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!valid) return;
                onSave(text.trim() === '' ? null : value);
                setOpen(false);
              }}
            >
              <label className="grid gap-1 text-xs text-foreground">
                Characters below this item level count as &quot;Under&quot;
                <input
                  className={cn(fieldClass, 'w-24')}
                  inputMode="numeric"
                  autoFocus
                  value={text}
                  maxLength={3}
                  placeholder="e.g. 700"
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              {!valid && (
                <p role="alert" className="m-0 text-xs text-error-text">
                  Use a whole number from 1 to 999, or leave it empty for none.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="xs" disabled={!valid}>
                  Save
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
};

const Toolbar = ({
  mayManage,
  canAddMine,
  filter,
  onFilter,
  gearFloor,
  onGearFloor,
  onAddPlayer,
  onAddMine,
  undo,
  sync,
}: {
  mayManage: boolean;
  /** A raider without a card may add their own. */
  canAddMine: boolean;
  filter: TeamFilter;
  onFilter: (filter: TeamFilter) => void;
  gearFloor: number;
  onGearFloor: (floor: number | null) => void;
  onAddPlayer: () => void;
  onAddMine: () => void;
  undo: {
    show: boolean;
    canUndo: boolean;
    canRedo: boolean;
    undo: () => void;
    redo: () => void;
  };
  sync: { text: string; tone: 'ok' | 'warn' | 'muted' } | null;
}) => (
  <div
    role="toolbar"
    aria-label="Raid team"
    className="flex flex-wrap items-center gap-x-4 gap-y-2"
  >
    {mayManage && (
      <Button size="sm" onClick={onAddPlayer} className="gap-1">
        <Plus size={14} /> Add player
      </Button>
    )}
    {canAddMine && (
      <Button size="sm" onClick={onAddMine} className="gap-1">
        <Plus size={14} /> Add my card
      </Button>
    )}
    <div className="flex items-center gap-2">
      <span id="team-filter-label" className="text-xs text-foreground">
        Overview counts
      </span>
      <Segmented
        role="radiogroup"
        size="sm"
        ariaLabelledBy="team-filter-label"
        value={filter}
        onChange={onFilter}
        items={TEAM_FILTERS.map((f) => ({ key: f.key, label: f.label }))}
      />
    </div>
    <GearFloor floor={gearFloor} mayEdit={mayManage} onSave={onGearFloor} />
    <div className="ml-auto flex items-center gap-2">
      {sync && (
        <span
          className={cn(
            'text-xs',
            sync.tone === 'ok' && 'text-foreground-lighter',
            sync.tone === 'muted' && 'text-foreground',
            sync.tone === 'warn' && 'text-warning',
          )}
          data-testid="team-sync"
        >
          {sync.text}
        </span>
      )}
      {undo.show && (
        <>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Undo (Ctrl+Z)"
            title="Undo (Ctrl+Z)"
            disabled={!undo.canUndo}
            onClick={undo.undo}
          >
            <Undo2 size={16} />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Redo (Ctrl+Shift+Z)"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!undo.canRedo}
            onClick={undo.redo}
          >
            <Redo2 size={16} />
          </Button>
        </>
      )}
    </div>
  </div>
);

export default Toolbar;
