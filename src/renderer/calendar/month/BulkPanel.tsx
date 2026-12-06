// [RoomFortyRecorder] Calendar tab: sign up for several nights at once (wave 4).
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { CALENDAR_LIMITS, SignupStatus, SIGNUP_STATUSES } from '../model';
import { BUTTON_LABEL } from './labels';

type Props = {
  count: number;
  monthCount: number;
  status: SignupStatus;
  note: string;
  players: { pid: string; name: string }[];
  /** Officers: whose answers (null: no picker, it is mine). */
  pid: string | null;
  canPickPlayer: boolean;
  message: string;
  canApply: boolean;
  reason: string;
  onStatus: (s: SignupStatus) => void;
  onNote: (n: string) => void;
  onPid: (pid: string) => void;
  onAllMonth: () => void;
  onNone: () => void;
  onApply: () => void;
  onDone: () => void;
};

const BulkPanel = ({
  count,
  monthCount,
  status,
  note,
  players,
  pid,
  canPickPlayer,
  message,
  canApply,
  reason,
  onStatus,
  onNote,
  onPid,
  onAllMonth,
  onNone,
  onApply,
  onDone,
}: Props) => (
  <section
    aria-label="Sign up for several nights"
    className="flex min-w-0 flex-col gap-y-3 rounded-md border border-panel-line bg-panel-deep p-3"
  >
    <h2 className="m-0 font-display text-xl text-foreground-lighter">
      Sign up for several nights
    </h2>
    <p className="m-0 text-sm text-foreground">
      Click the upcoming nights in the grid to pick them, then choose an answer.
    </p>
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-foreground-lighter" role="status">
        {count === 0
          ? 'No nights picked'
          : `${count} night${count === 1 ? '' : 's'} picked`}
      </span>
      <Button
        size="xs"
        variant="outline"
        onClick={onAllMonth}
        disabled={monthCount === 0}
      >
        All nights this month ({monthCount})
      </Button>
      <Button size="xs" variant="ghost" onClick={onNone} disabled={count === 0}>
        Pick none
      </Button>
    </div>
    {canPickPlayer && (
      <label className="flex flex-col gap-y-1 text-xs text-foreground">
        Sign up
        <select
          aria-label="Player to sign up"
          value={pid ?? ''}
          onChange={(e) => onPid(e.target.value)}
          className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {players.map((p) => (
            <option key={p.pid} value={p.pid}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    )}
    <div
      className="flex flex-wrap gap-2"
      role="group"
      aria-label="Answer for the picked nights"
    >
      {SIGNUP_STATUSES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={status === s}
          onClick={() => onStatus(s)}
          className={cn(
            'rounded-md border px-3 py-1.5 text-sm text-foreground-lighter',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
            status === s
              ? 'border-brand bg-panel-raised'
              : 'border-panel-line bg-panel hover:bg-panel-raised',
          )}
        >
          {BUTTON_LABEL[s]}
        </button>
      ))}
    </div>
    <input
      type="text"
      aria-label="Note for the picked nights"
      placeholder="Note (optional)"
      maxLength={CALENDAR_LIMITS.note}
      value={note}
      onChange={(e) => onNote(e.target.value)}
      className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter placeholder:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    />
    <div className="flex items-center gap-2">
      <Button size="sm" disabled={!canApply} onClick={onApply}>
        {count > 0
          ? `Apply to ${count} night${count === 1 ? '' : 's'}`
          : 'Apply'}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>
        Done
      </Button>
    </div>
    {!canApply && reason && (
      <p className="m-0 text-xs text-foreground" role="note">
        {reason}
      </p>
    )}
    {message && (
      <p className="m-0 text-sm text-foreground-lighter" role="status">
        {message}
      </p>
    )}
  </section>
);

export default BulkPanel;
