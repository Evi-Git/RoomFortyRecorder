// [RoomFortyRecorder] Calendar page, Attendance tab (wave 4): who came to
// which raid night, from our logs (GET /attendance), against the roster.
// Everyone with calendarView sees the whole team; officers can also mark a
// player's night There, Out or No-show. The pure parts (ranges, rate, rows, cell
// words) are in logic.ts; the report loads through useAttendance.ts.
import Spinner from 'renderer/components/Spinner/Spinner';
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { SimpleSelect } from '../../components/Select/SimpleSelect';
import { settingsButtonClass } from '../../components/SettingsCard/SettingsCard';
import { cn } from '../../components/utils';
import { timeOfDay } from '../../clock';
import { local, PREF } from '../../prefs';
import { fieldClass } from '../../roster/team/look';
import { useCalendarContext } from '../context';
import { AttendanceMark, AttendanceNight, setMark, zoneOf } from '../model';
import AttendanceTable from './AttendanceTable';
import Notes, { Legend, Unseen } from './AttendanceNotes';
import {
  buildRows,
  CustomRange,
  customProblem,
  isRangeKey,
  isSortKey,
  newestFirst,
  RANGES,
  RangeKey,
  rangeFor,
  SORTS,
  SortKey,
  unseen,
} from './logic';
import { useAttendance } from './useAttendance';

const isCustom = (v: unknown): v is CustomRange =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as CustomRange).from === 'string' &&
  typeof (v as CustomRange).to === 'string';

