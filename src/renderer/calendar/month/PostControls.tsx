// [RoomFortyRecorder] Posting out of one night: I'm out / I'll be late / I can
// make it, and the reason. Used by the night detail and Home's Next raid card.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { CALENDAR_LIMITS, Posted } from '../model';
import { cleanNote } from '../format';
import { POSTED_TONE } from '../StatusChip';
import { keptNote, POST_WORDS, Standing } from './logic';

type Props = {
  nightId: string;
  /** null without a roster card. */
  me: Standing | null;
  enabled: boolean;
  onPost: (posted: Posted, reason: string) => void;
};

const PostControls = ({ nightId, me, enabled, onPost }: Props) => {
  const posted = me?.posted ?? 'in';
  const saved = me ? keptNote(me) : '';
  const [reason, setReason] = React.useState(saved);
  // A different night, or a change from somewhere else, resets the field.
  const seed = `${nightId}|${posted}|${saved}`;
  const [seen, setSeen] = React.useState(seed);
  if (seen !== seed) {
    setSeen(seed);
    setReason(saved);
  }
  const changed =
    posted !== 'in' && cleanNote(reason, CALENDAR_LIMITS.note) !== saved;
  const choices: Posted[] =
    posted === 'in' ? ['out', 'late'] : ['out', 'late', 'in'];
  return (
    <>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Post out or back in"
      >
        {choices.map((c) => (
          <button
            key={c}
            type="button"
            disabled={!enabled}
            aria-pressed={c === 'in' ? undefined : posted === c}
            onClick={() => onPost(c, reason)}
            className={cn(
              'rounded-md border px-3 py-1.5 text-sm transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
              'disabled:cursor-not-allowed disabled:opacity-50',
              c !== 'in' && posted === c
                ? cn(POSTED_TONE[c], 'font-semibold')
                : 'border-panel-line bg-panel text-foreground-lighter enabled:hover:bg-panel-raised',
            )}
          >
            {POST_WORDS[c]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-x-2">
        <input
          type="text"
          aria-label="Reason"
          placeholder="Reason (optional)"
          maxLength={CALENDAR_LIMITS.note}
          disabled={!enabled}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && changed) onPost(posted, reason);
          }}
          className="h-8 min-w-0 flex-1 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter placeholder:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
        {changed && (
          <Button
            size="xs"
            variant="outline"
            disabled={!enabled}
            onClick={() => onPost(posted, reason)}
          >
            Save
          </Button>
        )}
      </div>
    </>
  );
};

export default PostControls;
