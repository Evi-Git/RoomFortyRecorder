// [RoomFortyRecorder] Calendar, Attendance tab: the table (wave 4). Players
// are rows, nights are columns (newest first), each cell a coloured mark with
// a letter (so colour is never the only signal). Officers can click a cell of
// a past night to set or clear a There / Out / No-show mark.
import React from 'react';
import { Button } from '../../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../components/Popover/Popover';
import { cn } from '../../components/utils';
import { dayLabel, monthDay, weekdayShort } from '../../clock';
import { classColor } from '../../roster/team/look';
import { mainOf, RosterData } from '../../roster/model';
import {
  AttendanceMark,
  AttendanceNight,
  AttendancePlayer,
  AttendanceReport,
  AttendanceResult,
  CalendarConfig,
} from '../model';
import {
  cellTitle,
  difficultyShort,
  effective,
  markable,
  MARK_CHOICES,
  nightWords,
  RESULT_GLYPH,
  RowGroup,
  rateCell,
  Row,
} from './logic';

export const RESULT_TONE: Record<AttendanceResult, string> = {
  attended: 'border-success-border bg-success/25 text-foreground-lighter',
  benched: 'border-brand/60 bg-brand/15 text-foreground-lighter',
  excused:
    'border-blue-accent-border bg-blue-accent/15 text-foreground-lighter',
  noshow: 'border-error-border bg-error/20 text-error-text',
  pending: 'border-warning-border bg-warning/15 text-foreground-lighter',
  unknown: 'border-panel-line bg-panel-deep text-foreground',
  upcoming: 'border-dashed border-panel-line text-foreground',
};

/** The little box: used in the cells and the legend. */
export const ResultMark = ({
  result,
  marked = false,
  muted = false,
}: {
  result: AttendanceResult;
  marked?: boolean;
  muted?: boolean;
}) => (
  <span
    data-result={result}
    aria-hidden="true"
    className={cn(
      'relative inline-flex h-7 w-7 items-center justify-center rounded-md border text-xs font-semibold leading-none',
      // A night with nobody expected reads quieter (the plain "no logs" look).
      RESULT_TONE[muted ? 'unknown' : result],
    )}
  >
    {RESULT_GLYPH[result]}
    {marked && (
      <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-panel bg-brand" />
    )}
  </span>
);

const nameColor = (team: RosterData, pid: string): string | undefined => {
  const cid = mainOf(team, pid);
  const cls = cid ? team.chars[cid]?.class : '';
  return cls ? classColor(cls) : undefined;
};

const stickyName = 'sticky left-0 z-10 bg-panel text-left font-normal';
const stickyRate = 'sticky left-[148px] z-10 bg-panel text-left font-normal';

const NightHead = ({ night }: { night: AttendanceNight }) => {
  const words = nightWords(night, dayLabel(night.startAt));
  return (
    <th
      scope="col"
      title={words}
      aria-label={words}
      className="w-14 min-w-[56px] border-b border-panel-line px-1 py-1.5 text-center align-top font-normal"
    >
      <div className="text-[11px] leading-4 text-foreground">
        {weekdayShort(night.startAt)}
      </div>
      <div className="text-xs font-medium leading-4 text-foreground-lighter">
        {monthDay(night.startAt)}
      </div>
      <div className="text-[11px] leading-4 text-foreground">
        {difficultyShort(night.difficultyId)} · {night.pulls}
      </div>
      <div className="h-4 text-[10px] leading-4">
        {night.cancelled ? (
          <span className="text-error-text">Cancelled</span>
        ) : night.nightId === null ? (
          <span className="italic text-foreground">Unscheduled</span>
        ) : null}
      </div>
    </th>
  );
};

type CellProps = {
  night: AttendanceNight;
  row: Row;
  player: AttendancePlayer | undefined;
  /** Their pulls on a night before they joined the app. */
  early: number | undefined;
  mayMark: boolean;
  onMark: (
    night: AttendanceNight,
    pid: string,
    mark: AttendanceMark | null,
  ) => void;
};

