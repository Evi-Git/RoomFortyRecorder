// [RoomFortyRecorder] Calendar tab: the month grid (wave 4). Each raid night
// is a block with its time, whether I posted and who is out or late.
import React from 'react';
import { ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { CalendarDay, monthName } from '../../logs/nightCalendar';
import { timeOfDay } from '../../clock';
import { difficultyName } from '../../logs/nightCalendar';
import { Night } from '../model';
import { nightLine } from '../format';
import StatusChip, { POSTED_DOT } from '../StatusChip';
import { Counts, countsLine, othersOut, Standing, YOU_LINE } from './logic';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type NightInfo = {
  /** Where I stand (null: no card). */
  mine: Pick<Standing, 'posted' | 'away'> | null;
  counts: Counts;
  /** Everyone else who is out. */
  out: ReturnType<typeof othersOut>;
};

type Props = {
  monthKey: string;
  weeks: CalendarDay[][];
  byDate: Record<string, Night[]>;
  tz: string;
  today: string;
  now: number;
  selectedId: string | null;
  /** Ids picked for several nights; null when not in bulk mode. */
  picked: readonly string[] | null;
  /** Why a night can't be picked in bulk mode ('' when it can). */
  pickReason: (night: Night) => string;
  info: (night: Night) => NightInfo;
  onSelect: (night: Night) => void;
  onMonth: (delta: -1 | 0 | 1) => void;
  /** Buttons at the right end of the toolbar. */
  actions?: React.ReactNode;
};

/** Who is out, by name, and how many are late. */
const WhosOut = ({ info }: { info: NightInfo }) => (
  <span
    className="flex w-full min-w-0 flex-col gap-y-0.5 text-[11px] leading-tight"
    role="img"
    aria-label={
      info.counts.out + info.counts.late
        ? [countsLine(info.counts), info.out.names.join(', ')]
            .filter(Boolean)
            .join(': ')
        : 'Everyone is in'
    }
  >
    {info.out.names.map((name, i) => (
      // Two raiders can share a name.
      <span key={`${name}-${i}`} className="flex min-w-0 items-center gap-x-1">
        <span
          className={cn('h-1.5 w-1.5 shrink-0 rounded-full', POSTED_DOT.out)}
        />
        <span className="truncate text-foreground-lighter">{name}</span>
      </span>
    ))}
    {info.out.more > 0 && (
      <span className="pl-2.5 text-foreground">+{info.out.more} more</span>
    )}
    {info.counts.late > 0 && (
      <span className="flex items-center gap-x-1 text-foreground">
        <span className={cn('h-1.5 w-1.5 rounded-full', POSTED_DOT.late)} />
        {info.counts.late} late
      </span>
    )}
  </span>
);

const NightBlock = ({
  night,
  tz,
  now,
  selected,
  picked,
  unpickable,
  info,
  onSelect,
}: {
  night: Night;
  tz: string;
  now: number;
  selected: boolean;
  picked: boolean | null;
  /** Reason it can't be picked in bulk mode. */
  unpickable: string;
  info: NightInfo;
  onSelect: () => void;
}) => {
  const past = night.endAt < now;
  const bulk = picked !== null;
  // Past, cancelled and unpickable nights recede by their frame and muted
  // text, never by fading the text (opacity makes it hard to read).
  const dim = past || night.cancelled || (bulk && !!unpickable);
  const label = `${nightLine(night, tz)}${night.cancelled ? ', cancelled' : ''}${
    info.mine && info.mine.posted !== 'in'
      ? `, ${YOU_LINE[info.mine.posted].toLowerCase()}`
      : ''
  }${bulk && unpickable ? `, can't pick: ${unpickable}` : ''}`;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={bulk ? picked : selected}
      disabled={bulk && !!unpickable}
      title={bulk && unpickable ? unpickable : undefined}
      data-night={night.id}
      onClick={onSelect}
      className={cn(
        'flex w-full flex-col gap-y-1 rounded border px-1.5 py-1 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
        selected && !bulk
          ? 'border-brand bg-panel-raised'
          : 'border-panel-line bg-panel-deep hover:bg-panel-raised',
        bulk && picked && 'border-brand bg-panel-raised',
        dim && !(selected && !bulk) && 'border-dashed bg-panel',
        bulk && !!unpickable && 'cursor-not-allowed hover:bg-panel',
      )}
    >
      <span
        className={cn(
          'flex items-center gap-x-1 whitespace-nowrap text-xs',
          dim ? 'text-foreground' : 'text-foreground-lighter',
        )}
      >
        {bulk && (
          <span
            aria-hidden
            className={cn(
              'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
              picked
                ? 'border-brand bg-brand text-primary-foreground'
                : 'border-panel-line',
            )}
          >
            {picked && <Check size={10} strokeWidth={3} />}
          </span>
        )}
        {timeOfDay(night.startAt)}
      </span>
      <span className="truncate text-[11px] leading-tight text-foreground">
        {night.title || difficultyName(night.difficultyId)}
      </span>
      {night.cancelled ? (
        <span className="text-[11px] text-error-text">Cancelled</span>
      ) : (
        info.mine &&
        info.mine.posted !== 'in' && (
          <StatusChip
            posted={info.mine.posted}
            label={YOU_LINE[info.mine.posted]}
            suffix={info.mine.away ? 'away' : undefined}
            className="max-w-full self-start overflow-hidden px-1 py-0.5 text-[11px]"
          />
        )
      )}
      {!night.cancelled && <WhosOut info={info} />}
    </button>
  );
};

