// [RoomFortyRecorder] Calendar tab: one night (wave 4). My answer in one
// click, then everyone grouped by status. Officers change anyone's answer.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { difficultyName } from '../../logs/nightCalendar';
import { ROLE_LABEL } from '../../roster/model';
import {
  CALENDAR_LIMITS,
  Night,
  ShownStatus,
  SignupStatus,
  SIGNUP_STATUSES,
  STATUS_LABEL,
} from '../model';
import { nightLine } from '../format';
import StatusChip, { STATUS_DOT, STATUS_TONE } from '../StatusChip';
import { BUTTON_LABEL } from './labels';
import { AnswerAccess, groupByStatus, PersonRow } from './logic';

type Props = {
  night: Night;
  tz: string;
  people: PersonRow[];
  myPid: string | null;
  access: AnswerAccess;
  canEditAll: boolean;
  cancelNote: string;
  /** Signed in with Discord (an answer can name who gave it). */
  canSend: boolean;
  /** Why this week's signups can't take answers yet ('' when loaded). */
  signupsProblem: string;
  /** Load them again (only when they failed to load). */
  onRetry?: () => void;
  /** Set (or clear, with null) someone's answer. */
  onAnswer: (pid: string, status: SignupStatus | null, note: string) => void;
};

const MyAnswer = ({
  night,
  me,
  access,
  canSend,
  onRetry,
  onAnswer,
}: {
  night: Night;
  me: PersonRow | null;
  access: AnswerAccess;
  canSend: boolean;
  onRetry?: () => void;
  onAnswer: Props['onAnswer'];
}) => {
  const own = me && me.status !== 'pending' && !me.away ? me : null;
  const [note, setNote] = React.useState(own?.note ?? '');
  // A different night, or a change from somewhere else, resets the field.
  const seed = `${night.id}|${own?.status ?? ''}|${own?.note ?? ''}`;
  const [seen, setSeen] = React.useState(seed);
  if (seen !== seed) {
    setSeen(seed);
    setNote(own?.note ?? '');
  }
  const enabled = access.ok && canSend && !!me;
  const reason = !me ? access.reason : !canSend ? 'Signing in…' : access.reason;
  const noteChanged = !!own && note.trim() !== own.note;
  return (
    <section
      aria-label="My answer"
      className="flex flex-col gap-y-2 rounded-xl border border-panel-line bg-panel-deep p-3"
    >
      <div className="flex items-center justify-between gap-x-2">
        <h3 className="m-0 font-display text-base text-foreground-lighter">
          My answer
        </h3>
        {me && (
          <StatusChip
            status={me.status}
            suffix={me.away ? 'time away' : undefined}
          />
        )}
      </div>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Set my answer"
      >
        {SIGNUP_STATUSES.map((s) => {
          const on = own?.status === s;
          return (
            <button
              key={s}
              type="button"
              disabled={!enabled}
              aria-pressed={on}
              onClick={() => me && onAnswer(me.pid, s, note)}
              className={cn(
                'flex items-center gap-x-1.5 rounded-md border px-3 py-2 text-sm transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                'disabled:cursor-not-allowed disabled:opacity-50',
                on
                  ? STATUS_TONE[s]
                  : 'border-panel-line bg-panel text-foreground-lighter hover:bg-panel-raised',
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', STATUS_DOT[s])} />
              {BUTTON_LABEL[s]}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-x-2">
        <input
          type="text"
          aria-label="Note for my answer"
          placeholder="Note (optional)"
          maxLength={CALENDAR_LIMITS.note}
          disabled={!enabled}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && own && noteChanged && me)
              onAnswer(me.pid, own.status as SignupStatus, note);
          }}
          className="h-8 min-w-0 flex-1 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter placeholder:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
        {noteChanged && me && (
          <Button
            size="xs"
            variant="outline"
            disabled={!enabled}
            onClick={() => onAnswer(me.pid, own!.status as SignupStatus, note)}
          >
            Save note
          </Button>
        )}
        {own && (
          <Button
            size="xs"
            variant="ghost"
            disabled={!enabled}
            onClick={() => onAnswer(me!.pid, null, '')}
          >
            Clear (back to Pending)
          </Button>
        )}
      </div>
      {me?.away && (
        <p className="m-0 text-xs text-foreground">
          You are Absent because of your time away. Pick an answer to override
          it for this night.
        </p>
      )}
      {!enabled && reason && (
        <p
          className="m-0 flex items-center gap-x-2 text-xs text-foreground"
          role="note"
        >
          {reason}
          {onRetry && (
            <Button size="xs" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          )}
        </p>
      )}
    </section>
  );
};

const PersonLine = ({
  person,
  mine,
  canEditAll,
  canSend,
  onAnswer,
}: {
  person: PersonRow;
  mine: boolean;
  canEditAll: boolean;
  canSend: boolean;
  onAnswer: Props['onAnswer'];
}) => (
  <li className="flex items-center gap-x-2 py-0.5 text-sm">
    <span className="shrink-0 whitespace-nowrap text-foreground-lighter">
      {person.name}
      {mine && <span className="text-foreground"> (you)</span>}
    </span>
    <span className="shrink-0 whitespace-nowrap text-xs text-foreground">
      {ROLE_LABEL[person.role].replace(/s$/, '')}
    </span>
    {person.away && (
      <span className="shrink-0 whitespace-nowrap text-xs text-foreground">
        (time away)
      </span>
    )}
    {person.note && (
      <span
        className="min-w-0 flex-1 truncate text-xs italic text-foreground"
        title={person.note}
      >
        {person.note}
      </span>
    )}
    {canEditAll && (
      <select
        aria-label={`Set answer for ${person.name}`}
        disabled={!canSend}
        value={person.away || person.status === 'pending' ? '' : person.status}
        onChange={(e) => {
          const v = e.target.value;
          onAnswer(
            person.pid,
            v ? (v as SignupStatus) : null,
            person.away ? '' : person.note,
          );
        }}
        className="ml-auto h-6 rounded border border-panel-line bg-panel px-1 text-xs text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <option value="">{person.away ? 'Time away' : 'Pending'}</option>
        {SIGNUP_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s as ShownStatus]}
          </option>
        ))}
      </select>
    )}
  </li>
);

