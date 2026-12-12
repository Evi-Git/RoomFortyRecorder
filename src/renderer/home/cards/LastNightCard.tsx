import { Pages } from 'main/types';
import { nightLabel } from '../../clock';
import BossBar from '../../components/BossBar/BossBar';
import { EmptyState } from '../../components/States/States';
import { useShowResets } from '../../resets';
import { useNewPulls } from '../../newPulls';
import { difficultyName } from '../../logs/nightCalendar';
import { latestNight, nightStats } from '../model';
import { useWindowVisible } from '../useCardData';
import { Card, CardError, CardLoading, GoLink } from './Card';
import type { CardProps } from './types';

const SHOWN_BOSSES = 5;

const Tile = ({
  label,
  value,
  good,
}: {
  label: string;
  value: number;
  good?: boolean;
}) => (
  <div className="rounded-xl border border-panel-line/80 bg-panel-deep px-3 py-2.5">
    <div className="text-xs text-foreground">{label}</div>
    <div
      className={`font-mono text-[22px] font-semibold num ${
        good && value > 0 ? 'text-success' : 'text-foreground-lighter'
      }`}
    >
      {value}
    </div>
  </div>
);

const LastNightCard = ({ active, goTo, week }: CardProps) => {
  const [showResets] = useShowResets();
  const visible = useWindowVisible();
  // Pulls that came in since this PC last had the Dashboard open.
  const newPulls = useNewPulls(active && visible, false);
  const night = week.data ? latestNight(week.data.nights) : undefined;
  const stats =
    week.data && night ? nightStats(week.data.pulls, night, showResets) : null;
  const link = night ? (
    <GoLink goTo={goTo} to={{ page: Pages.PullDesk, target: { night } }}>
      Dashboard
    </GoLink>
  ) : undefined;

  let body;
  if (week.status === 'loading') body = <CardLoading />;
  else if (week.status === 'error')
    body = (
      <CardError
        error={week.error}
        what="Couldn't load your raid nights"
        onRetry={week.reload}
      />
    );
  else if (!night || !stats) body = <EmptyState>No raid nights yet</EmptyState>;
  else
    body = (
      <>
        <p className="m-0 text-[13px] text-foreground">{nightLabel(night)}</p>
        <div className="grid grid-cols-3 gap-2">
          <Tile label="Pulls" value={stats.pulls} />
          <Tile label="Kills" value={stats.kills} good />
          <Tile label="Wipes" value={stats.wipes} />
        </div>
        <ul className="m-0 flex list-none flex-col gap-y-1.5 p-0">
          {stats.bosses.slice(0, SHOWN_BOSSES).map((b) => (
            <li
              key={`${b.encounterId}:${b.difficultyId}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]"
            >
              <span className="w-full text-foreground-lighter">
                {b.encounterName}
                <span className="text-foreground">
                  {` · ${difficultyName(b.difficultyId)}`}
                </span>
              </span>
              <BossBar
                bossPercent={b.bestPercent}
                kill={b.killed}
                className="min-w-0 flex-1"
              />
              <span className="w-[68px] shrink-0 text-right tabular-nums text-foreground">
                {b.killed
                  ? 'Killed'
                  : b.bestPercent === null
                    ? `${b.pulls} ${b.pulls === 1 ? 'pull' : 'pulls'}`
                    : `Best ${Math.round(b.bestPercent)}%`}
              </span>
            </li>
          ))}
        </ul>
        {stats.bosses.length > SHOWN_BOSSES && (
          <p className="m-0 text-xs text-foreground">
            {`+${stats.bosses.length - SHOWN_BOSSES} more on the Dashboard`}
          </p>
        )}
        {newPulls > 0 && (
          <p className="m-0 text-[13px] text-brand">{`${newPulls} new since you last looked`}</p>
        )}
      </>
    );

  return (
    <Card id="last-night" title="Last raid night" link={link}>
      {body}
    </Card>
  );
};

export default LastNightCard;
