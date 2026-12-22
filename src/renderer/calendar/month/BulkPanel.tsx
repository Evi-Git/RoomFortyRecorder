// [RoomFortyRecorder] Calendar tab: post out of several nights at once.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { CALENDAR_LIMITS, Posted, POSTED } from '../model';
import { POST_WORDS } from './logic';

type Props = {
  count: number;
  monthCount: number;
  posted: Posted;
  note: string;
  players: { pid: string; name: string }[];
  /** Officers: who it is for (null: no picker, it is mine). */
  pid: string | null;
  canPickPlayer: boolean;
  message: string;
  canApply: boolean;
  reason: string;
  onPosted: (p: Posted) => void;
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
  posted,
  note,
  players,
  pid,
  canPickPlayer,
  message,
  canApply,
  reason,
  onPosted,
  onNote,
  onPid,
  onAllMonth,
  onNone,
  onApply,
  onDone,
}: Props) => (
  <section
    aria-label="Post out for several nights"
    className="surface-card flex min-w-0 flex-col gap-y-3 p-4"
  >
    <h2 className="m-0 font-display text-xl text-foreground-lighter">
      Post out for several nights
    </h2>
    <p className="m-0 text-sm text-foreground">
      Click the upcoming nights in the grid to pick them, then choose.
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
        Post for
        <select
          aria-label="Player to post for"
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
      aria-label="Choice for the picked nights"
    >
      {POSTED.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={posted === p}
          onClick={() => onPosted(p)}
          className={cn(
            'rounded-md border px-3 py-1.5 text-sm text-foreground-lighter',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
            posted === p
              ? 'border-brand bg-panel-raised'
              : 'border-panel-line bg-panel hover:bg-panel-raised',
          )}
        >
          {POST_WORDS[p]}
        </button>
      ))}
    </div>
    {posted !== 'in' && (
      <input
        type="text"
        aria-label="Reason for the picked nights"
        placeholder="Reason (optional)"
        maxLength={CALENDAR_LIMITS.note}
        value={note}
        onChange={(e) => onNote(e.target.value)}
        className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter placeholder:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      />
    )}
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
