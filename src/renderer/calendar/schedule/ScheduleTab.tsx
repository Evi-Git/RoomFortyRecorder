// [RoomFortyRecorder] Calendar page, Schedule tab (wave 4, officers only):
// the guild's time zone, the weekly raid schedules, and the next eight weeks
// of nights (cancel, restore, one-offs). Everything goes through the live
// `calendar/config` document with the op builders in model.ts; the server
// refuses what an officer may not do and its message shows in the page
// banner. Pure parts (forms, checks, wording) are in logic.ts.
import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { SimpleSelect } from '../../components/Select/SimpleSelect';
import {
  SettingRow,
  settingsButtonClass,
  SettingsSection,
  useScopedIds,
} from '../../components/SettingsCard/SettingsCard';
import { StatusPill } from '../../components/StatusPill/StatusPill';
import { cn } from '../../components/utils';
import { shortNight } from '../../clock';
import ConfirmDialog from '../../roster/team/ConfirmDialog';
import { useCalendarContext } from '../context';
import { guildTime, nightLine, zoneAbbr } from '../format';
import {
  addDays,
  addExtraNight,
  addSchedule,
  cancelNight,
  endSchedule,
  extraNightId,
  newCalendarId,
  Night,
  nightsBetween,
  removeExtraNight,
  Schedule,
  setTimeZone,
  uncancelNight,
  zonedDate,
  zoneOf,
} from '../model';
import ScheduleDialog from './ScheduleDialog';
import {
  CancelNightDialog,
  EndScheduleDialog,
  ExtraNightDialog,
} from './NightDialogs';
import {
  daysText,
  difficultyLabel,
  editOps,
  extraBody,
  kindOf,
  recentExtraCount,
  runningCount,
  splitSchedules,
  timeSpan,
  viewerZone,
  weeksAheadRange,
  zoneChoices,
} from './logic';

const WEEKS_AHEAD = 8;

const Pill = ({
  children,
  tone = 'plain',
}: {
  children: React.ReactNode;
  tone?: 'plain' | 'brand' | 'error';
}) => (
  <StatusPill size="xs" tone={tone === 'plain' ? 'neutral' : tone}>
    {children}
  </StatusPill>
);

const ScheduleRow = ({
  sid,
  schedule,
  today,
  tz,
  now,
  onEdit,
  onEnd,
}: {
  sid: string;
  schedule: Schedule;
  today: string;
  tz: string;
  now: number;
  onEdit?: (sid: string, schedule: Schedule) => void;
  onEnd?: (sid: string, schedule: Schedule) => void;
}) => {
  const kind = kindOf(schedule, today);
  const abbr = zoneAbbr(now, tz);
  const heading = schedule.title || difficultyLabel(schedule.difficultyId);
  return (
    <li
      aria-label={`${heading}, ${daysText(schedule.days)}`}
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-[18px] py-3"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-foreground-lighter">
            {heading}
          </span>
          {heading !== difficultyLabel(schedule.difficultyId) && (
            <Pill>{difficultyLabel(schedule.difficultyId)}</Pill>
          )}
          {kind === 'upcoming' && <Pill tone="brand">Upcoming</Pill>}
          {kind === 'current' && schedule.until !== null && (
            <Pill tone="brand">Ends {shortNight(schedule.until)}</Pill>
          )}
        </div>
        <div className="mt-0.5 text-[13px] text-foreground">
          {daysText(schedule.days)} · {timeSpan(schedule.start, schedule.end)}{' '}
          {abbr}
        </div>
        <div className="text-[12px] text-foreground">
          From {shortNight(schedule.from)}
          {schedule.until !== null
            ? `, until ${shortNight(schedule.until)}`
            : ''}
        </div>
      </div>
      {onEdit && onEnd && (
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="xs"
            className={settingsButtonClass}
            aria-label={`Edit ${heading}, ${daysText(schedule.days)}`}
            onClick={() => onEdit(sid, schedule)}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className={settingsButtonClass}
            aria-label={`End ${heading}, ${daysText(schedule.days)}`}
            onClick={() => onEnd(sid, schedule)}
          >
            End
          </Button>
        </div>
      )}
    </li>
  );
};