const Cell = ({ night, row, player, early, mayMark, onMark }: CellProps) => {
  const [open, setOpen] = React.useState(false);
  const day = dayLabel(night.startAt);
  const title = cellTitle(night, row.name, player, day, early);
  const look = night.cancelled ? (
    <span
      aria-hidden="true"
      className="inline-flex h-7 w-7 items-center justify-center text-foreground"
    >
      /
    </span>
  ) : player ? (
    <ResultMark
      result={player.result}
      marked={player.marked}
      muted={night.nightId === null && player.result !== 'attended'}
    />
  ) : early ? (
    <ResultMark result="attended" muted />
  ) : (
    // An unscheduled night lists only who was in a pull: the rest stay blank.
    <span
      aria-hidden="true"
      className="inline-flex h-7 w-7 items-center justify-center text-foreground"
    >
      {night.nightId === null && early === undefined ? '' : '–'}
    </span>
  );
  if (!mayMark) {
    return (
      <td className="p-0.5 text-center">
        <span role="img" aria-label={title.replace('\n', ', ')} title={title}>
          {look}
        </span>
      </td>
    );
  }
  return (
    <td className="p-0.5 text-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={`${title}\nClick to mark`}
            aria-label={`${title.replace('\n', ', ')}. Mark this night`}
            className="rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
          >
            {look}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="w-48 p-2 text-foreground-lighter"
        >
          <div className="mb-1 px-1 text-xs text-foreground">
            {row.name} · {dayLabel(night.startAt)}
          </div>
          <div className="flex flex-col gap-0.5">
            {MARK_CHOICES.filter((c) => c.mark !== null || player?.marked).map(
              (c) => (
                <Button
                  key={c.label}
                  variant="ghost"
                  size="xs"
                  className="justify-start"
                  onClick={() => {
                    onMark(night, row.pid, c.mark);
                    setOpen(false);
                  }}
                >
                  {c.label}
                </Button>
              ),
            )}
          </div>
        </PopoverContent>
      </Popover>
    </td>
  );
};

const RateCell = ({
  row,
  start,
  from,
}: {
  row: Row;
  start: number | null | undefined;
  from: number;
}) => {
  const cell = rateCell(row.summary, start, from);
  return (
    <td
      className={cn(
        stickyRate,
        'whitespace-nowrap border-r border-t border-panel-line/50 px-2 py-0.5 align-middle',
      )}
      title={cell.title}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'tabular-nums',
            start === null
              ? 'text-[11px] text-foreground'
              : 'font-semibold text-foreground-lighter',
          )}
        >
          {cell.main}
        </span>
        <span className="text-[11px] leading-[14px] tabular-nums text-foreground">
          {cell.line && <span className="block">{cell.line}</span>}
          {cell.since && <span className="block">{cell.since}</span>}
        </span>
      </div>
    </td>
  );
};

type Props = {
  groups: RowGroup[];
  nights: AttendanceNight[];
  team: RosterData;
  marks: CalendarConfig['marks'];
  /** Officers may mark. */
  canMark: boolean;
  now: number;
  /** The start of the shown range, and who started when. */
  from: number;
  starts: AttendanceReport['starts'];
  onMark: CellProps['onMark'];
};

const AttendanceTable = ({
  groups,
  nights,
  team,
  marks,
  canMark,
  now,
  from,
  starts,
  onMark,
}: Props) => {
  const columns = nights.length + 2;
  return (
    <div className="surface-card overflow-x-auto">
      <table
        aria-label="Attendance"
        className="border-separate border-spacing-0 text-sm"
      >
        <thead>
          <tr>
            <th
              scope="col"
              className={cn(
                stickyName,
                'w-[148px] min-w-[148px] border-b border-panel-line px-3 py-1.5 align-bottom text-xs text-foreground',
              )}
            >
              Player
            </th>
            <th
              scope="col"
              className={cn(
                stickyRate,
                'w-[216px] min-w-[216px] border-b border-r border-panel-line px-2 py-1.5 align-bottom text-xs text-foreground',
              )}
            >
              Attendance
            </th>
            {nights.map((n) => (
              <NightHead key={`${n.nightId ?? 'u'}-${n.startAt}`} night={n} />
            ))}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.key} data-group={group.key}>
            {group.label && (
              <tr>
                <th
                  scope="colgroup"
                  colSpan={columns}
                  className="bg-panel-deep px-3 py-1 text-left font-display text-xs font-bold text-foreground"
                >
                  {group.label}
                </th>
              </tr>
            )}
            {group.rows.map((row) => (
              <tr key={row.pid} data-pid={row.pid} className="group">
                <th
                  scope="row"
                  className={cn(
                    stickyName,
                    'max-w-[148px] truncate border-t border-panel-line/50 px-3 py-0.5 text-sm font-medium',
                    row.removed && 'italic text-foreground',
                  )}
                  style={{
                    color: row.removed ? undefined : nameColor(team, row.pid),
                  }}
                >
                  {row.name}
                </th>
                <RateCell row={row} start={starts?.[row.pid]} from={from} />
                {nights.map((n) => (
                  <Cell
                    key={`${n.nightId ?? 'u'}-${n.startAt}`}
                    night={n}
                    row={row}
                    player={effective(n, row.pid, marks)}
                    early={n.early?.[row.pid]}
                    mayMark={
                      canMark &&
                      !row.removed &&
                      n.early?.[row.pid] === undefined &&
                      markable(n, now)
                    }
                    onMark={onMark}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
};

export default AttendanceTable;
