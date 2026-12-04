// [RoomFortyRecorder] Roster, Raid team: add a player card (wave 3). Officers
// pick a guild member (their linked characters come with them) or type a
// name only; a raider adds their own card ("self").
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { ROLES, Role, RosterData, SeenCharacter } from '../model';
import {
  cleanText,
  NAME_MAX,
  NewCard,
  ownerOf,
  RAIDER_CHAR_CAP,
  roomForPlayers,
} from './ops';
import type { Member } from './seen';
import { planFromMembers } from './startFromMembers';
import MemberPicker from './MemberPicker';
import { classColor, fieldClass, roleTitle, specText } from './look';

type Mode = 'member' | 'name';

export type AddPlayerProps = {
  open: boolean;
  data: RosterData;
  /** 'self': a raider adds their own card (no picking). */
  kind: 'officer' | 'self';
  /** The role to start on (the section's Add button). */
  role: Role | null;
  members: Member[];
  seen: SeenCharacter[];
  /** The lists haven't come yet. */
  loading: boolean;
  /** Why the member list is empty (the load failed). */
  error: string | null;
  /** Me, for the 'self' kind. */
  me: {
    discordId: string | null;
    userName: string;
    characters: { name: string; realm: string }[];
  };
  onCreate: (card: NewCard) => void;
  onClose: () => void;
};

const AddPlayerDialog = (props: AddPlayerProps) => (
  <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
    <DialogContent className="max-w-lg">
      {props.open && <Form {...props} />}
    </DialogContent>
  </Dialog>
);

const Form = ({
  data,
  kind,
  role: startRole,
  members,
  seen,
  loading,
  error,
  me,
  onCreate,
  onClose,
}: AddPlayerProps) => {
  const self = kind === 'self';
  const [mode, setMode] = React.useState<Mode>('member');
  const [memberId, setMemberId] = React.useState<string | null>(null);
  const [name, setName] = React.useState(
    self ? me.userName.slice(0, NAME_MAX) : '',
  );
  const [chosenRole, setChosenRole] = React.useState<Role | null>(startRole);
  const taken = React.useMemo(
    () =>
      new Set(
        Object.values(data.players)
          .map((p) => p.discordId)
          .filter((id): id is string => Boolean(id)),
      ),
    [data.players],
  );

  // The member this card is for (a picked one, or me).
  const member: Member | null = self
    ? {
        discordId: me.discordId ?? '',
        userName: me.userName,
        characters: me.characters,
      }
    : mode === 'member'
      ? (members.find((m) => m.discordId === memberId) ?? null)
      : null;
  // What would come with the member: the plan's rule (newest seen = main).
  const plan = member?.characters.length
    ? planFromMembers(
        [{ ...member, discordId: `new-${member.discordId}` }],
        seen,
        data,
      ).cards[0]
    : undefined;
  const planChars = (plan?.chars ?? []).slice(
    0,
    self ? RAIDER_CHAR_CAP : undefined,
  );
  // Linked characters that are on another card already are not added.
  const conflicts = (member?.characters ?? []).flatMap((c) => {
    const owner = ownerOf(data, c.name, c.realm ?? '');
    return owner ? [`${c.name} (on ${owner.playerName}'s card)`] : [];
  });
  const seeded = plan?.role ?? null;
  const role: Role = chosenRole ?? seeded ?? 'ranged';
  const cardName = cleanText(
    mode === 'name' || self
      ? name
      : name || member?.userName || planChars[0]?.name || '',
    NAME_MAX,
  );
  const full = !roomForPlayers(data);
  const alreadyMine = self && me.discordId && taken.has(me.discordId);
  const canAdd =
    !full &&
    !alreadyMine &&
    Boolean(cardName) &&
    (self || mode === 'name' || Boolean(member));

  const submit = () => {
    if (!canAdd) return;
    onCreate({
      name: cardName,
      role,
      discordId: member ? (self ? me.discordId : member.discordId) : null,
      chars: planChars,
    });
    onClose();
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <DialogTitle>{self ? 'Add my card' : 'Add a player'}</DialogTitle>
        <DialogDescription>
          {self
            ? 'Your own card on the raid team. You can edit its note and characters afterwards.'
            : 'Pick a guild member, or add a name only (a trial without the app yet).'}
        </DialogDescription>
      </div>

      <fieldset className="m-0 grid gap-1 border-0 p-0">
        <legend className="mb-1 p-0 text-xs text-foreground">Role</legend>
        <div
          className="flex flex-wrap gap-1.5"
          role="radiogroup"
          aria-label="Role"
        >
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={role === r}
              onClick={() => setChosenRole(r)}
              className={cn(
                'h-8 rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
                role === r
                  ? 'border-brand bg-panel-raised text-foreground-lighter'
                  : 'border-panel-line text-foreground hover:text-foreground-lighter',
              )}
            >
              {roleTitle(r)}
            </button>
          ))}
        </div>
      </fieldset>

      {!self && (
        <div
          role="tablist"
          aria-label="Who"
          className="flex gap-4 border-b border-panel-line"
        >
          {(
            [
              ['member', 'Guild member'],
              ['name', 'Name only'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => setMode(key)}
              className={cn(
                '-mb-px border-b-2 pb-1.5 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
                mode === key
                  ? 'border-brand text-foreground-lighter'
                  : 'border-transparent text-foreground hover:text-foreground-lighter',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!self && mode === 'member' && (
        <>
          {loading && (
            <p className="m-0 text-sm text-foreground">
              Loading the guild members…
            </p>
          )}
          {!loading && error && (
            <p role="alert" className="m-0 text-sm text-error-text">
              Couldn&apos;t load the members: {error}
            </p>
          )}
          {!loading && !error && (
            <MemberPicker
              members={members}
              taken={taken}
              value={memberId}
              onPick={(id) => {
                setMemberId(id);
                setName('');
              }}
            />
          )}
        </>
      )}

      {(self || mode === 'name' || member) && (
        <label className="grid gap-1 text-xs text-foreground">
          Card name
          <input
            className={fieldClass}
            value={name}
            maxLength={NAME_MAX}
            autoFocus={mode === 'name' || self}
            autoComplete="off"
            placeholder={member?.userName || planChars[0]?.name || 'Name'}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}

      {member && (
        <div className="grid gap-1 text-sm">
          <div className="text-xs text-foreground">
            {planChars.length
              ? 'Characters that come with the card'
              : 'No linked character has been seen in a pull. You can add characters afterwards.'}
          </div>
          {planChars.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {planChars.map((c, i) => (
                <li
                  key={`${c.name}-${c.realm}`}
                  className="flex items-center gap-2"
                >
                  <span
                    className="font-semibold"
                    style={{ color: classColor(c.class) }}
                  >
                    {c.name}
                  </span>
                  <span className="text-xs text-foreground">
                    {c.realm}
                    {specText(c.spec, c.class)
                      ? ` · ${specText(c.spec, c.class)}`
                      : ''}
                    {` · ${i === 0 ? 'Main' : 'Alt'}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {conflicts.length > 0 && (
        <p className="m-0 text-sm text-foreground" data-testid="add-conflicts">
          Not added, already on a card: {conflicts.join(', ')}.
        </p>
      )}
      {full && (
        <p role="alert" className="m-0 text-sm text-error-text">
          The team is full (60 players).
        </p>
      )}
      {alreadyMine && (
        <p role="alert" className="m-0 text-sm text-error-text">
          You already have a card.
        </p>
      )}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!canAdd}>
          {self ? 'Add my card' : 'Add player'}
        </Button>
      </DialogFooter>
    </form>
  );
};

export default AddPlayerDialog;