const ScheduleTab = () => {
  const { config, me, now } = useCalendarContext();
  const id = useScopedIds();
  const tz = zoneOf(config.data);
  const today = zonedDate(now, tz);
  const tomorrow = addDays(today, 1);
  const abbr = zoneAbbr(now, tz);

  const [dialog, setDialog] = React.useState<
    { sid: string; schedule: Schedule } | 'add' | null
  >(null);
  const [ending, setEnding] = React.useState<{
    sid: string;
    schedule: Schedule;
  } | null>(null);
  const [extraOpen, setExtraOpen] = React.useState(false);
  // The dialogs hold the schedule as it was when they opened. When someone
  // else changes it meanwhile, saving that copy would double the nights or
  // bring an ended schedule back.
  const staleSince = (open: { sid: string; schedule: Schedule } | null) =>
    !!open &&
    JSON.stringify(config.data.schedules?.[open.sid]) !==
      JSON.stringify(open.schedule);
  const reopen = (sid: string) => {
    const schedule = config.data.schedules?.[sid];
    return schedule ? { sid, schedule } : null;
  };
  const [cancelling, setCancelling] = React.useState<Night | null>(null);
  const [removing, setRemoving] = React.useState<Night | null>(null);
  const [showPast, setShowPast] = React.useState(false);

  const { schedules, extra, cancelled } = config.data;
  const { active, past } = React.useMemo(
    () => splitSchedules(schedules, today),
    [schedules, today],
  );

  // From the start of today (guild time), so tonight stays in the list.
  const nights = React.useMemo(() => {
    const { from, to } = weeksAheadRange(today, tz, WEEKS_AHEAD);
    return nightsBetween(config.data, from, to);
  }, [config.data, today, tz]);

  if (config.status === 'loading') {
    return <LoadingState label="Loading the schedule…" />;
  }
  if (config.status === 'failed') {
    return (
      <ErrorState
        error={config.error ?? 'Could not load'}
        what="Couldn't load the calendar"
        onRetry={config.reload}
      />
    );
  }

  const send = config.send;
  const viewer = viewerZone();
  const groups = zoneChoices(tz, viewer);
  const zoneLabel = `${abbr}, ${tz}`;
  const scheduleCount = runningCount(schedules, today);
  const extraCount = recentExtraCount(extra, today);
  const status = config.offline
    ? 'Offline, retrying…'
    : config.saving
      ? 'Saving…'
      : '';

  const rowProps = { today, tz, now };
  return (
    <div className="flex max-w-4xl flex-col gap-y-6">
      {status && (
        <p role="status" className="m-0 text-xs text-foreground">
          {status}
        </p>
      )}

      <SettingsSection title="Time zone">
        <SettingRow
          label="Guild time zone"
          htmlFor={id('calendar-tz')}
          help={
            <>
              Raid times are kept in this zone, so an 8:00 PM raid stays at 8:00
              PM when clocks change. Everyone sees their own clock. Changing it
              moves every night, past ones too. It is {guildClock(now, tz)}{' '}
              there now.
            </>
          }
        >
          <SimpleSelect
            id={id('calendar-tz')}
            aria-label="Guild time zone"
            value={tz}
            onChange={(next) => send(setTimeZone(next))}
            groups={groups.map((g) => ({
              label: g.group,
              options: g.zones.map(([value, label]) => ({ value, label })),
            }))}
            className="w-64"
          />
        </SettingRow>
      </SettingsSection>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 font-display text-lg font-bold text-foreground-lighter">
            Raid schedules
          </h2>
          <Button
            variant="ghost"
            size="xs"
            className={settingsButtonClass}
            onClick={() => setDialog('add')}
          >
            <Plus size={14} className="mr-1" /> Add schedule
          </Button>
        </div>
        {active.length === 0 ? (
          <EmptyState>
            No raid schedule yet. Add one to put nights on the calendar.
          </EmptyState>
        ) : (
          <ul
            aria-label="Raid schedules"
            className="m-0 list-none divide-y divide-panel-line rounded-lg border border-panel-line bg-panel p-0"
          >
            {active.map(([sid, schedule]) => (
              <ScheduleRow
                key={sid}
                sid={sid}
                schedule={schedule}
                {...rowProps}
                onEdit={(id, s) => setDialog({ sid: id, schedule: s })}
                onEnd={(id, s) => setEnding({ sid: id, schedule: s })}
              />
            ))}
          </ul>
        )}
        {past.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={showPast}
              onClick={() => setShowPast((v) => !v)}
              className="text-sm text-foreground hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
            >
              {showPast ? '▾' : '▸'} Past schedules ({past.length})
            </button>
            {showPast && (
              <ul
                aria-label="Past schedules"
                className="m-0 mt-2 list-none divide-y divide-panel-line rounded-lg border border-panel-line bg-panel p-0"
              >
                {past.map(([sid, schedule]) => (
                  <ScheduleRow
                    key={sid}
                    sid={sid}
                    schedule={schedule}
                    {...rowProps}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 font-display text-lg font-bold text-foreground-lighter">
            Upcoming nights
          </h2>
          <Button
            variant="ghost"
            size="xs"
            className={settingsButtonClass}
            onClick={() => setExtraOpen(true)}
          >
            <Plus size={14} className="mr-1" /> Add a one-off night
          </Button>
        </div>
        <p className="m-0 text-[13px] text-foreground">
          The next {WEEKS_AHEAD} weeks. Cancelling keeps the post outs already
          given; Restore puts the night back.
        </p>
        {nights.length === 0 ? (
          <EmptyState>No nights in the next {WEEKS_AHEAD} weeks.</EmptyState>
        ) : (
          <ul
            aria-label="Upcoming nights"
            className="surface-card m-0 list-none divide-y divide-panel-line overflow-hidden p-0"
          >
            {nights.map((night) => {
              const oneOff = night.scheduleId === null;
              const entry = cancelled[night.id];
              const line = nightLine(night, tz);
              return (
                <li
                  key={night.id}
                  data-night={night.id}
                  aria-label={`${line}${night.cancelled ? ', cancelled' : ''}`}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-[18px] py-2.5"
                >
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'flex flex-wrap items-center gap-2 text-sm',
                        night.cancelled
                          ? 'text-foreground line-through decoration-foreground/50'
                          : 'text-foreground-lighter',
                      )}
                    >
                      <span>{line}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-foreground">
                      {night.title !== difficultyLabel(night.difficultyId) && (
                        <Pill>{difficultyLabel(night.difficultyId)}</Pill>
                      )}
                      {oneOff && <Pill tone="brand">One-off</Pill>}
                      {night.cancelled && <Pill tone="error">Cancelled</Pill>}
                      {night.cancelled && entry?.note && (
                        <span>&ldquo;{entry.note}&rdquo;</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {night.cancelled ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        className={settingsButtonClass}
                        aria-label={`Restore ${line}`}
                        onClick={() => send(uncancelNight(night.id))}
                      >
                        Restore
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="xs"
                        className={settingsButtonClass}
                        disabled={!me.discordId}
                        title={
                          me.discordId
                            ? undefined
                            : 'Sign in with Discord to cancel a night'
                        }
                        aria-label={`Cancel ${line}`}
                        onClick={() => setCancelling(night)}
                      >
                        Cancel
                      </Button>
                    )}
                    {oneOff && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className={settingsButtonClass}
                        aria-label={`Remove ${line}`}
                        onClick={() => setRemoving(night)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ScheduleDialog
        open={dialog !== null}
        editing={dialog && dialog !== 'add' ? dialog : null}
        today={today}
        tomorrow={tomorrow}
        scheduleCount={scheduleCount}
        zoneLabel={zoneLabel}
        onAdd={(body, from) =>
          send(addSchedule(newCalendarId('s'), { ...body, from }))
        }
        onChange={(sid, old, body, from) => send(editOps(sid, old, body, from))}
        onClose={() => setDialog(null)}
        stale={dialog !== 'add' && staleSince(dialog)}
        onReload={() =>
          dialog && dialog !== 'add' && setDialog(reopen(dialog.sid))
        }
      />
      <EndScheduleDialog
        schedule={ending?.schedule ?? null}
        today={today}
        onEnd={(until) => ending && send(endSchedule(ending.sid, until))}
        onClose={() => setEnding(null)}
        stale={staleSince(ending)}
        onReload={() => ending && setEnding(reopen(ending.sid))}
      />
      <ExtraNightDialog
        open={extraOpen}
        today={today}
        extraCount={extraCount}
        zoneLabel={zoneLabel}
        onAdd={(form) =>
          send(addExtraNight(extraNightId(form.date), extraBody(form)))
        }
        onClose={() => setExtraOpen(false)}
      />
      <CancelNightDialog
        label={cancelling ? nightLine(cancelling, tz) : null}
        onCancel={(note) =>
          cancelling &&
          me.discordId &&
          send(cancelNight(cancelling.id, me.discordId, Date.now(), note))
        }
        onClose={() => setCancelling(null)}
      />
      <ConfirmDialog
        open={removing !== null}
        title="Remove this one-off night?"
        confirmLabel="Remove night"
        danger
        onConfirm={() => removing && send(removeExtraNight(removing.id))}
        onClose={() => setRemoving(null)}
      >
        {removing && (
          <>
            {nightLine(removing, tz)}. Post outs for it stay in the week&apos;s
            records, but the night disappears from the calendar.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
};

/** "8:14 PM ET": the clock in the guild's zone. */
const guildClock = (now: number, tz: string): string =>
  guildTime(now, tz) ||
  `${new Date(now).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} ${zoneAbbr(now, tz)}`;

export default ScheduleTab;
