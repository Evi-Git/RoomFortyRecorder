import Spinner from 'renderer/components/Spinner/Spinner';
import React from 'react';
import { dateTime } from 'renderer/clock';
import { BarChart3, Play, RefreshCw } from 'lucide-react';
import { bossPercent, compact, formatDuration } from '../format';
import { Flag } from '../Coaching';
import ConsumablesPanel from '../Consumables';
import PullMeters, { useRecordingWatch, WatchContext } from '../Meters';
import type { MetersData } from '../Meters';
import { isReset, pullLabel } from '../resets';
import { UnderlineTabs } from '../components/PageHeader/PageHeader';
import { ErrorState, LoadingState } from '../components/States/States';
import BossHealthChart from '../dashboard/BossHealthChart';
import StatTiles from '../dashboard/StatTiles';
import {
  avoidableStat,
  avoidableTotal,
  consumablesStat,
  deathsStat,
  raidDpsStat,
} from '../dashboard/stats';
import AvoidableSection from './AvoidableSection';
import { SECONDARY_BUTTON } from './constants';
import DeathsSection from './DeathsSection';
import DefensivesSection from './DefensivesSection';
import { pullFlagsOf } from './format';
import PlanSection from './PlanSection';
import type { FindVideo, Report, Section, WatchVideo } from './types';
import { FlagWatchButton } from './WatchButtons';

const sectionLabel = (label: string, badge: string, alert = false) => (
  <>
    {label}
    {badge && (
      <span
        className={`text-xs font-normal ${alert ? 'text-error-text' : 'text-foreground'}`}
      >
        {badge}
      </span>
    )}
  </>
);

interface ReportPanelProps {
  selectedId: string | null;
  hasPulls: boolean;
  report: Report | null;
  reportError: string;
  pendingId: string | null;
  onRetry: () => void;
  dpsMeters: { id: string; data: MetersData | null } | null;
  flags: Flag[];
  canEdit: boolean;
  section: Section;
  pickSection: (next: Section) => void;
  expandedDeath: number | null;
  setExpandedDeath: (next: number | null) => void;
  openGroups: number[];
  setOpenGroups: React.Dispatch<React.SetStateAction<number[]>>;
  openRows: string[];
  toggleRow: (key: string) => void;
  findVideo: FindVideo;
  watch: WatchVideo;
  recordingWatch: ReturnType<typeof useRecordingWatch>;
  openInLogs: (r: Report) => void;
  reanalyze: () => void;
  reanalyzing: boolean;
  reanalyzeError: string;
}

