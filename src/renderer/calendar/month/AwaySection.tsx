// [RoomFortyRecorder] Calendar tab: time away (wave 4). A player is Out on every
// night inside it unless they posted for that night themselves.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { nightDate, shortDate } from '../../clock';
import { CALENDAR_LIMITS } from '../model';
import { AwayRow, awayAction, awayAddError } from './logic';

type Props = {
  rows: AwayRow[];
  today: string;
  /** The first date a raider can still change (logic.ts `awayOpenDate`). */
  open: string;
  /** Who it can be added for: me, or (officers) any card. */
  players: { pid: string; name: string }[];
  defaultPid: string | null;
  canPickPlayer: boolean;
  canAdd: boolean;
  addReason: string;
  /** Can changes be sent now (signed in, time away loaded)? */
  canChange: boolean;
  canRemove: (row: AwayRow) => boolean;
  onAdd: (a: { pid: string; from: string; to: string; note: string }) => void;
  onRemove: (id: string) => void;
  onEnd: (row: AwayRow) => void;
  /** My upcoming entries (raiders are capped). */
  upcomingMine: number;
  /** The guild's zone ("ET") when its clock differs from the viewer's, else ''. */
  guildZone: string;
};

const dayText = (date: string) => shortDate(nightDate(date));

const inputClass =
  'h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter placeholder:text-foreground [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50';

const AwaySection = ({
  rows,
  today,
  open,
  players,
  defaultPid,
  canPickPlayer,
  canAdd,
  addReason,
  canChange,
  canRemove,
  onAdd,
  onRemove,
  onEnd,
  upcomingMine,
  guildZone,
}: Props) => {
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [note, setNote] = React.useState('');
  const [pid, setPid] = React.useState<string>(defaultPid ?? '');
  // A picked card that is gone (removed from the roster meanwhile) falls back.
  const picked = players.some((p) => p.pid === pid) ? pid : '';
  const who = canPickPlayer
    ? picked || defaultPid || players[0]?.pid || ''
    : (defaultPid ?? '');
  const problem =
    from || to
      ? awayAddError(from, to, canPickPlayer, today, upcomingMine, open)
      : null;
  const ready =
    canAdd &&
    !!who &&
    !!from &&
    !!to &&
    !awayAddError(from, to, canPickPlayer, today, upcomingMine, open);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onAdd({ pid: who, from, to, note });
    setFrom('');
    setTo('');
    setNote('');
  };
  return (
    <section
      aria-label="Time away"
      className="surface-card flex flex-col gap-y-2 p-4"
    >
      <h2 className="m-0 font-display text-xl text-foreground-lighter">
        Time away
      </h2>
      <p className="m-0 text-xs text-foreground">
        You&apos;re out on every raid night inside it. If you can make one after
        all, open that night and press I can make it.
        {guildZone &&
          ` These dates are the guild's (${guildZone}), not your own time zone.`}
      </p>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-foreground" data-state="empty">
          No time away coming up.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-y-1 p-0">
          {rows.map((r) => {
            const action = canRemove(r)
              ? awayAction(r, canPickPlayer, open)
              : 'none';
            return (
              <li
                key={r.id}
                data-away={r.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-panel-line bg-panel-deep px-2.5 py-1.5 text-sm"
              >
                <span className="text-foreground-lighter">
                  {r.from === r.to
                    ? dayText(r.from)
                    : `${dayText(r.from)} – ${dayText(r.to)}`}
                </span>
                {(!r.mine || canPickPlayer) && (
                  <span className="text-foreground-lighter">{r.name}</span>
                )}
                {r.from <= today && today <= r.to && (
                  <span className="text-xs text-foreground">now</span>
                )}
                {r.note && (
                  <span className="min-w-0 truncate text-xs italic text-foreground">
                    {r.note}
                  </span>
                )}
                {action === 'end' && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="ml-auto"
                    title="It has started: you can end it early, not delete it."
                    aria-label={`End time away early ${dayText(r.from)} to ${dayText(r.to)}`}
                    disabled={!canChange}
                    onClick={() => onEnd(r)}
                  >
                    End early
                  </Button>
                )}
                {action === 'remove' && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="ml-auto"
                    aria-label={`Remove time away ${dayText(r.from)} to ${dayText(r.to)}${r.mine ? '' : ` for ${r.name}`}`}
                    disabled={!canChange}
                    onClick={() => onRemove(r.id)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        onSubmit={submit}
        className="flex flex-wrap items-end gap-2"
        aria-label="Add time away"
      >
        {canPickPlayer && (
          <label className="flex flex-col gap-y-1 text-xs text-foreground">
            Player
            <select
              aria-label="Player"
              value={who}
              onChange={(e) => setPid(e.target.value)}
              className={inputClass}
            >
              {players.map((p) => (
                <option key={p.pid} value={p.pid}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-y-1 text-xs text-foreground">
          From
          <input
            type="date"
            aria-label="Away from"
            value={from}
            min={canPickPlayer ? undefined : open}
            disabled={!canAdd}
            onChange={(e) => {
              setFrom(e.target.value);
              if (!to || to < e.target.value) setTo(e.target.value);
            }}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-y-1 text-xs text-foreground">
          To
          <input
            type="date"
            aria-label="Away to"
            value={to}
            min={from || (canPickPlayer ? undefined : open)}
            disabled={!canAdd}
            onChange={(e) => setTo(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="flex min-w-[10rem] flex-1 flex-col gap-y-1 text-xs text-foreground">
          Note
          <input
            type="text"
            aria-label="Note for time away"
            placeholder="Optional"
            maxLength={CALENDAR_LIMITS.note}
            value={note}
            disabled={!canAdd}
            onChange={(e) => setNote(e.target.value)}
            className={inputClass}
          />
        </label>
        <Button type="submit" size="sm" disabled={!ready}>
          Add time away
        </Button>
      </form>
      {problem && (
        <p className="m-0 text-xs text-error-text" role="note">
          {problem}
        </p>
      )}
      {!problem && !canAdd && addReason && (
        <p className="m-0 text-xs text-foreground" role="note">
          {addReason}
        </p>
      )}
    </section>
  );
};

export default AwaySection;