const NightDetail = ({
  night,
  tz,
  people,
  myPid,
  access,
  canEditAll,
  cancelNote,
  canSend,
  signupsProblem,
  onRetry,
  onAnswer,
}: Props) => {
  const me = people.find((p) => p.pid === myPid) ?? null;
  const groups = groupByStatus(people);
  return (
    <section
      aria-label="Night detail"
      className="surface-card flex min-w-0 flex-col gap-y-3 p-4"
    >
      <div className="flex flex-col gap-y-0.5">
        <h2 className="m-0 font-display text-xl text-foreground-lighter">
          {nightLine(night, tz)}
        </h2>
        {night.title !== difficultyName(night.difficultyId) && (
          <p className="m-0 text-xs text-foreground">
            {difficultyName(night.difficultyId)}
          </p>
        )}
      </div>
      {night.cancelled && (
        <p
          role="note"
          className="m-0 rounded-md border border-error-border bg-error/15 px-3 py-2 text-sm text-error-text"
        >
          Cancelled{cancelNote ? `: ${cancelNote}` : '.'}
        </p>
      )}
      <MyAnswer
        night={night}
        me={me}
        access={access}
        canSend={canSend}
        onRetry={onRetry}
        onAnswer={onAnswer}
      />
      <section aria-label="Everyone" className="flex flex-col gap-y-2">
        <h3 className="m-0 font-display text-base text-foreground-lighter">
          Everyone
        </h3>
        {people.length === 0 && (
          <p className="m-0 text-sm text-foreground">
            The raid team has no players yet.
          </p>
        )}
        {groups
          .filter((g) => g.people.length > 0)
          .map((g) => (
            <div key={g.status} data-group={g.status}>
              <h4 className="m-0 flex items-center gap-x-1.5 text-xs uppercase tracking-wide text-foreground">
                <span
                  className={cn('h-2 w-2 rounded-full', STATUS_DOT[g.status])}
                />
                {STATUS_LABEL[g.status]} ({g.people.length})
              </h4>
              <ul className="m-0 list-none p-0 pl-3.5">
                {g.people.map((p) => (
                  <PersonLine
                    key={p.pid}
                    person={p}
                    mine={p.pid === myPid}
                    canEditAll={canEditAll}
                    canSend={canSend && !signupsProblem}
                    onAnswer={onAnswer}
                  />
                ))}
              </ul>
            </div>
          ))}
      </section>
    </section>
  );
};

export default NightDetail;
