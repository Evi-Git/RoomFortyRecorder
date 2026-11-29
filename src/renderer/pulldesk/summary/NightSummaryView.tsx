import { isStringArray, local, PREF } from '../../prefs';
import { formatDuration, formatDurationLong, bossPercent } from '../../format';
import React from 'react';
import { Crown } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { AbilityScope } from '../../AbilityCard';
import ConsumablesPanel from '../../Consumables';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import NightPicker from '../../logs/NightPicker';
import BossStrip from '../../logs/BossStrip';
import { Button } from '../../components/Button/Button';
import { isReset, useShowResets, withoutEmptyBosses } from '../../resets';
import { call } from '../api';
import type { BossNight, NightIndex } from './types';
import { difficultyOf } from '../format';
import { specsOf, bossKey } from './format';
import { Stat, Panel, CauseBars, RaiderTable } from './shared';
import { AvoidablePanel } from './AvoidablePanel';

const BossNightCard = ({
  boss,
  onOpenPull,
  canEdit,
  leftOut,
  onToggle,
}: {
  boss: BossNight;
  onOpenPull: (id: string) => void;
  canEdit: boolean;
  leftOut: Set<string>;
  onToggle: (name: string) => void;
}) => {
  const [showPulls, setShowPulls] = React.useState(false);
  const [showResets] = useShowResets();

  return (
    <AbilityScope
      encounterId={boss.encounterId}
      difficultyId={boss.difficultyId}
      spellIds={boss.spellIds}
      canEdit={canEdit}
    >
      <div className="flex flex-col gap-y-3">
        <div className="flex items-baseline gap-x-2">
          <h2 className="font-display text-xl text-foreground-lighter">
            {boss.encounterName}
          </h2>
          <span className="text-sm text-foreground">
            {difficultyOf(boss.difficultyId)}
          </span>
          {boss.kills > 0 && (
            <span className="flex items-center gap-x-1 text-sm text-green-400">
              <Crown size={14} /> Killed
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Stat label="Pulls" value={boss.pulls} />
          <Stat label="Kills" value={boss.kills} />
          <Stat
            label="Best"
            value={boss.kills ? 'Kill' : bossPercent(boss.bestPercent)}
          />
          <Stat label="Median wipe" value={bossPercent(boss.medianPercent)} />
          <Stat
            label="Time in combat"
            value={formatDurationLong(boss.combatSeconds)}
          />
          <Stat
            label="Longest pull"
            value={boss.longestPull ? formatDuration(boss.longestPull) : '–'}
          />
        </div>

        <div className="grid items-start grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
          <Panel title="Why pulls ended">
            <CauseBars causes={boss.causes} />
            <p className="text-xs text-foreground mt-2">
              A raid-wide mechanic if it killed many at once, else the first
              death&apos;s killing blow
              {leftOut.size
                ? ' (raiders left out of the night not counted)'
                : ''}
              .
            </p>
          </Panel>
          <Panel title="Raiders">
            <RaiderTable
              raiders={boss.raiders}
              leftOut={leftOut}
              onToggle={onToggle}
            />
          </Panel>
        </div>

        <AvoidablePanel
          key={`${boss.encounterId}:${boss.difficultyId}`}
          rows={boss.avoidable}
          leftOut={leftOut}
          specs={specsOf(boss.raiders)}
        />

        {boss.consumables !== undefined && (
          <Panel title="Consumables & buffs">
            <ConsumablesPanel
              summary={boss.consumables}
              scope={`This night · ${boss.pulls} ${boss.pulls === 1 ? 'pull' : 'pulls'}`}
              leftOut={leftOut}
            />
          </Panel>
        )}

        <Panel
          title={`Pulls (${boss.pulls})`}
          aside={
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setShowPulls((v) => !v)}
            >
              {showPulls ? 'Hide' : 'Show'}
            </Button>
          }
        >
          {showPulls ? (
            <table className="w-full text-sm">
              <thead className="text-[13px] text-foreground border-b border-panel-line">
                <tr>
                  <th className="px-2 py-1.5 text-left font-medium">Pull</th>
                  <th className="px-2 py-1.5 text-left font-medium">Result</th>
                  <th className="px-2 py-1.5 text-right font-medium">Length</th>
                  <th className="px-2 py-1.5 text-right font-medium">Deaths</th>
                  <th className="px-2 py-1.5 text-left font-medium">Cause</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {boss.pullsList
                  .filter((p) => showResets || !isReset(p))
                  .map((p) => (
                    <tr
                      key={p.id}
                      className="border-b border-panel-line hover:bg-panel-raised"
                    >
                      <td className="px-2 py-1 tabular-nums">
                        {isReset(p) ? 'Reset' : p.pullNumber}
                      </td>
                      <td className="px-2 py-1">
                        {p.result === 'kill' ? (
                          <span className="text-green-400">Kill</span>
                        ) : (
                          <span className="tabular-nums">
                            {bossPercent(p.bossPercent)}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        {formatDuration(p.duration)}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        {p.deaths ?? '–'}
                      </td>
                      <td className="px-2 py-1 truncate max-w-[280px]">
                        {p.cause ?? ''}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {p.source === 'wcl' ? (
                          <span
                            className="text-xs text-foreground"
                            title="Imported from Warcraft Logs: no app report to open"
                          >
                            WCL
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="text-xs text-brand hover:underline"
                            onClick={() => onOpenPull(p.id)}
                          >
                            Open
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-foreground">
              Every pull with its result and cause. Open one for its full
              report.
            </p>
          )}
        </Panel>
      </div>
    </AbilityScope>
  );
};

/**
 * Raiders left out of Night summary, per night (this PC only). Only the
 * newest 60 nights are kept (about four months of raiding): every night with
 * someone left out would otherwise stay in storage for good.
 */
const NIGHT_LEFT_OUT_MAX = 60;
const loadNightLeftOut = (): Record<string, string[]> =>
  local.getBoundedMap(
    PREF.pulldeskNightLeftOut,
    isStringArray,
    NIGHT_LEFT_OUT_MAX,
  );
const saveNightLeftOut = (value: Record<string, string[]>) => {
  local.setBoundedMap(PREF.pulldeskNightLeftOut, value, NIGHT_LEFT_OUT_MAX);
};

export const NightSummaryView = ({
  onOpenPull,
  canEdit = false,
}: {
  onOpenPull: (id: string) => void;
  canEdit?: boolean;
}) => {
  const [nights, setNights] = React.useState<NightIndex[] | null>(null);
  const [night, setNight] = React.useState<string>('');
  const [bosses, setBosses] = React.useState<BossNight[] | null>(null);
  // Which boss's widgets to show; empty = the one pulled most that night.
  const [bossChoice, setBossChoice] = React.useState('');
  const [error, setError] = React.useState('');
  const [reloadTick, setReloadTick] = React.useState(0);
  // The night the shown bosses belong to; differs while a new one loads.
  const [loadedNight, setLoadedNight] = React.useState('');
  const loading = night !== loadedNight;
  const [showResets] = useShowResets();
  // Raiders left out of this night's widgets (a buyer, say), per PC.
  const [leftOutByNight, setLeftOutByNight] =
    React.useState<Record<string, string[]>>(loadNightLeftOut);
  const leftOutList = React.useMemo(
    () => leftOutByNight[night] ?? [],
    [leftOutByNight, night],
  );
  const leftOut = React.useMemo(() => new Set(leftOutList), [leftOutList]);
  const toggleRaider = (name: string) => {
    setLeftOutByNight((prev) => {
      const own = prev[night] ?? [];
      const nextOwn = own.includes(name)
        ? own.filter((n) => n !== name)
        : [...own, name];
      const next = { ...prev };
      // Delete first so a changed night moves to the end (the newest).
      delete next[night];
      if (nextOwn.length) next[night] = nextOwn;
      saveNightLeftOut(next);
      return next;
    });
  };

  React.useEffect(() => {
    let cancelled = false;
    call<{ nights: NightIndex[] }>({ action: 'nights' }).then((response) => {
      if (cancelled) return;
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setNights(response.data.nights);
      setNight((current) => current || response.data.nights[0]?.night || '');
    });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // Left-out raiders' deaths don't count as why a pull ended (the server
  // works the causes out again; the widgets stay up meanwhile).
  const leftOutKey = [...leftOutList].sort().join('|');
  React.useEffect(() => {
    if (!night) return undefined;
    let cancelled = false;
    call<{ night: string; bosses: BossNight[] }>({
      action: 'night',
      night,
      leftOut: leftOutKey ? leftOutKey.split('|') : [],
    }).then((response) => {
      if (cancelled) return;
      setLoadedNight(night);
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setError('');
      setBosses(response.data.bosses);
    });
    return () => {
      cancelled = true;
    };
  }, [night, leftOutKey]);

  if (error && !nights) {
    return (
      <ErrorState
        what="Couldn't load the nights"
        error={error}
        onRetry={() => {
          setError('');
          setReloadTick((t) => t + 1);
        }}
      />
    );
  }
  if (!nights) return <LoadingState label="Loading nights…" />;
  if (!nights.length) {
    return (
      <EmptyState>
        No pulls yet. Once raiders have &quot;Send my Logs&quot; on, each raid
        night shows up here.
      </EmptyState>
    );
  }

  const current = nights.find((n) => n.night === night);
  const totalPulls = current?.bosses.reduce((s, b) => s + b.pulls, 0) ?? 0;
  const totalKills = current?.bosses.reduce((s, b) => s + b.kills, 0) ?? 0;

  // The chosen boss if it was pulled this night, else the most-pulled one.
  const visible = bosses ? withoutEmptyBosses(bosses, showResets) : bosses;
  const shown =
    visible?.find(
      (b) => bossKey(b.encounterId, b.difficultyId) === bossChoice,
    ) ??
    (visible?.length
      ? [...visible].sort((a, b) => b.pulls - a.pulls)[0]
      : undefined);
  const shownKey = shown ? bossKey(shown.encounterId, shown.difficultyId) : '';

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex items-center gap-x-3 flex-wrap gap-y-2">
        <NightPicker
          nights={nights.map((n) => ({
            ...n,
            bosses: withoutEmptyBosses(n.bosses, showResets),
          }))}
          night={night}
          onPick={(n, key) => {
            if (n !== night) setNight(n);
            if (key) setBossChoice(key);
          }}
        />
        {visible && visible.length > 0 && (
          <BossStrip
            bosses={visible}
            boss={shown}
            onPick={(key) => setBossChoice(key)}
          />
        )}
        <span className="text-sm text-foreground">
          Night: {totalPulls} {totalPulls === 1 ? 'pull' : 'pulls'} ·{' '}
          {totalKills} {totalKills === 1 ? 'kill' : 'kills'}
        </span>
        {error && <ErrorState compact error={error} />}
      </div>
      {leftOutList.length > 0 && (
        <div className="flex items-center gap-x-2 flex-wrap gap-y-1 text-xs text-foreground">
          <span>Left out this night:</span>
          {leftOutList.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-x-1.5 rounded border border-panel-line px-1.5 py-0.5 text-foreground-lighter"
            >
              <MiniSwitch
                checked={false}
                onChange={() => toggleRaider(name)}
                label={`Include ${name}`}
              />
              {name}
            </span>
          ))}
          <span>
            Not counted in raiders, avoidable damage or consumables. Why pulls
            ended still counts their deaths.
          </span>
        </div>
      )}

      <div
        className={`flex flex-col gap-y-8 transition-opacity ${
          loading ? 'opacity-50' : ''
        }`}
      >
        {shown && (
          <BossNightCard
            key={shownKey}
            boss={shown}
            onOpenPull={onOpenPull}
            canEdit={canEdit}
            leftOut={leftOut}
            onToggle={toggleRaider}
          />
        )}
        {!bosses && <LoadingState label="Loading this night…" />}
      </div>
    </div>
  );
};
