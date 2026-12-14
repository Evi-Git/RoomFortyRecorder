import {
  ActivityStatus,
  AppState,
  CombatLoggingStatus,
  ErrorReport,
  MicStatus,
  RecStatus,
  SaveStatus,
} from 'main/types';
import { Dispatch, SetStateAction } from 'react';
import { ConfigurationSchema } from 'config/configSchema';
import MicrophoneStatus from './MicStatus';
import Status from './Status';
import ErrorReporter from './ErrorReporter';
import CloudStatus, { signInRow } from './CloudStatus';
import Dot, { TONE_TEXT } from './Dot';
import SidebarUploadWidget, { useCloudTransfers } from './SidebarUploadWidget';
import {
  pullLine,
  recorderLine,
  serverLine,
  watcherLine,
} from 'renderer/sidebarStatus';
import {
  useLastPull,
  useServerCheck,
  useUploadFailureCount,
} from 'renderer/useSidebarStatus';
import { sidebarLabels } from 'renderer/sidebarLabels';
import { describeUpload } from 'renderer/uploadLines';
import { cn } from 'renderer/components/utils';
import { Pages } from 'main/types';
import { useGoTo } from 'renderer/nav/goTo';
import { useAddonSync } from 'renderer/addon/useAddonSync';
import { describeAddonSync } from 'renderer/addon/addonStatus';

type ApplicationStatusCardProps = {
  recorderStatus: RecStatus;
  error: string;
  micStatus: MicStatus;
  errorReports: ErrorReport[];
  savingStatus: SaveStatus;
  config: ConfigurationSchema;
  setConfig?: Dispatch<SetStateAction<ConfigurationSchema>>;
  appState: AppState;
  activityStatus: ActivityStatus | null;
  combatLoggingStatus: CombatLoggingStatus;
  setPreviewEnabled: Dispatch<SetStateAction<boolean>>;
  /** Folded sidebar: just the recorder's status dot (details on hover). */
  compact?: boolean;
};

