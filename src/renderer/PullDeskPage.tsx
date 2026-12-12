import React from 'react';
import { Settings2 } from 'lucide-react';
import { Dispatch, RefObject, SetStateAction } from 'react';
import { AppState, Pages, RendererVideo, StorageFilter } from 'main/types';
import { VideoCategory } from 'types/VideoCategory';
import { getCategoryIndex } from './rendererutils';
import { setConfigValue } from './useSettings';
import { useRecordingWatch } from './Meters';
import { setLogsTarget } from './logs/openTarget';
import { TabsContext } from './tabs/tabs';
import { usePageTarget } from './nav/targets';
import { useShowResets } from './resets';
import { PageHeader, UnderlineTabs } from './components/PageHeader/PageHeader';
import { ErrorState } from './components/States/States';
import { recentNights } from './logs/nightCalendar';
import ActionsBar from './pulldesk/ActionsBar';
import { call } from './pulldesk/api';
import BossSettingsPanel from './pulldesk/BossSettingsPanel';
import { WATCH_LEAD_SECONDS } from './pulldesk/constants';
import { local, PREF } from './prefs';
import {
  difficultyOf,
  loadSection,
  loadView,
  nightOf,
  todayKey,
} from './pulldesk/format';
import PullList from './pulldesk/PullList';
import ReportPanel from './pulldesk/ReportPanel';
import SummaryViews from './pulldesk/SummaryViews';
import type { Report, Section, View } from './pulldesk/types';
import { usePullConfig, useCoachInfo } from './pulldesk/usePullConfig';
import { usePullList } from './pulldesk/usePullList';
import { usePullReport } from './pulldesk/usePullReport';
import { bossPercentHintsOf, findReportVideo } from './pulldesk/videos';

/**
 * [RoomFortyRecorder] Pull desk page: a report for every tracked raid pull,
 * built by the guild server from one raider's combat log.
 *
 * - Left: pulls by night, newest first.
 * - Right: the selected pull's wipe cause, deaths (with a Watch button that
 *   opens the dead raider's recording 10 s earlier), cooldown plan check and
 *   avoidable hits. The Boss settings tab holds the note, avoidable spells
 *   and Discord channel for that boss.
 */

interface IProps {
  videoState: RendererVideo[];
  setAppState: Dispatch<SetStateAction<AppState>>;
  persistentProgressRef: RefObject<number>;
}

