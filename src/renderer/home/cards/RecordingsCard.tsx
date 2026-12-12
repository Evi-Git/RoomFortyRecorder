import React from 'react';
import { VideoCategory } from 'types/VideoCategory';
import { destinationById, destinationLabel } from '../../nav/destinations';
import { weekCounts } from '../model';
import { Card, FOCUS } from './Card';
import type { CardProps } from './types';

const ROWS: { id: string; category: VideoCategory }[] = [
  { id: 'raids', category: VideoCategory.Raids },
  { id: 'mythicplus', category: VideoCategory.MythicPlus },
  { id: 'clips', category: VideoCategory.Clips },
  { id: 'manual', category: VideoCategory.Manual },
];

/** This week's recordings per category (from the list the sidebar counts). */
const RecordingsCard = ({ goTo, videoState, language }: CardProps) => {
  // `now` ticks, so a Home left open keeps counting the last 7 days (the
  // compiler memoizes on videoState alone otherwise).
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  const counts = weekCounts(videoState, now);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <Card id="recordings" title="Recordings">
      <ul className="m-0 flex list-none flex-col p-0">
        {ROWS.map(({ id, category }) => {
          const d = destinationById(id);
          if (!d) return null;
          const Icon = d.icon;
          const label = destinationLabel(d, language);
          return (
            <li key={id} className="border-b border-panel-line last:border-b-0">
              <button
                type="button"
                aria-label={`${label}: ${counts[category]} this week`}
                onClick={(e) =>
                  goTo({ category }, { newTab: e.ctrlKey || e.metaKey })
                }
                onAuxClick={(e) => {
                  if (e.button === 1) goTo({ category }, { newTab: true });
                }}
                className={`flex h-9 w-full items-center gap-x-2.5 rounded-lg px-2 -mx-2 text-sm text-foreground-lighter transition-colors hover:bg-panel-raised/70 hover:text-brand ${FOCUS}`}
              >
                <Icon
                  size={16}
                  className="text-foreground"
                  aria-hidden="true"
                />
                <span className="flex-1 text-left">{label}</span>
                <span className="font-mono num text-foreground">
                  {counts[category]}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="m-0 text-xs text-foreground">
        {total === 0 ? 'Nothing recorded in the last 7 days' : 'Last 7 days'}
      </p>
    </Card>
  );
};

export default RecordingsCard;
