/**
 * [RoomFortyRecorder] Home: "Next raid". The next night that hasn't ended,
 * when it is, who is out or late, and posting out in one click. Posts go to
 * the signups document of the night's raid week (`sendPost`). The pure parts
 * (which night, the words, who to name) are in ../nextRaid.ts.
 */
import React from 'react';
import { Pages } from 'main/types';
import { nightsBetween, zoneOf, type Posted } from '../../calendar/model';
import { nightLine } from '../../calendar/format';
import { peopleFor, YOU_LINE } from '../../calendar/month/logic';
import PostControls from '../../calendar/month/PostControls';
import StatusChip from '../../calendar/StatusChip';
import {
  sendPost,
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
  LOOK_AHEAD_DAYS,
  myAnswerState,
  pickNextNight,
  whenLabel,
  whoIsOut,
} from '../nextRaid';
import { Card, CardError, CardLoading, FOCUS, GoLink } from './Card';
import type { CardProps } from './types';

const MINUTE = 60000;
const DAY = 86400000;

/** The clock, once a minute while the tab shows (posting closes at the start). */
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
                Add the weekly schedule and people can post out of any night.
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
  const players = team.data.players ?? {};
  const people = peopleFor(next, players, signups?.data, away.data);
  const out = whoIsOut(people);
  const mine = people.find((p) => p.pid === me.pid) ?? null;
  const ready = answersReady(signups?.status ?? 'loading', away.status);
  const loadFailed = signups?.status === 'failed' || away.status === 'failed';
  // Time away decides what "In" has to store, so posting waits for it too.
  const state = myAnswerState(
    next,
    me,
    now,
    ready ? 'ready' : loadFailed ? 'failed' : 'loading',
  );
  const tz = zoneOf(config.data);
  const post = (posted: Posted, reason: string) => {
    if (!mine || !me.discordId) return;
    sendPost(weeks, next, mine, posted, reason, me.discordId);
  };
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

      {people.length === 0 ? (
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
              Couldn&apos;t load who&apos;s out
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
            Loading who&apos;s out…
          </p>
        )
      ) : out.shown.length === 0 ? (
        <p className="m-0 text-[13px] text-foreground-lighter">
          Everyone is in.
        </p>
      ) : (
        <div className="flex flex-col items-start gap-y-1">
          <h3 className="m-0 text-[13px] font-normal text-foreground">
            Who&apos;s out
          </h3>
          <ul
            aria-label="Who's out"
            className="m-0 flex w-full list-none flex-col gap-y-1 p-0 text-[13px]"
          >
            {out.shown.map((p) => (
              <li key={p.pid} className="flex min-w-0 items-center gap-x-2">
                <StatusChip posted={p.posted} />
                <span className="shrink-0 text-foreground-lighter">
                  {p.name}
                </span>
                {p.away && (
                  <span className="shrink-0 text-xs text-foreground">
                    (time away)
                  </span>
                )}
                {p.note && (
                  <span
                    className="min-w-0 truncate text-xs text-foreground"
                    title={p.note}
                  >
                    {p.note}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {out.more > 0 && (
            <GoLink
              goTo={goTo}
              to={{
                page: Pages.Calendar,
                target: { tab: 'calendar', nightId: next.id },
              }}
            >
              {`+${out.more} more`}
            </GoLink>
          )}
        </div>
      )}

      {state.noCard ? (
        <div className="flex flex-col items-start gap-y-1 rounded-xl border border-panel-line/80 bg-panel-deep p-3">
          <p className="m-0 text-[13px] text-foreground">
            Claim your spot on the roster to post out.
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
          aria-label="My raid"
          data-testid="next-raid-answer"
          data-posted={ready ? mine?.posted : undefined}
          className="flex flex-col gap-y-2.5 rounded-xl border border-panel-line/80 bg-panel-deep p-3.5"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] text-foreground">My raid</span>
            {mine && ready && (
              <StatusChip
                posted={mine.posted}
                label={YOU_LINE[mine.posted]}
                suffix={mine.away ? 'time away' : undefined}
                title={mine.note || undefined}
              />
            )}
          </div>
          <PostControls
            nightId={next.id}
            me={ready ? mine : null}
            enabled={state.open && !!me.discordId}
            onPost={post}
          />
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
