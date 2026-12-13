/**
 * [RoomFortyRecorder] Home: "Next raid" (wave 4). The next night that hasn't
 * ended, when it is, how the team answered and my own answer with one-click
 * buttons (Present / Late / Tentative / Standby / Absent). Answers go to the
 * signups document of the night's raid week (`sendAnswer`). The pure parts
 * (which night, the words, the counts) are in ../nextRaid.ts.
 */
import React from 'react';
import { Pages } from 'main/types';
import {
  nightsBetween,
  SIGNUP_STATUSES,
  statusFor,
  STATUS_LABEL,
  type SignupStatus,
  zoneOf,
} from '../../calendar/model';
import { nightLine } from '../../calendar/format';
import StatusChip, { STATUS_DOT, STATUS_TONE } from '../../calendar/StatusChip';
import {
  sendAnswer,
  useAwayDoc,
  useCalendarConfig,
  useCalendarMe,
  useSignupsWeeks,
} from '../../calendar/useCalendar';
import { cn } from '../../components/utils';
import { useRosterDoc } from '../../roster/useRoster';
import {
  answersReady,
  cancelledLine,
  COUNT_ORDER,
  countsFor,
  keptNote,
  LOOK_AHEAD_DAYS,
  myAnswerState,
  pickNextNight,
  whenLabel,
} from '../nextRaid';
import { Card, CardError, CardLoading, FOCUS, GoLink } from './Card';
import type { CardProps } from './types';

const MINUTE = 60000;
const DAY = 86400000;

/** The clock, once a minute while the tab shows (answers close at the start). */
const useMinuteClock = (active: boolean) => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return undefined;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, MINUTE);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
};

const TITLE = 'Next raid';

