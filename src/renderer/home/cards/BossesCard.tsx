import { Pages } from 'main/types';
import { EmptyState } from '../../components/States/States';
import { difficultyName } from '../../logs/nightCalendar';
import { useShowResets } from '../../resets';
import { bossRows, RECENT_DAYS, topLogsDifficulty } from '../model';
import { Card, CardError, CardLoading, GoLink } from './Card';
import type { CardProps } from './types';

const BossesCard = ({ goTo, week }: CardProps) => {
  const [showResets] = useShowResets();
  const rows = week.data ? bossRows(week.data.pulls, showResets, 8) : [];

  let body;
  if (week.status === 'loading') body = <CardLoading />;
  else if (week.status === 'error')
    body = (
      <CardError
        error={week.error}
        what="Couldn't load your bosses"
        onRetry={week.reload}
      />
    );
  else if (rows.length === 0)
    body = (
      <EmptyState>{`No bosses pulled in the last ${RECENT_DAYS} days`}</EmptyState>
    );
  else
    body = (
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((b) => (
          <li
            key={`${b.encounterId}:${b.difficultyId}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-panel-line py-1.5 text-[13px] last:border-b-0"
          >
            <span className="min-w-0 flex-1 truncate text-foreground-lighter">
              {b.encounterName}
              <span className="text-foreground">
                {` · ${difficultyName(b.difficultyId)}`}
              </span>
            </span>
            <span className="tabular-nums text-foreground">
              {`${b.kills}/${b.pulls} ${b.killed ? 'killed' : b.bestPercent === null ? '' : `· best ${Math.round(b.bestPercent)}%`}`.trim()}
            </span>
            <span className="flex gap-x-3">
              <GoLink
                goTo={goTo}
                label={`Pulls: ${b.encounterName}`}
                to={{
                  page: Pages.PullDesk,
                  target: { night: b.latestNight, pullId: b.latestPullId },
                }}
              >
                Pulls
              </GoLink>
              <GoLink
                goTo={goTo}
                label={`Top logs: ${b.encounterName}`}
                to={{
                  page: Pages.TopLogs,
                  target: {
                    encounterId: b.encounterId,
                    difficultyId: topLogsDifficulty(b.difficultyId),
                  },
                }}
              >
                Top logs
              </GoLink>
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <Card id="bosses" title="Bosses this tier">
      {body}
    </Card>
  );
};

export default BossesCard;
