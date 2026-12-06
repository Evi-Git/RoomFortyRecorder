// [RoomFortyRecorder] Calendar page, Calendar tab (wave 4): the month grid
// with every raid night, one night's detail and my answer, signing up for
// several nights at once, and time away. The rules live in logic.ts.
import React from 'react';
import { Pages } from 'main/types';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { useGoTo } from '../../nav/goTo';
import { addMonths, dateKey } from '../../logs/nightCalendar';
import { PREF, session } from '../../prefs';
import { useCalendarContext } from '../context';
import {
  addAway,
  CALENDAR_LIMITS,
  newCalendarId,
  nightById,
  nightsBetween,
  removeAway,
  SignupStatus,
  zoneOf,
  zonedDate,
  Night,
} from '../model';
import { cleanNote, guildTime, zoneAbbr } from '../format';
import { sendAnswer, useSignupsWeeks } from '../useCalendar';
import AwaySection from './AwaySection';
import BulkPanel from './BulkPanel';
import MonthGrid, { NightInfo } from './MonthGrid';
import NightDetail from './NightDetail';
import {
  awayRows,
  bulkOps,
  countStatuses,
  defaultNightId,
  eligibleIds,
  endAwayOps,
  monthKeyOf,
  localDateOf,
  monthView,
  pickReason,
  signupsReason,
  myAnswerAccess,
  nightsByDate,
  nightsInMonth,
  peopleFor,
  pruneSelection,
  sortedPlayers,
  toggleSelected,
  weeksOf,
} from './logic';
import { BUTTON_LABEL } from './labels';

