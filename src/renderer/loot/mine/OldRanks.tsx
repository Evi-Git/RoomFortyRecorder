// [RoomFortyRecorder] My wishlist: ranks and crossed-off items that aren't in
// this season's loot, with one button to clear them.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { RANK_LABEL, WishChar } from '../model';

const SHOWN = 5;

type Props = {
  /** Item ids to list; nothing shows when there are none. */
  ids: number[];
  wish: WishChar;
  onClear: () => void;
};

const OldRanks = ({ ids, wish, onClear }: Props) => {
  const [open, setOpen] = React.useState(false);
  if (!ids.length) return null;
  const shown = open ? ids : ids.slice(0, SHOWN);
  return (
    <section
      aria-label="Not in this season"
      className="surface-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-panel-line bg-panel-deep px-4 py-2.5">
        <h3 className="font-display text-sm font-bold text-foreground-lighter">
          Not in this season
        </h3>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-foreground">
            {ids.length} item{ids.length === 1 ? '' : 's'}
          </span>
          <Button variant="outline" size="xs" onClick={onClear}>
            Clear old ranks
          </Button>
        </div>
      </div>
      <ul className="divide-y divide-panel-line text-xs">
        {shown.map((id) => {
          const entry = wish.items[String(id)];
          return (
            <li
              key={id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
            >
              <span className="font-medium text-foreground-lighter">
                Item #{id}
                {entry?.note && (
                  <span className="ml-1.5 font-normal text-foreground">
                    · {entry.note}
                  </span>
                )}
              </span>
              <span className="text-foreground">
                {[
                  entry && RANK_LABEL[entry.rank],
                  wish.got[String(id)] !== undefined && 'Obtained',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          );
        })}
      </ul>
      {ids.length > SHOWN && (
        <div className="border-t border-panel-line px-4 py-1.5">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Show fewer' : `Show all ${ids.length}`}
          </Button>
        </div>
      )}
    </section>
  );
};

export default OldRanks;
