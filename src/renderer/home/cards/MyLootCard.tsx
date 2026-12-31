/**
 * [RoomFortyRecorder] Home: "My loot" card (wave 5). Shows my sim ages per
 * tracked content and my top 3 upgrades from the season's loot table (using
 * the next raid night's difficulty when scheduled).
 */
import React from 'react';
import { Pages } from 'main/types';
import { nightsBetween } from '../../calendar/model';
import { useCalendarConfig } from '../../calendar/useCalendar';
import { subscribeLive } from '../../liveEvents';
import { getLootTable, getSims } from '../../loot/api';
import {
  CONTENT_LABEL,
  CONTENTS,
  isOldSim,
  LootTable,
  SimRecord,
} from '../../loot/model';
import { useLootMe, useLootSettings } from '../../loot/useLoot';
import { useRosterDoc } from '../../roster/useRoster';
import { allows, refreshPermissions } from '../../usePermissions';
import { deriveMyLoot } from '../myLoot';
import { LOOK_AHEAD_DAYS, pickNextNight } from '../nextRaid';
import { Card, CardError, CardLoading, GoLink } from './Card';
import type { CardProps } from './types';

const DAY = 86400000;

const ageLabel = (at: number | null, nowMs: number): string => {
  if (at === null) return 'None';
  const hours = Math.floor(Math.max(0, nowMs - at) / 3600000);
  if (hours < 1) return '<1h ago';
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const MyLootCard = ({
  active,
  goTo,
  permissions,
  signInState = '',
}: CardProps) => {
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const team = useRosterDoc(active);
  const me = useLootMe(team);
  const settings = useLootSettings(active && me.lootView);
  const calendarView = allows(permissions, 'calendarView');
  const calConfig = useCalendarConfig(active && calendarView);

  const [sims, setSims] = React.useState<Record<
    string,
    Record<string, SimRecord>
  > | null>(null);
  const [table, setTable] = React.useState<LootTable | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, [active]);

  const load = React.useCallback(() => {
    Promise.all([getSims(), getLootTable()])
      .then(([sRes, tRes]) => {
        if (sRes.ok) setSims(sRes.data.sims ?? {});
        if (tRes.ok) setTable(tRes.data);
        setError(!sRes.ok ? sRes.error : !tRes.ok ? tRes.error : null);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  React.useEffect(() => {
    if (!active || !me.lootView) return undefined;
    load();
    return subscribeLive(({ event }) => {
      if (event === 'lootSims' || event === 'resync') load();
    });
  }, [active, me.lootView, load]);

  // Ask again for whatever failed, and for who I am (usePermissions).
  const retry = () => {
    [team, settings, calConfig].forEach((d) => {
      if (d.status === 'failed') d.reload();
    });
    if (me.lootView) load();
    refreshPermissions();
  };
  // Signed out at start-up: nothing answered. Ask again once sign-in connects.
  const retryRef = React.useRef(retry);
  React.useEffect(() => {
    retryRef.current = retry;
  });
  const lastSignIn = React.useRef(signInState);
  React.useEffect(() => {
    const was = lastSignIn.current;
    lastSignIn.current = signInState;
    if (signInState === 'connected' && was !== 'connected') retryRef.current();
  }, [signInState]);

  const nextNight = React.useMemo(() => {
    if (!calendarView) return null;
    const nights = nightsBetween(
      calConfig.data,
      nowMs - DAY,
      nowMs + LOOK_AHEAD_DAYS * DAY,
    );
    return pickNextNight(nights, nowMs).next;
  }, [calendarView, calConfig.data, nowMs]);

  const summary = React.useMemo(
    () =>
      deriveMyLoot({
        cids: me.cids,
        team: team.data,
        simsByCid: sims ?? {},
        table,
        nextDifficultyId: nextNight?.difficultyId ?? null,
        isOld: (at) => isOldSim(settings.data, at, nowMs),
      }),
    [me.cids, team.data, sims, table, nextNight, settings.data, nowMs],
  );

  const trackedContents = CONTENTS.filter(
    (c) => settings.data.contents[c] !== false,
  );

  // A failed refresh keeps what already loaded.
  const failed =
    team.status === 'failed' || (error !== null && (!sims || !table));

  return (
    <Card
      id="my-loot"
      title="My loot"
      link={
        <GoLink goTo={goTo} to={{ page: Pages.Loot, target: { tab: 'mine' } }}>
          My wishlist
        </GoLink>
      }
    >
      {failed ? (
        <CardError
          error={team.error ?? error ?? ''}
          what="Couldn't load your loot"
          onRetry={retry}
        />
      ) : !loaded ||
        team.status === 'loading' ||
        (!summary.charName && !me.discordId) ? (
        <CardLoading />
      ) : !summary.charName ? (
        <p className="m-0 text-xs text-foreground">
          Add your character on the Roster page to track wishlists and sim
          upgrades.
        </p>
      ) : (
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex flex-wrap gap-2">
            {trackedContents.map((c) => {
              const at = summary.simAges[c];
              const stale = at !== null && nowMs - at > 14 * DAY;
              const old = at !== null && isOldSim(settings.data, at, nowMs);
              return (
                <div
                  key={c}
                  title={old ? 'From last season, sim again' : undefined}
                  className="flex items-center gap-1.5 rounded-lg border border-panel-line/80 bg-panel-deep px-2.5 py-1"
                >
                  <span className="text-foreground">{CONTENT_LABEL[c]}</span>
                  <span
                    className={
                      at === null
                        ? 'font-mono num text-foreground'
                        : stale || old
                          ? 'font-mono num font-medium text-warning'
                          : 'font-mono num font-medium text-foreground-lighter'
                    }
                  >
                    {ageLabel(at, nowMs)}
                    {old && ' · last season'}
                  </span>
                </div>
              );
            })}
          </div>

          {summary.topUpgrades.length === 0 ? (
            <p className="m-0 text-foreground">
              No positive upgrades found for {summary.charName}. Import a
              Droptimizer or QE Live sim on the Loot page.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-foreground">
                Top upgrades ({CONTENT_LABEL[summary.content]})
              </span>
              <ul className="m-0 divide-y divide-panel-line p-0">
                {summary.topUpgrades.map((u) => (
                  <li
                    key={u.itemId}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-foreground-lighter">
                        {u.itemName}
                      </span>
                      <span className="ml-1.5 text-foreground">
                        · {u.bossName}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-brand">
                      +{u.pct.toFixed(2)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

export default MyLootCard;