const PullDeskPage = (props: IProps) => {
  const { videoState, setAppState, persistentProgressRef } = props;
  // Meters' "open a recording at this moment".
  const recordingWatch = useRecordingWatch(
    videoState,
    setAppState,
    persistentProgressRef,
  );

  const [showResets, setShowResets] = useShowResets();
  // Opens the Logs page in a new tab (with tabs on), for "Open in Logs".
  const tabsApi = React.useContext(TabsContext);
  const {
    pulls,
    error,
    loading,
    setPicked,
    showTarget,
    nightList,
    shownNights,
    openedRef,
    selectedId,
    setSelectedId,
    listTick,
    loadPulls,
    firstPull,
  } = usePullList(showResets);
  const [difficulty, setDifficulty] = React.useState<string>(() =>
    local.getString(PREF.pulldeskDifficulty, 'All'),
  );
  const [tab, setTab] = React.useState<'report' | 'boss'>('report');
  const { canEdit, tracked } = usePullConfig();
  const [expandedDeath, setExpandedDeath] = React.useState<number | null>(null);
  const [section, setSection] = React.useState<Section>(loadSection);
  const [openGroups, setOpenGroups] = React.useState<number[]>([]);
  // Expanded per-player rows in the plan and avoidable sections.
  const [openRows, setOpenRows] = React.useState<string[]>([]);
  const [view, setView] = React.useState<View>(loadView);
  // Bumped after an import so the summary views reload.
  const [importTick, setImportTick] = React.useState(0);
  const reloadSummaries = React.useCallback(
    () => setImportTick((k) => k + 1),
    [],
  );

  const changeView = (next: View) => {
    setView(next);
    local.setString(PREF.pulldeskView, next);
  };

  // From a summary: open that pull's report in the Pulls view.
  const openPull = (id: string) => {
    openedRef.current = id;
    setSelectedId(id);
    setTab('report');
    const month = recentNights(nightList, 30, todayKey());
    if (month.length) setPicked(month);
    changeView('pulls');
  };

  // Refetch the open report when it's selected, and when its summary
  // changes (e.g. a note was saved and the server recomputed it).
  const selectedSummary = pulls.find((pull) => pull.id === selectedId);
  const summaryKey = selectedSummary
    ? `${selectedSummary.status}-${JSON.stringify(selectedSummary.plan)}-${selectedSummary.avoidableHits}`
    : '';
  const {
    report,
    reportError,
    setReportError,
    pendingId,
    dpsMeters,
    setReportTick,
  } = usePullReport(selectedId, summaryKey);
  // Flags from Watch live (last 30 days) and whether you're an officer.
  const { flags, officer } = useCoachInfo(listTick);

  // Ctrl+K and Home open the Dashboard at a night, and a pull on it.
  usePageTarget(Pages.PullDesk, (target) => {
    showTarget(target);
    // Whatever the saved difficulty filter says, the pull must be listed.
    setDifficulty('All');
    setExpandedDeath(null);
    setOpenGroups([]);
    setReportError('');
    setTab('report');
    changeView('pulls');
  });

  /** This raider's recording of the selected pull, if we have it. */
  const findVideo = (name?: string) =>
    findReportVideo(videoState, report, name);

  const watch = (
    video: RendererVideo,
    seconds: number,
    lead = WATCH_LEAD_SECONDS,
  ) => {
    persistentProgressRef.current = Math.max(0, seconds - lead);
    setConfigValue('selectedCategory', getCategoryIndex(VideoCategory.Raids));
    setAppState((prev) => ({
      ...prev,
      page: Pages.None,
      category: VideoCategory.Raids,
      selectedVideos: [video],
      multiPlayerMode: false,
      playing: false,
      videoFilterTags: [],
      storageFilter: StorageFilter.BOTH,
      dateRangeFilter: { startDate: null, endDate: null },
    }));
  };

  // Picking a pull: show its report, with nothing expanded.
  const selectPull = (id: string) => {
    setSelectedId(id);
    setExpandedDeath(null);
    setOpenGroups([]);
    setReportError('');
    setTab('report');
  };

  const pickDifficulty = (next: string) => {
    setDifficulty(next);
    local.setString(PREF.pulldeskDifficulty, next);
    // Keep a pull selected that the list still shows.
    const visible =
      next === 'All'
        ? pulls
        : pulls.filter((pull) => difficultyOf(pull.difficultyId) === next);
    if (visible.length && !visible.some((pull) => pull.id === selectedId)) {
      setSelectedId(firstPull(visible)?.id ?? visible[0].id);
      setExpandedDeath(null);
      setOpenGroups([]);
      setReportError('');
    }
  };

  const toggleRow = (key: string) =>
    setOpenRows((rows) =>
      rows.includes(key) ? rows.filter((k) => k !== key) : [...rows, key],
    );

  const [reanalyzing, setReanalyzing] = React.useState(false);
  const [reanalyzeError, setReanalyzeError] = React.useState<{
    id: string;
    text: string;
  } | null>(null);

  const reanalyze = async () => {
    if (!report || reanalyzing) return;
    setReanalyzing(true);
    setReanalyzeError(null);
    try {
      const response = await call({ action: 'reanalyze', id: report.id });
      if (!response.ok) {
        setReanalyzeError({ id: report.id, text: response.error });
        return;
      }
      loadPulls();
      setReportTick((tick) => tick + 1);
    } finally {
      setReanalyzing(false);
    }
  };

  const pickSection = (next: Section) => {
    setSection(next);
    local.setString(PREF.pulldeskSection, next);
  };

  // "Open in Logs": the Logs page opens (in a new tab) on this pull.
  const openInLogs = (r: Report) => {
    const night =
      selectedSummary?.night ??
      (r.startedAt ? nightOf(r.startedAt) : todayKey());
    setLogsTarget({ night, pullId: r.id });
    if (tabsApi) {
      tabsApi.openTab({ page: Pages.Logs });
    } else {
      setAppState((prev) => ({ ...prev, page: Pages.Logs }));
    }
  };

  const currentReport = report && report.id === selectedId ? report : null;
  const encounterId =
    selectedSummary?.encounterId ?? currentReport?.encounterId;

  const viewTabs: { key: View; label: string }[] = [
    { key: 'pulls', label: 'Pulls' },
    { key: 'night', label: 'Night summary' },
    { key: 'progression', label: 'Progression' },
    { key: 'reclears', label: 'Reclears' },
    { key: 'compare', label: 'Compare' },
    { key: 'journal', label: 'Journal' },
  ];

  return (
    <div className="flex flex-col w-full h-full bg-walnut text-foreground-lighter pt-[var(--topbar-height)]">
      <PageHeader
        title="Dashboard"
        tabs={viewTabs}
        tab={view}
        onTab={changeView}
        actions={
          <ActionsBar
            view={view}
            nightList={nightList}
            shownNights={shownNights}
            setPicked={setPicked}
            loadPulls={loadPulls}
            bossPercentHints={bossPercentHintsOf(videoState)}
            tracked={tracked}
            canEdit={canEdit}
            officer={officer}
            reloadSummaries={reloadSummaries}
          />
        }
        className="px-7 pt-5"
      />

      {error && (
        <div className="px-7 pt-4">
          <ErrorState
            what="Couldn't load the pulls"
            error={error}
            onRetry={() => loadPulls()}
          />
        </div>
      )}

      {view !== 'pulls' && (
        <SummaryViews
          view={view}
          importTick={importTick}
          canEdit={canEdit}
          onOpenPull={openPull}
          changeView={changeView}
        />
      )}

      <div
        className={`flex flex-1 min-h-0 gap-x-6 px-7 pt-4 ${view === 'pulls' ? '' : 'hidden'}`}
      >
        <div className="w-[280px] shrink-0 overflow-y-auto pb-4 pr-1">
          <PullList
            loading={loading}
            pulls={pulls}
            error={error}
            difficulty={difficulty}
            showResets={showResets}
            setShowResets={setShowResets}
            selectedId={selectedId}
            shownNights={shownNights}
            onPickDifficulty={pickDifficulty}
            onSelect={selectPull}
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col">
          {encounterId !== undefined && (
            <div className="mb-3 border-b border-panel-line">
              <UnderlineTabs<'report' | 'boss'>
                label="Report or boss settings"
                value={tab}
                onChange={setTab}
                items={[
                  { key: 'report', label: 'Report' },
                  {
                    key: 'boss',
                    label: (
                      <>
                        <Settings2 size={14} /> Boss settings
                      </>
                    ),
                  },
                ]}
              />
            </div>
          )}
          <div className="flex-1 overflow-y-auto pb-4">
            {tab === 'report' || encounterId === undefined ? (
              <ReportPanel
                selectedId={selectedId}
                hasPulls={pulls.length > 0}
                report={report}
                reportError={reportError}
                pendingId={pendingId}
                onRetry={() => setReportTick((tick) => tick + 1)}
                dpsMeters={dpsMeters}
                flags={flags}
                canEdit={canEdit}
                section={section}
                pickSection={pickSection}
                expandedDeath={expandedDeath}
                setExpandedDeath={setExpandedDeath}
                openGroups={openGroups}
                setOpenGroups={setOpenGroups}
                openRows={openRows}
                toggleRow={toggleRow}
                findVideo={findVideo}
                watch={watch}
                recordingWatch={recordingWatch}
                openInLogs={openInLogs}
                reanalyze={reanalyze}
                reanalyzing={reanalyzing}
                reanalyzeError={
                  reanalyzeError?.id === selectedId ? reanalyzeError.text : ''
                }
              />
            ) : (
              <BossSettingsPanel
                key={encounterId}
                encounterId={encounterId}
                encounterName={
                  selectedSummary?.encounterName ??
                  currentReport?.encounterName ??
                  ''
                }
                canEdit={canEdit}
                lastParse={currentReport?.plan ?? null}
                onSaved={() => loadPulls()}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default PullDeskPage;