const MonthTab = () => {
  const { config, away, team, me, now, nightTarget, takeNightTarget, showTab } =
    useCalendarContext();
  const goTo = useGoTo();
  const tz = zoneOf(config.data);
  // The guild's date matches time away; the grid uses the viewer's own date.
  const today = zonedDate(now, tz);
  const localToday = localDateOf(now);

  const [monthKey, setMonth] = React.useState(() => {
    const saved = session.getString(PREF.calendarMonth, '');
    return /^\d{4}-\d{2}-01$/.test(saved)
      ? saved
      : monthKeyOf(dateKey(new Date()));
  });
  React.useEffect(() => {
    session.setString(PREF.calendarMonth, monthKey);
  }, [monthKey]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [bulk, setBulk] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = React.useState<SignupStatus>('present');
  const [bulkNote, setBulkNote] = React.useState('');
  const [bulkPid, setBulkPid] = React.useState<string | null>(null);
  const [bulkMessage, setBulkMessage] = React.useState('');

  const view = monthView(monthKey);
  const nights = nightsBetween(config.data, view.fromMs, view.toMs);
  const byDate = nightsByDate(nights);
  const weeks = useSignupsWeeks(weeksOf(nights));
  const players = team.data.players;

  // A night to open from Home (a page target): its month, then selected.
  const [seenTarget, setSeenTarget] = React.useState<string | null>(null);
  // Forget it once taken, so the same night can be opened again from Home.
  if (!nightTarget && seenTarget !== null) setSeenTarget(null);
  if (nightTarget && nightTarget !== seenTarget && config.status === 'ready') {
    setSeenTarget(nightTarget);
    const target = nightById(config.data, nightTarget);
    setMonth(
      monthKeyOf(
        target ? localDateOf(target.startAt) : nightTarget.slice(0, 10),
      ),
    );
    setSelected(nightTarget);
    setBulk(false);
  }
  React.useEffect(() => {
    if (nightTarget && config.status === 'ready') takeNightTarget();
  }, [nightTarget, config.status, takeNightTarget]);

  const inMonth = nightsInMonth(nights, monthKey);
  const statusOf = (night: Night) => weeks.byWeek[night.week]?.status;
  const reasonOf = (night: Night) => signupsReason(statusOf(night));
  const pickable = (night: Night) => !pickReason(night, now, statusOf(night));
  const selectedNight: Night | null =
    nights.find((n) => n.id === selected) ??
    nights.find((n) => n.id === defaultNightId(inMonth, now)) ??
    null;

  const info = (night: Night): NightInfo => {
    const doc = weeks.byWeek[night.week];
    const people = peopleFor(night, players, doc?.data, away.data);
    const mine = me.pid ? people.find((p) => p.pid === me.pid) : null;
    return {
      mine: mine ? { status: mine.status, away: mine.away } : null,
      counts: countStatuses(people),
    };
  };

  const goToRoster = () =>
    goTo({ page: Pages.Roster, target: { tab: 'team' } });

  if (config.status === 'loading') {
    return <LoadingState label="Loading the calendar…" />;
  }
  if (config.status === 'failed') {
    return (
      <ErrorState
        error={config.error ?? 'unknown'}
        what="Couldn't load the calendar"
        onRetry={config.reload}
      />
    );
  }
  // Without the raid team the grid would say "no players yet" / "claim your spot".
  if (team.status === 'loading') {
    return <LoadingState label="Loading the raid team…" />;
  }
  if (team.status === 'failed') {
    return (
      <ErrorState
        error={team.error ?? 'unknown'}
        what="Couldn't load the raid team"
        onRetry={team.reload}
      />
    );
  }
  if (
    Object.keys(config.data.schedules).length === 0 &&
    Object.keys(config.data.extra).length === 0
  ) {
    return (
      <EmptyState
        action={
          me.calendarEdit ? (
            <Button size="sm" onClick={() => showTab('schedule')}>
              Open the Schedule tab
            </Button>
          ) : undefined
        }
      >
        {me.calendarEdit
          ? 'No raid nights yet. Set them on the Schedule tab.'
          : 'No raid nights yet. An officer sets them on the Schedule tab.'}
      </EmptyState>
    );
  }

  const canSend = !!me.discordId;
  const answer = (
    night: Night,
    pid: string,
    status: SignupStatus | null,
    note: string,
  ) => {
    if (!me.discordId) return;
    sendAnswer(weeks, night, pid, status, me.discordId, note);
  };

  const detailAccess = (night: Night) => {
    const access = myAnswerAccess(night, now, me);
    const locked = reasonOf(night);
    return locked && access.ok ? { ok: false, reason: locked } : access;
  };

  const cardList = sortedPlayers(players).map(([pid, p]) => ({
    pid,
    name: p.name,
  }));
  const mineList = cardList.filter((p) => p.pid === me.pid);

  // ---- bulk signup
  const validPicked = pruneSelection(picked, nights.filter(pickable), now);
  const pickedNights = nights.filter((n) => validPicked.includes(n.id));
  let bulkTarget: string | null = me.pid;
  if (me.calendarEdit) {
    bulkTarget =
      bulkPid && players[bulkPid]
        ? bulkPid
        : (me.pid ?? cardList[0]?.pid ?? null);
  }
  let bulkReason = '';
  if (!me.pid && !me.calendarEdit) {
    bulkReason = 'Claim your spot on the roster first.';
  } else if (!canSend) {
    bulkReason = 'Signing in…';
  } else if (!bulkTarget) {
    bulkReason = 'There is no player to sign up yet.';
  } else if (validPicked.length === 0) {
    bulkReason = 'Pick at least one upcoming night.';
  }
  const applyBulk = () => {
    if (!me.discordId || !bulkTarget || bulkReason) return;
    const ops = bulkOps(
      pickedNights,
      bulkTarget,
      bulkStatus,
      me.discordId,
      bulkNote,
      now,
    );
    Object.entries(ops).forEach(([week, list]) => {
      weeks.byWeek[week]?.send(list, { docId: week });
    });
    setBulkMessage(
      `Signed up for ${pickedNights.length} night${pickedNights.length === 1 ? '' : 's'} as ${BUTTON_LABEL[bulkStatus]}.`,
    );
    setPicked([]);
  };
  const startBulk = () => {
    setBulk(true);
    setPicked([]);
    setBulkMessage('');
  };
  const clickNight = (night: Night) => {
    if (bulk) {
      if (pickable(night)) {
        setPicked(toggleSelected(validPicked, night.id));
        setBulkMessage('');
      }
      return;
    }
    setSelected(night.id);
  };

  // ---- time away
  const rows = awayRows(away.data, players, me, today);
  const awayPlayers = me.calendarEdit ? cardList : mineList;
  let addReason = '';
  if (!me.pid && !me.calendarEdit) {
    addReason = 'Claim your spot on the roster first.';
  } else if (!canSend) {
    addReason = 'Signing in…';
  } else if (away.status !== 'ready') {
    addReason = 'Loading time away…';
  }
  const guildZone = guildTime(now, tz) ? zoneAbbr(now, tz) : '';

  return (
    <div className="flex flex-col gap-y-4">
      {weeks.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{weeks.refusal}</span>
          <Button variant="ghost" size="xs" onClick={weeks.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      {!me.pid && (
        <div
          role="note"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-brand/60 bg-panel px-3 py-2 text-sm"
        >
          <span className="text-foreground-lighter">
            Claim your spot on the roster to sign up.
          </span>
          <Button size="sm" variant="outline" onClick={goToRoster}>
            Open Raid team
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
        <div className="min-w-0 xl:flex-1">
          <MonthGrid
            monthKey={monthKey}
            weeks={view.weeks}
            byDate={byDate}
            tz={tz}
            today={localToday}
            now={now}
            selectedId={selectedNight?.id ?? null}
            picked={bulk ? validPicked : null}
            pickReason={(n) => pickReason(n, now, statusOf(n))}
            info={info}
            onSelect={clickNight}
            onMonth={(delta) =>
              setMonth(
                delta === 0
                  ? monthKeyOf(localToday)
                  : addMonths(monthKey, delta),
              )
            }
            actions={
              bulk ? null : (
                <Button size="xs" variant="outline" onClick={startBulk}>
                  Sign up for several nights
                </Button>
              )
            }
          />
          {weeks.loading && (
            <p
              className="m-0 mt-1 text-xs text-foreground"
              data-state="loading"
            >
              Loading answers…
            </p>
          )}
        </div>
        <div className="min-w-0 xl:w-[360px] xl:shrink-0">
          {bulk ? (
            <BulkPanel
              count={validPicked.length}
              monthCount={eligibleIds(inMonth.filter(pickable), now).length}
              status={bulkStatus}
              note={bulkNote}
              players={cardList}
              pid={bulkTarget}
              canPickPlayer={me.calendarEdit}
              message={bulkMessage}
              canApply={!bulkReason}
              reason={bulkReason}
              onStatus={setBulkStatus}
              onNote={setBulkNote}
              onPid={setBulkPid}
              onAllMonth={() =>
                setPicked(eligibleIds(inMonth.filter(pickable), now))
              }
              onNone={() => setPicked([])}
              onApply={applyBulk}
              onDone={() => setBulk(false)}
            />
          ) : selectedNight ? (
            <NightDetail
              night={selectedNight}
              tz={tz}
              people={peopleFor(
                selectedNight,
                players,
                weeks.byWeek[selectedNight.week]?.data,
                away.data,
              )}
              myPid={me.pid}
              access={detailAccess(selectedNight)}
              canEditAll={me.calendarEdit}
              cancelNote={config.data.cancelled[selectedNight.id]?.note ?? ''}
              canSend={canSend}
              signupsProblem={reasonOf(selectedNight)}
              onRetry={
                statusOf(selectedNight) === 'failed' ? weeks.reload : undefined
              }
              onAnswer={(pid, status, note) =>
                answer(selectedNight, pid, status, note)
              }
            />
          ) : (
            <EmptyState>
              No raid nights in this month. Pick another month.
            </EmptyState>
          )}
        </div>
      </div>
      {away.status === 'failed' ? (
        <ErrorState
          error={away.error ?? 'unknown'}
          what="Couldn't load time away"
          onRetry={away.reload}
        />
      ) : (
        <AwaySection
          rows={rows}
          today={today}
          players={awayPlayers}
          defaultPid={me.pid}
          canPickPlayer={me.calendarEdit}
          canAdd={!addReason && awayPlayers.length > 0}
          addReason={addReason}
          canChange={canSend && away.status === 'ready'}
          canRemove={(r) => me.calendarEdit || r.pid === me.pid}
          onAdd={({ pid, from, to, note }) => {
            if (!me.discordId) return;
            away.send(
              addAway(newCalendarId('a'), {
                pid,
                from,
                to,
                ...(cleanNote(note, CALENDAR_LIMITS.note)
                  ? { note: cleanNote(note, CALENDAR_LIMITS.note) }
                  : {}),
                by: me.discordId,
              }),
            );
          }}
          onRemove={(id) => away.send(removeAway(id))}
          onEnd={(row) => {
            if (!me.discordId) return;
            away.send(endAwayOps(row, today, me.discordId));
          }}
          upcomingMine={rows.filter((r) => r.mine).length}
          guildZone={guildZone}
        />
      )}
    </div>
  );
};

export default MonthTab;