const MonthGrid = ({
  monthKey,
  weeks,
  byDate,
  tz,
  today,
  now,
  selectedId,
  picked,
  pickReason,
  info,
  onSelect,
  onMonth,
  actions,
}: Props) => (
  <section aria-label="Month" className="flex min-w-0 flex-col gap-y-2">
    <div className="flex items-center gap-x-2">
      <Button
        variant="outline"
        size="xs"
        aria-label="Previous month"
        onClick={() => onMonth(-1)}
      >
        <ChevronLeft size={14} />
      </Button>
      <Button
        variant="outline"
        size="xs"
        aria-label="Next month"
        onClick={() => onMonth(1)}
      >
        <ChevronRight size={14} />
      </Button>
      <h2
        className="m-0 min-w-[9rem] font-display text-xl text-foreground-lighter"
        aria-live="polite"
      >
        {monthName(monthKey)}
      </h2>
      <Button variant="ghost" size="xs" onClick={() => onMonth(0)}>
        Today
      </Button>
      {actions && <div className="ml-auto">{actions}</div>}
    </div>
    <div
      role="group"
      aria-label={`Raid nights, ${monthName(monthKey)}`}
      className="surface-card overflow-hidden"
    >
      <div
        className="grid grid-cols-7 border-b border-panel-line bg-panel-deep"
        aria-hidden
      >
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-2 py-1.5 text-xs text-foreground">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div
          key={week[0].date}
          className="grid grid-cols-7 border-b border-panel-line last:border-b-0"
        >
          {week.map((day) => {
            const nights = byDate[day.date] ?? [];
            const isToday = day.date === today;
            return (
              <div
                role="group"
                key={day.date}
                aria-label={day.date}
                className={cn(
                  'flex min-h-[92px] min-w-0 flex-col gap-y-1 border-r border-panel-line p-1 last:border-r-0',
                  !day.inMonth && 'bg-panel-deep',
                  isToday && 'bg-row-selected',
                )}
              >
                <span
                  className={cn(
                    'num flex h-5 w-5 items-center justify-center self-end rounded-full text-xs',
                    isToday
                      ? 'bg-brand font-semibold text-primary-foreground'
                      : day.inMonth
                        ? 'text-foreground-lighter'
                        : 'text-foreground',
                  )}
                  aria-current={isToday ? 'date' : undefined}
                >
                  {day.day}
                </span>
                {nights.map((night) => (
                  <NightBlock
                    key={night.id}
                    night={night}
                    tz={tz}
                    now={now}
                    selected={night.id === selectedId}
                    picked={picked ? picked.includes(night.id) : null}
                    unpickable={pickReason(night)}
                    info={info(night)}
                    onSelect={() => onSelect(night)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  </section>
);

export default MonthGrid;
