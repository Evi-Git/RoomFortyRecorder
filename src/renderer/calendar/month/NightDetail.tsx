// [RoomFortyRecorder] Calendar tab: one night. Am I in, posting out, then
// everyone as Out / Late / In. Officers change anyone's.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { difficultyName } from '../../logs/nightCalendar';
import { ROLE_LABEL } from '../../roster/model';
import { Night, Posted, POSTED_LABEL } from '../model';
import { nightLine } from '../format';
import StatusChip, { POSTED_DOT } from '../StatusChip';
import { AnswerAccess, groupByPosted, PersonRow, YOU_LINE } from './logic';
import PostControls from './PostControls';

type Props = {
  night: Night;
  tz: string;
  people: PersonRow[];
  myPid: string | null;
  access: AnswerAccess;
  canEditAll: boolean;
  cancelNote: string;
  /** Signed in with Discord (a post can name who sent it). */
  canSend: boolean;
  /** Why this week can't take post outs yet ('' when loaded). */
  signupsProblem: string;
  /** Load them again (only when they failed to load). */
  onRetry?: () => void;
  onPost: (person: PersonRow, posted: Posted, reason: string) => void;
};

const MyRaid = ({
  night,
  me,
  access,
  canSend,
  signupsProblem,
  onRetry,
  onPost,
}: {
  night: Night;
  me: PersonRow | null;
  access: AnswerAccess;
  canSend: boolean;
  signupsProblem: string;
  onRetry?: () => void;
  onPost: Props['onPost'];
}) => {
  const enabled = access.ok && canSend && !!me;
  // Without a roster card, a failed load is still said first, with Try again.
  const reason = !me
    ? signupsProblem || access.reason
    : !canSend
      ? 'Signing in…'
      : access.reason;
  return (
    <section
      aria-label="My raid"
      className="flex flex-col gap-y-2 rounded-xl border border-panel-line bg-panel-deep p-3"
    >
      <div className="flex items-center justify-between gap-x-2">
        <h3 className="m-0 font-display text-base text-foreground-lighter">
          My raid
        </h3>
        {me && (
          <StatusChip
            posted={me.posted}
            suffix={me.away ? 'time away' : undefined}
          />
        )}
      </div>
      {me && (
        <p className="m-0 text-sm text-foreground-lighter">
          {me.away
            ? "You're out because of your time away."
            : YOU_LINE[me.posted]}
        </p>
      )}
      <PostControls
        nightId={night.id}
        me={me}
        enabled={enabled}
        onPost={(posted, text) => me && onPost(me, posted, text)}
      />
      {!enabled && reason && (
        <p
          className="m-0 flex items-center gap-x-2 text-xs text-foreground"
          role="note"
        >
          {reason}
          {/* Only beside the load problem, not "This raid is over". */}
          {onRetry && reason === signupsProblem && (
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
  onPost,
}: {
  person: PersonRow;
  mine: boolean;
  canEditAll: boolean;
  canSend: boolean;
  onPost: Props['onPost'];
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
        aria-label={`Set ${person.name} to in, late or out`}
        disabled={!canSend}
        value={person.posted}
        onChange={(e) =>
          onPost(
            person,
            e.target.value as Posted,
            person.away ? '' : person.note,
          )
        }
        className="ml-auto h-6 rounded border border-panel-line bg-panel px-1 text-xs text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {(['in', 'late', 'out'] as const).map((p) => (
          <option key={p} value={p}>
            {POSTED_LABEL[p]}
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
  onPost,
}: Props) => {
  const me = people.find((p) => p.pid === myPid) ?? null;
  const groups = groupByPosted(people);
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
      <MyRaid
        night={night}
        me={me}
        access={access}
        canSend={canSend}
        signupsProblem={signupsProblem}
        onRetry={onRetry}
        onPost={onPost}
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
            <div key={g.posted} data-group={g.posted}>
              <h4 className="m-0 flex items-center gap-x-1.5 text-xs uppercase tracking-wide text-foreground">
                <span
                  className={cn('h-2 w-2 rounded-full', POSTED_DOT[g.posted])}
                />
                {POSTED_LABEL[g.posted]} ({g.people.length})
              </h4>
              <ul className="m-0 list-none p-0 pl-3.5">
                {g.people.map((p) => (
                  <PersonLine
                    key={p.pid}
                    person={p}
                    mine={p.pid === myPid}
                    canEditAll={canEditAll}
                    canSend={canSend && !signupsProblem}
                    onPost={onPost}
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
