// [RoomFortyRecorder] Roster, Raid team: one player's card (wave 3): name,
// "You" chip, note, characters, and the officers' card menu.
import React from 'react';
import { ArrowDown, ArrowUp, Link2, MoreHorizontal, Plus } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { cn } from '../../components/utils';
import { characterKey, charsOf, CollabOp, Role, RosterData } from '../model';
import { ROLES } from '../model';
import {
  moveOps,
  NAME_MAX,
  NOTE_MAX,
  RAIDER_CHAR_CAP,
  noteOps,
  renameOps,
  roleGroup,
  setRoleOps,
} from './ops';
import CharacterPanel from './CharacterPanel';
import {
  classColor,
  fieldClass,
  roleTitle,
  SpecIcon,
  specText,
  StatusChip,
} from './look';

const rowFocus =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand';

export type CardActions = {
  send: (ops: CollabOp[]) => void;
  addCharacter: (pid: string) => void;
  removePlayer: (pid: string) => void;
  linkMember: (pid: string) => void;
};

const CharRow = ({
  cid,
  data,
  ilvl,
  under,
  mayEdit,
  actions,
}: {
  cid: string;
  data: RosterData;
  ilvl: number | null;
  under: boolean;
  mayEdit: boolean;
  actions: CardActions;
}) => {
  const char = data.chars[cid];
  const [open, setOpen] = React.useState(false);
  const spec = specText(char.spec, char.class);
  const face = (
    <>
      <SpecIcon spec={char.spec} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              'min-w-0 truncate font-semibold',
              char.status === 'inactive' && 'italic',
            )}
            style={{ color: classColor(char.class) }}
          >
            {char.name}
          </span>
          {ilvl ? (
            <span
              className={cn(
                'ml-auto shrink-0 text-xs tabular-nums',
                under ? 'font-semibold text-error-text' : 'text-foreground',
              )}
              title={under ? 'Under the gear floor' : 'Item level'}
            >
              {ilvl}
            </span>
          ) : null}
        </span>
        {(spec || char.realm) && (
          <span className="block truncate text-xs text-foreground">
            {[spec, char.realm].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      <StatusChip status={char.status} />
    </>
  );
  const label = `${char.name}, ${char.realm || 'realm unknown'}, ${
    spec || 'spec unknown'
  }, ${char.status}`;
  if (!mayEdit)
    return (
      <li
        className="flex items-center gap-2 rounded-md px-2 py-1 text-sm"
        data-char={char.name}
      >
        {face}
      </li>
    );
  return (
    <li data-char={char.name}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-haspopup="dialog"
            className={cn(
              'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-panel-raised',
              rowFocus,
            )}
          >
            {face}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-80 border-panel-line p-3 text-foreground-lighter"
        >
          <CharacterPanel
            cid={cid}
            char={char}
            data={data}
            ilvl={ilvl}
            send={actions.send}
            onClose={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
    </li>
  );
};

const NoteField = ({
  note,
  mayEdit,
  onSave,
  name,
}: {
  note: string;
  mayEdit: boolean;
  onSave: (note: string) => void;
  name: string;
}) => {
  // `from` is the note the field opened with: only a real edit is saved, so
  // an untouched field never writes over someone else's change.
  const [draft, setDraft] = React.useState<{
    from: string;
    text: string;
  } | null>(null);
  if (draft !== null)
    return (
      <input
        className={cn(fieldClass, 'h-7 w-full text-xs')}
        aria-label={`Note for ${name}`}
        autoFocus
        value={draft.text}
        maxLength={NOTE_MAX}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        onBlur={() => {
          if (draft.text !== draft.from) onSave(draft.text);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
    );
  if (!mayEdit)
    return note ? <p className="m-0 text-xs text-foreground">{note}</p> : null;
  return (
    <button
      type="button"
      aria-label={note ? `Edit note for ${name}` : `Add a note for ${name}`}
      onClick={() => setDraft({ from: note, text: note })}
      className={cn(
        'w-full rounded-md px-1 py-0.5 text-left text-xs text-foreground hover:bg-panel-raised',
        rowFocus,
      )}
    >
      {note || 'Add a note'}
    </button>
  );
};

const CardMenu = ({
  pid,
  data,
  actions,
  onRename,
}: {
  pid: string;
  data: RosterData;
  actions: CardActions;
  onRename: () => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const player = data.players[pid];
  const group = roleGroup(data, player.role);
  const at = group.indexOf(pid);
  const item = (
    label: string,
    onClick: () => void,
    options: {
      disabled?: boolean;
      icon?: React.ReactNode;
      danger?: boolean;
    } = {},
  ) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      disabled={options.disabled}
      onClick={() => {
        setOpen(false);
        onClick();
      }}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-panel-raised disabled:pointer-events-none disabled:text-foreground',
        options.danger ? 'text-error-text' : 'text-foreground-lighter',
        rowFocus,
      )}
    >
      {options.icon}
      {label}
    </button>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Card menu for ${player.name}`}
          className="h-7 w-7 p-0"
        >
          <MoreHorizontal size={16} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        role="menu"
        aria-label={`Card menu for ${player.name}`}
        className="w-52 border-panel-line p-1"
      >
        {item('Rename', onRename)}
        {item('Move up', () => actions.send(moveOps(data, pid, -1)), {
          disabled: at <= 0,
          icon: <ArrowUp size={14} />,
        })}
        {item('Move down', () => actions.send(moveOps(data, pid, 1)), {
          disabled: at < 0 || at >= group.length - 1,
          icon: <ArrowDown size={14} />,
        })}
        {item(
          player.discordId ? 'Change linked member' : 'Link member',
          () => actions.linkMember(pid),
          { icon: <Link2 size={14} /> },
        )}
        <div className="my-1 border-t border-panel-line" />
        <div className="px-2 py-1 text-xs text-foreground">Change role</div>
        {ROLES.filter((r) => r !== player.role).map((r: Role) =>
          item(`Move to ${roleTitle(r)}`, () =>
            actions.send(setRoleOps(data, pid, r)),
          ),
        )}
        <div className="my-1 border-t border-panel-line" />
        {item('Remove player', () => actions.removePlayer(pid), {
          danger: true,
        })}
      </PopoverContent>
    </Popover>
  );
};

const PlayerCard = ({
  pid,
  data,
  isMe,
  mayEdit,
  mayManage,
  linkedName,
  ilvlByKey,
  gearFloor,
  actions,
}: {
  pid: string;
  data: RosterData;
  isMe: boolean;
  /** May change this card's note and characters. */
  mayEdit: boolean;
  /** Officer: rename, role, order, link, remove. */
  mayManage: boolean;
  /** The linked member's name, when known. */
  linkedName: string | null;
  ilvlByKey: ReadonlyMap<string, number | null>;
  gearFloor: number;
  actions: CardActions;
}) => {
  const player = data.players[pid];
  // The name the field opened with, or null when not renaming.
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [showInactive, setShowInactive] = React.useState(false);
  const chars = charsOf(data, pid);
  const capped = !mayManage && chars.length >= RAIDER_CHAR_CAP;
  const active = chars.filter(([, c]) => c.status !== 'inactive');
  const inactive = chars.filter(([, c]) => c.status === 'inactive');
  const ilvlOf = (cid: string) =>
    ilvlByKey.get(characterKey(data.chars[cid].name, data.chars[cid].realm)) ??
    null;
  const row = ([cid]: [string, unknown]) => {
    const ilvl = ilvlOf(cid);
    return (
      <CharRow
        key={cid}
        cid={cid}
        data={data}
        ilvl={ilvl}
        under={Boolean(gearFloor && ilvl && ilvl < gearFloor)}
        mayEdit={mayEdit}
        actions={actions}
      />
    );
  };
  return (
    <article
      aria-label={player.name}
      data-player={player.name}
      className="surface-panel flex flex-col gap-1.5 p-3.5"
    >
      <header className="flex items-center gap-2">
        {renaming !== null ? (
          <input
            className={cn(fieldClass, 'h-7 min-w-0 flex-1')}
            aria-label={`Name of ${player.name}`}
            autoFocus
            defaultValue={renaming}
            maxLength={NAME_MAX}
            onBlur={(e) => {
              if (e.currentTarget.value !== renaming)
                actions.send(renameOps(data, pid, e.currentTarget.value));
              setRenaming(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setRenaming(null);
              }
            }}
          />
        ) : (
          <h3 className="m-0 min-w-0 flex-1 truncate font-display text-base font-bold text-foreground-lighter">
            {player.name}
          </h3>
        )}
        {isMe && (
          <span className="rounded-full border border-brand/40 bg-brand/15 px-2 py-px text-[11px] font-medium leading-4 text-brand">
            You
          </span>
        )}
        {player.discordId && (
          <span
            role="img"
            aria-label={
              linkedName ? `Linked to ${linkedName}` : 'Linked to a member'
            }
            title={
              linkedName ? `Linked to ${linkedName}` : 'Linked to a member'
            }
            className="text-foreground"
          >
            <Link2 size={13} />
          </span>
        )}
        {mayManage && (
          <CardMenu
            pid={pid}
            data={data}
            actions={actions}
            onRename={() => setRenaming(player.name)}
          />
        )}
      </header>
      <NoteField
        note={player.note}
        mayEdit={mayEdit}
        name={player.name}
        onSave={(note) => actions.send(noteOps(data, pid, note))}
      />
      <ul
        aria-label={`Characters of ${player.name}`}
        className="m-0 flex list-none flex-col gap-0.5 p-0"
      >
        {active.map(row)}
        {active.length === 0 && (
          <li className="px-2 py-1 text-xs text-foreground">
            No active characters.
          </li>
        )}
      </ul>
      {inactive.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showInactive}
            onClick={() => setShowInactive(!showInactive)}
            className={cn(
              'self-start rounded-md px-1 py-0.5 text-xs text-foreground hover:text-foreground-lighter',
              rowFocus,
            )}
          >
            Inactive ({inactive.length})
          </button>
          {showInactive && (
            <ul
              aria-label={`Inactive characters of ${player.name}`}
              className="m-0 flex list-none flex-col gap-0.5 p-0"
            >
              {inactive.map(row)}
            </ul>
          )}
        </>
      )}
      {mayEdit && (
        <Button
          variant="ghost"
          size="xs"
          className="mt-0.5 justify-start gap-1 self-start text-foreground"
          disabled={capped}
          title={
            capped
              ? `A raider can keep ${RAIDER_CHAR_CAP} characters on their card. Ask an officer to add more.`
              : undefined
          }
          onClick={() => actions.addCharacter(pid)}
        >
          <Plus size={14} /> Add character
        </Button>
      )}
    </article>
  );
};

export default PlayerCard;