const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const AttendanceTab = () => {
  const { config, team, me, active, now } = useCalendarContext();
  const [rangeKey, setRangeKeyState] = React.useState<RangeKey>(() => {
    const saved = local.getString(PREF.calendarAttendanceRange, '4w');
    return isRangeKey(saved) ? saved : '4w';
  });
  const [custom, setCustomState] = React.useState<CustomRange>(() =>
    local.getJson(
      PREF.calendarAttendanceCustom,
      { from: ymd(now - 28 * 86400000), to: ymd(now) },
      isCustom,
    ),
  );
  const [sort, setSortState] = React.useState<SortKey>(() => {
    const saved = local.getString(PREF.calendarAttendanceSort, 'role');
    return isSortKey(saved) ? saved : 'role';
  });
  const setRange = (key: RangeKey) => {
    setRangeKeyState(key);
    local.setString(PREF.calendarAttendanceRange, key);
  };
  const setCustom = (next: CustomRange) => {
    setCustomState(next);
    local.setJson(PREF.calendarAttendanceCustom, next);
  };
  const setSort = (key: SortKey) => {
    setSortState(key);
    local.setString(PREF.calendarAttendanceSort, key);
  };

  const tz = zoneOf(config.data);
  const range = React.useMemo(
    () => rangeFor(rangeKey, now, custom, tz),
    [rangeKey, now, custom, tz],
  );
  const customError = rangeKey === 'custom' ? customProblem(custom) : null;
  // A custom range is cut at midnight in the guild's zone, so it waits for
  // the config (the zone) before asking.
  const zoneReady = rangeKey !== 'custom' || config.status === 'ready';
  const { state, reload } = useAttendance(
    range,
    active && zoneReady,
    me.discordId,
  );

  // When the officers' marks change (saved here, or by someone else), ask the
  // server again once nothing is waiting to be saved: its report carries the
  // marks (the table already shows them from the live config meanwhile).
  const marksKey = JSON.stringify(config.data.marks ?? {});
  const seenMarks = React.useRef<string | null>(null);
  const { saving } = config;
  const configReady = config.status === 'ready';
  // Marks are saved in the calendar: no marking until it has loaded.
  const canMark = me.calendarEdit && configReady;
  React.useEffect(() => {
    if (!configReady || saving) return;
    const before = seenMarks.current;
    seenMarks.current = marksKey;
    // The first look is what the first request already saw.
    if (before !== null && before !== marksKey) reload();
  }, [configReady, saving, marksKey, reload]);
  const onMark = (
    night: AttendanceNight,
    pid: string,
    mark: AttendanceMark | null,
  ) => {
    if (!night.nightId) return;
    config.send(setMark(night.nightId, pid, mark));
  };

  const nights = React.useMemo(
    () => newestFirst(state.report?.nights ?? []),
    [state.report],
  );
  const groups = React.useMemo(
    () => buildRows(team.data, nights, sort, config.data.marks),
    [team.data, nights, sort, config.data.marks],
  );

  const toolbar = (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <div
        role="radiogroup"
        aria-label="Range"
        className="flex flex-wrap gap-1.5"
      >
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            role="radio"
            aria-checked={rangeKey === r.key}
            onClick={() => setRange(r.key)}
            className={cn(
              'h-8 rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
              rangeKey === r.key
                ? 'border-brand bg-panel-raised text-foreground-lighter'
                : 'border-panel-line text-foreground hover:text-foreground-lighter',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      {rangeKey === 'custom' && (
        <div className="flex items-end gap-2">
          <label className="grid gap-1 text-xs text-foreground">
            From
            <input
              type="date"
              className={cn(fieldClass, 'w-40 [color-scheme:dark]')}
              value={custom.from}
              onChange={(e) => setCustom({ ...custom, from: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-xs text-foreground">
            To
            <input
              type="date"
              className={cn(fieldClass, 'w-40 [color-scheme:dark]')}
              value={custom.to}
              onChange={(e) => setCustom({ ...custom, to: e.target.value })}
            />
          </label>
        </div>
      )}
      <div className="ml-auto flex items-center gap-3">
        <div className="flex items-center gap-2 text-xs text-foreground">
          <span>Order by</span>
          <SimpleSelect
            aria-label="Order players by"
            value={sort}
            onChange={(v) => isSortKey(v) && setSort(v)}
            options={SORTS.map((s) => ({ value: s.key, label: s.label }))}
            className="h-8 w-28 rounded-md bg-panel-raised"
          />
        </div>
        <Button
          variant="ghost"
          size="xs"
          className={settingsButtonClass}
          aria-label="Refresh attendance"
          disabled={!range || state.status === 'loading'}
          onClick={reload}
        >
          {state.status === 'loading' ? (
            <Spinner size={14} decorative className="mr-1" />
          ) : (
            <RefreshCw size={13} className="mr-1" />
          )}
          Refresh
        </Button>
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (state.status === 'old') {
    body = (
      <EmptyState>
        Attendance needs the guild server update. Ask whoever runs the server to
        update it, then press Refresh.
      </EmptyState>
    );
  } else if (customError) {
    body = <EmptyState>{customError}</EmptyState>;
  } else if (rangeKey === 'custom' && config.status === 'loading') {
    body = <LoadingState label="Loading the calendar…" />;
  } else if (rangeKey === 'custom' && config.status === 'failed') {
    body = (
      <ErrorState
        error={config.error ?? 'Could not load'}
        what="Couldn't load the calendar"
        onRetry={config.reload}
      />
    );
  } else if (team.status === 'loading') {
    body = <LoadingState label="Loading the raid team…" />;
  } else if (team.status === 'failed') {
    body = (
      <ErrorState
        error={team.error ?? 'Could not load'}
        what="Couldn't load the raid team"
        onRetry={team.reload}
      />
    );
  } else if (state.status === 'failed') {
    body = (
      <ErrorState
        error={state.error}
        what="Couldn't load attendance"
        onRetry={reload}
      />
    );
  } else if (!state.report) {
    body =
      state.status === 'idle' ? (
        <EmptyState>Pick a range to see who came.</EmptyState>
      ) : (
        <LoadingState label="Working out who came…" shape="table" />
      );
  } else if (state.report.nights.length === 0) {
    body = (
      <EmptyState>
        No raid nights or pulls in this range. Try a longer one.
      </EmptyState>
    );
  } else if (groups.length === 0) {
    body = (
      <EmptyState>
        The raid team is empty. Add players on the Roster page first.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <Legend />
        <AttendanceTable
          groups={groups}
          nights={nights}
          team={team.data}
          marks={config.data.marks}
          canMark={canMark}
          now={now}
          from={state.report.from}
          starts={state.report.starts}
          onMark={onMark}
        />
        {me.calendarEdit && config.status === 'failed' && (
          <ErrorState
            compact
            what="Couldn't load the calendar, so marking is off"
            error={config.error ?? 'Could not load'}
            onRetry={config.reload}
          />
        )}
        {canMark && (
          <p className="m-0 text-[12px] text-foreground">
            Officers: click a cell of a night that has started to mark it There,
            Out or No-show.
          </p>
        )}
        {canMark && (
          <Unseen
            list={unseen(nights, team.data, config.data.marks)}
            onNoShow={(night, pid) => onMark(night, pid, 'noshow')}
          />
        )}
        <Notes nights={nights} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-y-4">
      {toolbar}
      {state.report && state.status !== 'idle' && (
        <p
          role="status"
          className="m-0 text-xs text-foreground"
          data-testid="attendance-updated"
        >
          {state.status === 'loading' ? 'Updating… ' : ''}
          Worked out from our logs at {timeOfDay(state.report.computedAt)}.
        </p>
      )}
      {body}
    </div>
  );
};

export default AttendanceTab;
