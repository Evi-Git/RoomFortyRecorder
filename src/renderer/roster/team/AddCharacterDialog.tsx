// [RoomFortyRecorder] Roster, Raid team: add a character to a card (wave 3).
// Typing a name filters the characters seen in our pulls, linked ones and the
// guild's members in game (Blizzard); picking one fills realm, class and spec.
// Nothing is added by itself: people pick their own characters.
import React from 'react';
import { specializationById } from 'main/constants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { CLASS_INFO, CLASS_TOKENS, specsOfClass } from '../classData';
import type { GuildListStatus, RosterData, SeenCharacter } from '../model';
import {
  CharSeed,
  findChar,
  NAME_MAX,
  REALM_MAX,
  cleanText,
  roomForChars,
} from './ops';
import { seedOfSeen, suggestions } from './seen';
import { classColor, fieldClass, specText, SpecIcon } from './look';

const AddCharacterDialog = ({
  open,
  data,
  pid,
  seen,
  guild = null,
  loading,
  onAdd,
  onClose,
}: {
  open: boolean;
  data: RosterData;
  /** The card the character goes on. */
  pid: string | null;
  seen: SeenCharacter[];
  /** How the guild's member list stands (null = unknown). */
  guild?: GuildListStatus | null;
  /** The seen list hasn't come yet. */
  loading: boolean;
  onAdd: (pid: string, seed: CharSeed) => void;
  onClose: () => void;
}) => {
  const player = pid ? data.players[pid] : undefined;
  // The card was deleted by someone else while this was open.
  const gone = open && Boolean(pid) && !player;
  React.useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  return (
    <Dialog open={open && !gone} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        {open && pid && player && (
          <Form
            key={pid}
            data={data}
            pid={pid}
            playerName={player.name}
            memberId={player.discordId}
            seen={seen}
            guild={guild}
            loading={loading}
            onAdd={onAdd}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};

const Form = ({
  data,
  pid,
  playerName,
  memberId,
  seen,
  guild,
  loading,
  onAdd,
  onClose,
}: {
  data: RosterData;
  pid: string;
  playerName: string;
  memberId: string | null;
  seen: SeenCharacter[];
  guild: GuildListStatus | null;
  loading: boolean;
  onAdd: (pid: string, seed: CharSeed) => void;
  onClose: () => void;
}) => {
  const [seed, setSeed] = React.useState<CharSeed>({
    name: '',
    realm: '',
    class: '',
    spec: 0,
  });
  const [picked, setPicked] = React.useState(false);
  const list = suggestions(seen, data, seed.name, memberId);
  const hasGuild = seen.some((s) => s.inGuild);
  // The highest level in the guild list: lower ones show their level.
  const topLevel = Math.max(0, ...seen.map((s) => s.level ?? 0));
  const guildProblem =
    guild?.state === 'error'
      ? `The guild's member list isn't available. ${(guild.error ?? "Blizzard didn't answer").replace(/\.$/, '')}.`
      : null;
  const name = cleanText(seed.name, NAME_MAX);
  const realm = cleanText(seed.realm, REALM_MAX);
  const clash = name ? findChar(data, name, realm) : null;
  const full = !roomForChars(data);
  const problem = full
    ? 'The team is full (200 characters).'
    : clash
      ? `${name} is already on the team${
          data.chars[clash].player === pid
            ? ' (on this card)'
            : ` (on ${data.players[data.chars[clash].player]?.name ?? 'another card'}'s card)`
        }.`
      : null;
  const specs = seed.class ? specsOfClass(seed.class) : [];
  const submit = () => {
    if (!name || problem) return;
    onAdd(pid, { ...seed, name, realm });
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
        <DialogTitle>Add a character</DialogTitle>
        <DialogDescription>
          To {playerName}&apos;s card.{' '}
          {Object.values(data.chars).some((c) => c.player === pid)
            ? 'It joins as an alt.'
            : 'The first character is the main.'}
        </DialogDescription>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs text-foreground">
          Name
          <input
            className={fieldClass}
            value={seed.name}
            maxLength={NAME_MAX}
            autoFocus
            autoComplete="off"
            placeholder={
              hasGuild
                ? 'Type to search our pulls and the guild'
                : "Type to search characters we've seen"
            }
            onChange={(e) => {
              setPicked(false);
              setSeed({ ...seed, name: e.target.value });
            }}
          />
        </label>
        <label className="grid gap-1 text-xs text-foreground">
          Realm
          <input
            className={fieldClass}
            value={seed.realm}
            maxLength={REALM_MAX}
            autoComplete="off"
            placeholder="Realm"
            onChange={(e) => setSeed({ ...seed, realm: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-xs text-foreground">
          Class
          <select
            className={fieldClass}
            value={seed.class}
            onChange={(e) =>
              setSeed({ ...seed, class: e.target.value, spec: 0 })
            }
          >
            <option value="">Unknown</option>
            {CLASS_TOKENS.map((t) => (
              <option key={t} value={t}>
                {CLASS_INFO[t].name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-foreground">
          Spec
          <select
            className={fieldClass}
            value={seed.spec}
            disabled={!seed.class}
            onChange={(e) => setSeed({ ...seed, spec: Number(e.target.value) })}
          >
            <option value={0}>Unknown</option>
            {specs.map((id) => (
              <option key={id} value={id}>
                {specializationById[id]?.name ?? id}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!picked && (
        <div className="grid gap-1">
          <div className="text-xs text-foreground">
            {loading
              ? 'Looking for characters we have seen…'
              : list.length
                ? hasGuild
                  ? 'Seen in our pulls, or in the guild'
                  : 'Seen in our pulls'
                : seed.name
                  ? hasGuild
                    ? 'Nobody in our pulls or the guild matches. Fill in the rest by hand.'
                    : 'No seen character matches. Fill in the rest by hand.'
                  : hasGuild
                    ? 'Everyone in our pulls and the guild is on the team already.'
                    : guild?.state === 'pending'
                      ? 'Nobody new has been seen in our pulls lately. The guild list is still loading.'
                      : 'Nobody new has been seen in our pulls lately.'}
          </div>
          {list.length > 0 && (
            <ul
              aria-label={
                hasGuild
                  ? 'Characters seen in our pulls or in the guild'
                  : 'Characters seen in our pulls'
              }
              className="m-0 flex max-h-44 list-none flex-col overflow-y-auto rounded-md border border-panel-line bg-panel-deep p-0"
            >
              {list.map((s) => (
                <li
                  key={`${s.name}-${s.realm}`}
                  className="border-t border-panel-line first:border-t-0"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSeed(seedOfSeen(s));
                      setPicked(true);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-panel-raised',
                      'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand',
                    )}
                  >
                    <SpecIcon spec={s.specId} />
                    <span
                      className="font-semibold"
                      style={{ color: classColor(s.class) }}
                    >
                      {s.name}
                    </span>
                    <span className="text-xs text-foreground">{s.realm}</span>
                    <span className="ml-auto truncate text-xs text-foreground">
                      {[
                        s.level && s.level < topLevel ? `Level ${s.level}` : '',
                        specText(s.specId, s.class),
                        s.member?.userName ?? '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {guildProblem && (
            <p className="m-0 text-xs text-foreground">{guildProblem}</p>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {problem}
        </p>
      )}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!name || Boolean(problem)}>
          Add character
        </Button>
      </DialogFooter>
    </form>
  );
};

export default AddCharacterDialog;