const ApplicationStatusCard = ({
  recorderStatus,
  error,
  micStatus,
  errorReports,
  savingStatus,
  config,
  setConfig,
  appState,
  activityStatus,
  combatLoggingStatus,
  setPreviewEnabled,
  compact = false,
}: ApplicationStatusCardProps) => {
  const goTo = useGoTo();
  const { status: addonStatus } = useAddonSync();
  const addonInfo = describeAddonSync(addonStatus);
  const addonNeedsUpdate =
    Boolean(addonStatus?.bundledVersion) &&
    addonStatus?.addonUpToDate === false;
  const addonDotTone: 'good' | 'warn' | 'bad' | 'brass' | 'quiet' =
    addonStatus?.state === 'error'
      ? 'bad'
      : addonStatus?.state === 'noWowPath'
        ? 'warn'
        : addonStatus?.state === 'syncing' || addonNeedsUpdate
          ? 'brass'
          : addonStatus?.state === 'synced'
            ? 'good'
            : 'quiet';
  const signInState = appState.cloudStatus.signIn.state;
  const server = useServerCheck(signInState);
  const lastPull = useLastPull();
  const failedUploads = useUploadFailureCount();
  const transfers = useCloudTransfers();
  const labels = sidebarLabels(appState.language);
  const pull = pullLine(
    lastPull,
    lastPull ? describeUpload(lastPull).text : '',
    labels,
  );
  // The combat log folder can't be watched: nothing will record from it.
  const watcher = watcherLine(combatLoggingStatus, labels);
  // "Ready to record" in a green dot while the folder is unwatched would be
  // untrue, so the dot turns yellow (text kept); when it is red or brass
  // already (recording, broken) the folded card's small dot carries it.
  const recTone = recorderLine(recorderStatus, error, labels).tone;
  const mainDot: 'warn' | undefined =
    watcher && (recTone === 'good' || recTone === 'quiet') ? 'warn' : undefined;

  if (compact) {
    // Folded sidebar: one dot for the recorder, a small second dot when the
    // guild server needs a look; the lines are in the hover card.
    const rec = recorderLine(recorderStatus, error, labels);
    const row = signInRow(appState.cloudStatus, appState.language);
    const srv = serverLine({
      variant: row.variant,
      rowLabel: row.rowLabel,
      userName: config.cloudDiscordName,
      server,
      labels,
    });
    // The second dot: the server needs a look, uploads gave up, or the last
    // pull wasn't sent.
    let attention: 'bad' | 'warn' | null = null;
    if (srv.tone === 'warn') attention = 'warn';
    if (srv.tone === 'bad' || failedUploads > 0 || pull?.tone === 'bad')
      attention = 'bad';
    if (!attention && pull?.tone === 'warn') attention = 'warn';
    if (watcher && !mainDot && !attention) attention = 'warn';
    if (!attention && addonInfo.showInSidebar && addonStatus?.state === 'error')
      attention = 'bad';
    if (
      !attention &&
      addonInfo.showInSidebar &&
      addonStatus?.state === 'noWowPath' &&
      addonStatus.autoSync
    )
      attention = 'warn';
    const summary = (
      <>
        <span className={cn('text-sm font-semibold', TONE_TEXT[rec.tone])}>
          {rec.text}
        </span>
        <span className={cn('text-xs', TONE_TEXT[srv.tone])}>
          {srv.trail ? `${srv.lead} · ${srv.trail}` : srv.lead}
        </span>
        {addonInfo.showInSidebar && (
          <span
            title={addonInfo.detail}
            className={cn('text-xs', TONE_TEXT[addonDotTone])}
          >
            {addonInfo.shortLabel}
          </span>
        )}
        {watcher && (
          <span
            title={watcher.title}
            className={cn('text-xs', TONE_TEXT[watcher.tone])}
          >
            {watcher.text}
          </span>
        )}
        {failedUploads > 0 && (
          <span className={cn('text-xs', TONE_TEXT.bad)}>
            {`${failedUploads} upload${failedUploads === 1 ? '' : 's'} failed`}
          </span>
        )}
        {pull && (
          <span className={cn('text-xs', TONE_TEXT[pull.tone])}>
            {pull.text}
          </span>
        )}
      </>
    );
    return (
      <>
        <SidebarUploadWidget transfers={transfers} compact />
        <div className="w-full rounded-[10px] border border-panel-line bg-panel-raised/40 py-2 mb-2 flex justify-center">
          <div className="relative">
            <Status
              status={recorderStatus}
              error={error}
              savingStatus={savingStatus}
              config={config}
              appState={appState}
              activityStatus={activityStatus}
              combatLoggingStatus={combatLoggingStatus}
              setPreviewEnabled={setPreviewEnabled}
              compact
              summary={summary}
              dotTone={mainDot}
            />
            {attention && (
              <Dot
                tone={attention}
                className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 pointer-events-none shadow-none ring-2 ring-panel/75"
              />
            )}
          </div>
        </div>
      </>
    );
  }

  // [RoomFortyRecorder] Status card: line 1 is the recorder (ready, recording,
  // not ready) with the mic and crash icons; line 2 the guild server and
  // sign-in; active upload/download bar (spec §6); line 3 the last pull.
  return (
    <div className="w-full rounded-[10px] border border-panel-line bg-panel-raised/40 p-3 mb-2 flex flex-col gap-y-2">
      <div className="flex items-center gap-x-2">
        <div className="min-w-0 flex-1">
          <Status
            status={recorderStatus}
            error={error}
            savingStatus={savingStatus}
            config={config}
            appState={appState}
            activityStatus={activityStatus}
            combatLoggingStatus={combatLoggingStatus}
            setPreviewEnabled={setPreviewEnabled}
            dotTone={mainDot}
          />
        </div>
        <div className="flex items-center gap-x-1.5 text-foreground shrink-0 [&_svg]:w-4 [&_svg]:h-4">
          <MicrophoneStatus micStatus={micStatus} appState={appState} />
          <ErrorReporter errorReports={errorReports} appState={appState} />
        </div>
      </div>
      <CloudStatus
        appState={appState}
        setPreviewEnabled={setPreviewEnabled}
        userName={config.cloudDiscordName}
        setConfig={setConfig}
        server={server}
      />
      {addonInfo.showInSidebar && (
        <button
          type="button"
          data-status="addon-sync"
          data-state={addonStatus?.state ?? 'unknown'}
          title={addonInfo.detail}
          onClick={() =>
            goTo({ page: Pages.Settings, target: { tab: 'game' } })
          }
          className={cn(
            'pl-4 text-left text-xs leading-4 font-sans m-0 flex items-center gap-x-1.5 min-w-0 rounded hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
            TONE_TEXT[addonDotTone],
          )}
        >
          <Dot
            tone={addonDotTone}
            pulse={addonStatus?.state === 'syncing'}
            className="h-1.5 w-1.5 shrink-0 shadow-none"
          />
          <span className="truncate">{addonInfo.shortLabel}</span>
        </button>
      )}
      <SidebarUploadWidget transfers={transfers} />
      {watcher && (
        <p
          data-status="log-watcher"
          data-state={watcher.tone}
          title={watcher.title}
          className={cn(
            'pl-4 text-xs leading-4 font-sans m-0 flex items-start gap-x-1.5 min-w-0',
            TONE_TEXT[watcher.tone],
          )}
        >
          <Dot tone="warn" className="mt-[3px] h-1.5 w-1.5 shadow-none" />
          <span>{watcher.text}</span>
        </p>
      )}
      {pull && (
        <p
          data-status="last-pull"
          data-state={pull.tone}
          title={pull.title}
          className={cn(
            'pl-4 text-xs leading-4 font-sans m-0 flex items-center gap-x-1.5 min-w-0',
            TONE_TEXT[pull.tone],
          )}
        >
          {pull.tone === 'brass' && <Dot tone="brass" pulse />}
          <span className="truncate">{pull.text}</span>
        </p>
      )}
    </div>
  );
};

export default ApplicationStatusCard;