const NextRaidCard = ({ active, goTo, signInState = '' }: CardProps) => {
  const team = useRosterDoc(true);
  const me = useCalendarMe(team);
  const config = useCalendarConfig(me.calendarView);
  const away = useAwayDoc(me.calendarView);
  const now = useMinuteClock(active);

  const nights = nightsBetween(
    config.data,
    now - DAY,
    now + LOOK_AHEAD_DAYS * DAY,
  );
  const { next, cancelled } = pickNextNight(nights, now);
  const weeks = useSignupsWeeks(next ? [next.week] : []);
  const signups = next ? weeks.byWeek[next.week] : undefined;

  // Signed out at start-up: the documents failed. Load them again once
  // sign-in connects (the latest reloaders are read from a ref).
  const reloaders = [team, config, away, signups]
    .filter((d) => d && d.status === 'failed')
    .map((d) => d!.reload);
  const reloadRef = React.useRef(reloaders);
  React.useEffect(() => {
    reloadRef.current = reloaders;
  });
  React.useEffect(() => {
    if (signInState === 'connected') reloadRef.current.forEach((r) => r());
  }, [signInState]);

  if (config.status === 'failed' || team.status === 'failed') {
    const failed = config.status === 'failed' ? config : team;
    const retryAll = () => {
      [team, config, away].forEach((d) => {
        if (d.status === 'failed') d.reload();
      });
    };
    return (
      <Card id="next-raid" title={TITLE}>
        <CardError
          error={failed.error ?? ''}
          what="Couldn't load the next raid"
          onRetry={retryAll}
        />
      </Card>
    );
  }
  if (config.status === 'loading' || team.status === 'loading') {
    return (
      <Card id="next-raid" title={TITLE}>
        <CardLoading />
      </Card>
    );
  }

  const scheduled =
    Object.keys(config.data.schedules ?? {}).length +
      Object.keys(config.data.extra ?? {}).length >
    0;
  if (!scheduled) {
    return (
      <Card id="next-raid" title={TITLE}>
        <div data-state="empty" className="flex flex-col items-start gap-y-2">
          <p className="m-0 text-sm text-foreground-lighter">
            No raid nights yet
          </p>
          {me.calendarEdit ? (
            <>
              <p className="m-0 text-[13px] text-foreground">
                Add the weekly schedule and everyone can answer for each night.
              </p>
              <GoLink
                goTo={goTo}
                to={{ page: Pages.Calendar, target: { tab: 'schedule' } }}
              >
                Set up raid nights
              </GoLink>
            </>
          ) : (
            <p className="m-0 text-[13px] text-foreground">
              An officer sets them up on the Calendar page.
            </p>
          )}
        </div>
      </Card>
    );
  }

  const link = (
    <GoLink
      goTo={goTo}
      to={{
        page: Pages.Calendar,
        target: { tab: 'calendar', ...(next ? { nightId: next.id } : {}) },
      }}
    >
      Open calendar
    </GoLink>
  );

  if (!next) {
    return (
      <Card id="next-raid" title={TITLE} link={link}>
        {cancelled && (
          <p className="m-0 text-sm text-warning">{cancelledLine(cancelled)}</p>
        )}
        <p className="m-0 text-sm text-foreground-lighter">
          {cancelled
            ? 'Nothing else is planned in the next two weeks.'
            : 'No raid nights in the next two weeks.'}
        </p>
      </Card>
    );
  }

  // Every roster card, like the Calendar tab.
  const pids = Object.keys(team.data.players ?? {});
  const counts = countsFor(next, pids, signups?.data, away.data);
  const mine = me.pid
    ? statusFor(next, me.pid, signups?.data, away.data)
    : null;
  const state = myAnswerState(next, me, now, signups?.status ?? 'loading');
  const tz = zoneOf(config.data);
  const pending = mine?.status === 'pending';
  const stored =
    mine && mine.status !== 'pending' && !mine.away ? mine.status : null;
  const answer = (status: SignupStatus | null) => {
    if (!me.pid || !me.discordId) return;
    // Already my answer: nothing to send (and nothing to wipe).
    if (status !== null && status === stored) return;
    sendAnswer(weeks, next, me.pid, status, me.discordId, keptNote(mine));
  };
  const ready = answersReady(signups?.status ?? 'loading', away.status);
  const loadFailed = signups?.status === 'failed' || away.status === 'failed';
  const refusal = weeks.refusal || config.refusal || null;

  return (
    <Card id="next-raid" title={TITLE} link={link}>
      {cancelled && (
        <p
          className="m-0 text-sm text-warning"
          data-testid="next-raid-cancelled"
        >
          {cancelledLine(cancelled)}
        </p>
      )}
      <div className="flex flex-col gap-y-1">
        <p className="m-0 text-[15px] font-semibold text-foreground-lighter">
          {nightLine(next, tz)}
        </p>
        <p className="m-0 text-[13px] text-brand" data-testid="next-raid-when">
          {whenLabel(next, now)}
        </p>
      </div>

      {pids.length === 0 ? (
        <p className="m-0 text-[13px] text-foreground">
          Nobody is on the raid team yet.
        </p>
      ) : !ready ? (
        loadFailed ? (
          <div
            data-testid="next-raid-answers-failed"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]"
          >
            <span className="text-error-text">
              Couldn&apos;t load the team&apos;s answers
            </span>
            <button
              type="button"
              onClick={() => {
                [signups, away].forEach((d) => {
                  if (d && d.status === 'failed') d.reload();
                });
              }}
              className={cn(
                'rounded-sm text-xs text-brand hover:underline',
                FOCUS,
              )}
            >
              Retry
            </button>
          </div>
        ) : (
          <p className="m-0 text-[13px] text-foreground">
            Loading the team&apos;s answers…
          </p>
        )
      ) : (
        <ul
          aria-label="Team answers"
          className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[13px]"
        >
          {COUNT_ORDER.filter((s) => counts[s] > 0).map((s) => (
            <li
              key={s}
              className="flex items-center gap-x-1.5 text-foreground-lighter"
            >
              <span
                aria-hidden="true"
                className={cn('h-2 w-2 rounded-full', STATUS_DOT[s])}
              />
              <span className="tabular-nums">{counts[s]}</span>
              <span className="text-foreground">{STATUS_LABEL[s]}</span>
            </li>
          ))}
        </ul>
      )}

      {state.noCard ? (
        <div className="flex flex-col items-start gap-y-1 rounded-xl border border-panel-line/80 bg-panel-deep p-3">
          <p className="m-0 text-[13px] text-foreground">
            Claim your spot on the roster to answer for yourself.
          </p>
          <GoLink
            goTo={goTo}
            to={{ page: Pages.Roster, target: { tab: 'team' } }}
          >
            Claim your spot on the roster
          </GoLink>
        </div>
      ) : (
        <div
          role="group"
          aria-label="My answer"
          data-testid="next-raid-answer"
          data-pending={pending ? 'true' : undefined}
          className={cn(
            'flex flex-col gap-y-2.5 rounded-xl border bg-panel-deep p-3.5',
            pending && state.open ? 'border-brand/60' : 'border-panel-line/80',
          )}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] text-foreground">My answer</span>
            {mine && ready && (
              <StatusChip
                status={mine.status}
                suffix={mine.away ? 'away' : undefined}
                title={mine.note || undefined}
              />
            )}
            {pending && ready && state.open && (
              <span className="text-[13px] font-semibold text-brand">
                You haven&apos;t answered
              </span>
            )}
            <span className="flex-1" />
            {stored && state.open && (
              <button
                type="button"
                onClick={() => answer(null)}
                className={cn(
                  'rounded-sm text-xs text-foreground hover:text-foreground-lighter hover:underline',
                  FOCUS,
                )}
              >
                Clear my answer
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SIGNUP_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={stored === s}
                disabled={!state.open}
                title={state.open ? undefined : state.reason}
                onClick={() => answer(s)}
                className={cn(
                  'h-8 rounded-lg border px-2.5 text-xs shadow-control transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  FOCUS,
                  stored === s
                    ? cn(STATUS_TONE[s], 'font-semibold')
                    : 'border-panel-line bg-panel text-foreground-lighter enabled:hover:border-brand/60 enabled:hover:bg-panel-raised',
                )}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          {!state.open && state.reason && (
            <p className="m-0 text-xs text-foreground">{state.reason}</p>
          )}
        </div>
      )}
      {refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-error-border/60 bg-error/10 px-3 py-2 text-[13px]"
        >
          <span className="text-error-text">{refusal}</span>
          <button
            type="button"
            onClick={() => {
              weeks.clearRefusal();
              config.clearRefusal();
            }}
            className={cn(
              'rounded-sm text-xs font-medium text-brand hover:underline',
              FOCUS,
            )}
          >
            Dismiss
          </button>
        </div>
      )}
    </Card>
  );
};

export default NextRaidCard;