/** The selected pull: header, stat tiles, boss health chart, section tabs. */
const ReportPanel = (props: ReportPanelProps) => {
  const {
    selectedId,
    hasPulls,
    report,
    reportError,
    pendingId,
    onRetry,
    dpsMeters,
    flags,
    canEdit,
    section,
    pickSection,
    expandedDeath,
    setExpandedDeath,
    openGroups,
    setOpenGroups,
    openRows,
    toggleRow,
    findVideo,
    watch,
    recordingWatch,
    openInLogs,
    reanalyze,
    reanalyzing,
    reanalyzeError,
  } = props;

  // The streamer's own recording if their Discord name matches a raider,
  // otherwise anyone's recording of the pull.
  const flagVideo = (streamer: string) => {
    const match = report?.roster.find(
      (p) => p.name.toLowerCase() === streamer.toLowerCase(),
    );
    return (match && findVideo(match.name)) || findVideo();
  };

  if (reportError) {
    return (
      <ErrorState
        what="Couldn't load this report"
        error={reportError}
        onRetry={onRetry}
      />
    );
  }
  // While a newly picked pull loads, don't show the previous one. With no
  // pull picked both ids are null, which isn't a pull being analyzed.
  if (
    selectedId !== null &&
    pendingId === selectedId &&
    (!report || report.id !== selectedId)
  ) {
    return <LoadingState label="Still analyzing this pull…" />;
  }
  if (!report || report.id !== selectedId) {
    return hasPulls ? <LoadingState label="Loading the report…" /> : null;
  }

  const r = report;
  const kill = r.result === 'kill';
  const flagsHere = pullFlagsOf(flags, r.startedAt, r.duration);
  const wholeRaidVideo = findVideo();
  const meters = dpsMeters && dpsMeters.id === r.id ? dpsMeters.data : null;
  const consumables = consumablesStat(r.prep);

  return (
    <div className="flex flex-col gap-y-4">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-foreground-lighter">
              {pullLabel(r)} · {r.encounterName}
            </h2>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
              <span
                className={`font-mono font-semibold num ${kill ? 'text-success' : 'text-foreground-lighter'}`}
              >
                {kill ? 'Kill' : bossPercent(r.bossPercent)} ·{' '}
                {formatDuration(r.duration)}
              </span>
              <span
                className="text-[13px] text-foreground"
                title={
                  isReset(r)
                    ? r.difficulty
                    : `Pull ${r.totalPullNumber} overall · ${r.difficulty}`
                }
              >
                {r.startedAt ? `${dateTime(r.startedAt)} · ` : ''}
                {r.difficulty} · log from {r.uploadedBy || 'unknown'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={SECONDARY_BUTTON}
              disabled={!wholeRaidVideo}
              title={
                wholeRaidVideo
                  ? `Open ${wholeRaidVideo.player?._name ? `${wholeRaidVideo.player._name}'s` : 'a'} recording at the pull start`
                  : 'No recording of this pull'
              }
              onClick={() => wholeRaidVideo && watch(wholeRaidVideo, 0, 0)}
            >
              <Play size={14} /> Watch pull
            </button>
            <button
              type="button"
              className={SECONDARY_BUTTON}
              onClick={() => openInLogs(r)}
              title="Open this pull on the Logs page"
            >
              <BarChart3 size={14} /> Open in Logs
            </button>
            {canEdit && (
              <button
                type="button"
                className={SECONDARY_BUTTON}
                disabled={reanalyzing}
                onClick={reanalyze}
                title="Rebuild this report with the current note and avoidable list"
              >
                {reanalyzing ? (
                  <Spinner size={14} decorative />
                ) : (
                  <RefreshCw size={14} />
                )}{' '}
                {reanalyzing ? 'Re-running…' : 'Re-run'}
              </button>
            )}
          </div>
        </div>
        {reanalyzeError && (
          <p role="alert" className="mt-2 text-xs text-error-text">
            {`Couldn't re-run this report: ${reanalyzeError}`}
          </p>
        )}
        {r.wipe?.text && (
          <p className="mt-2 text-sm text-foreground-lighter">{r.wipe.text}</p>
        )}
      </div>

      <StatTiles
        tiles={[
          {
            key: 'dps',
            label: 'Raid DPS',
            stat:
              dpsMeters && dpsMeters.id === r.id
                ? raidDpsStat(meters, compact)
                : 'loading',
          },
          { key: 'deaths', label: 'Deaths', stat: deathsStat(r.deaths) },
          {
            key: 'avoidable',
            label: 'Avoidable hits',
            stat: avoidableStat(r.avoidable, r.spellNames),
          },
          { key: 'consumables', label: 'Consumables', stat: consumables },
        ]}
      />

      <BossHealthChart
        curve={r.bossHpCurve ?? []}
        duration={r.duration}
        deaths={r.deaths}
        flags={flagsHere.map((f) => ({ t: f.t, label: f.note || 'Flagged' }))}
        canWatchDeath={(death) => Boolean(findVideo(death.name))}
        onWatchDeath={(death) => {
          const video = findVideo(death.name);
          if (video) watch(video, death.t);
        }}
      />

      {flagsHere.length > 0 && (
        <div className="flex flex-col gap-y-1">
          {flagsHere.map((f) => (
            <div key={f.id} className="flex items-center gap-x-2 text-sm">
              <span className="font-semibold tabular-nums text-brand">
                ⚑ {formatDuration(f.t)}
              </span>
              <span className="text-foreground-lighter">
                {f.note || 'Flagged'}
              </span>
              <span className="text-xs text-foreground">
                {f.by}
                {f.streamer ? ` watching ${f.streamer}` : ''}
              </span>
              <FlagWatchButton
                streamer={f.streamer}
                seconds={f.t}
                flagVideo={flagVideo}
                watch={watch}
              />
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="mb-3 border-b border-panel-line">
          <UnderlineTabs<Section>
            label="Pull sections"
            value={section}
            onChange={pickSection}
            items={[
              {
                key: 'deaths',
                label: sectionLabel('Deaths', String(r.deaths.length)),
              },
              { key: 'meters', label: 'Meters' },
              {
                key: 'defensives',
                label: sectionLabel(
                  'Defensives',
                  r.defensives
                    ? String(
                        r.defensives.players.reduce(
                          (n, p) => n + p.uses.length,
                          0,
                        ),
                      )
                    : '',
                ),
              },
              {
                key: 'plan',
                label: sectionLabel(
                  'Cooldown plan',
                  r.plan.parsed
                    ? r.plan.summary.missed
                      ? `${r.plan.summary.missed} missed`
                      : 'all good'
                    : '',
                  r.plan.summary.missed > 0,
                ),
              },
              {
                key: 'avoidable',
                label: sectionLabel(
                  'Avoidable hits',
                  String(avoidableTotal(r.avoidable)),
                ),
              },
              { key: 'consumables', label: 'Consumables & buffs' },
            ]}
          />
        </div>
        {section === 'deaths' && (
          <DeathsSection
            report={r}
            canEdit={canEdit}
            expandedDeath={expandedDeath}
            setExpandedDeath={setExpandedDeath}
            openGroups={openGroups}
            setOpenGroups={setOpenGroups}
            findVideo={findVideo}
            watch={watch}
          />
        )}
        {section === 'meters' && (
          <WatchContext.Provider value={recordingWatch}>
            <PullMeters
              key={r.id}
              pullId={r.id}
              encounterId={r.encounterId}
              difficultyId={r.difficultyId}
            />
          </WatchContext.Provider>
        )}
        {section === 'defensives' && (
          <DefensivesSection
            report={r}
            openRows={openRows}
            toggleRow={toggleRow}
            findVideo={findVideo}
            watch={watch}
          />
        )}
        {section === 'plan' && (
          <PlanSection
            r={r}
            openRows={openRows}
            toggleRow={toggleRow}
            findVideo={findVideo}
            watch={watch}
          />
        )}
        {section === 'avoidable' && (
          <AvoidableSection
            report={r}
            openRows={openRows}
            toggleRow={toggleRow}
            findVideo={findVideo}
            watch={watch}
          />
        )}
        {section === 'consumables' && (
          <ConsumablesPanel prep={r.prep ?? null} scope="This pull" />
        )}
      </div>
    </div>
  );
};

export default ReportPanel;
