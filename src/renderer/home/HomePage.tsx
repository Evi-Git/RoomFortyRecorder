/**
 * [RoomFortyRecorder] Home ("Your week"): the page the app opens on. A
 * header, a row of "needs your attention" chips, and cards (cards/index.ts).
 * It stays mounted while its tab is hidden, so nothing is fetched then.
 */
import React from 'react';
import { Search } from 'lucide-react';
import {
  CombatLoggingStatus,
  Pages,
  RecStatus,
  RendererVideo,
} from 'main/types';
import type { AppState } from 'main/types';
import { ConfigurationSchema } from 'config/configSchema';
import { TabContext } from '../tabs/tabs';
import { useGoTo } from '../nav/goTo';
import { openPalette } from '../nav/paletteOpen';
import { allows, usePermissions } from '../usePermissions';
import { call } from '../pulldesk/api';
import { daysToCover, type CalendarNight } from '../logs/nightCalendar';
import { todayKey } from '../pulldesk/format';
import {
  pullLine,
  recorderLine,
  serverLine,
  watcherLine,
} from '../sidebarStatus';
import { sidebarLabels } from '../sidebarLabels';
import {
  useLastPull,
  useServerCheck,
  useUploadFailureCount,
} from '../useSidebarStatus';
import { describeUpload } from '../uploadLines';
import { signInRow } from '../containers/ApplicationStatusCard/CloudStatus';
import {
  attentionChips,
  dateLine,
  homeTitle,
  isRaidNightToday,
  latestNight,
  RECENT_DAYS,
  recorderFix,
  type UpdateState,
  type AttentionChip,
} from './model';
import { HOME_CARDS } from './cards';
import { FOCUS } from './cards/Card';
import type { HomePull } from './model';
import type { WeekData } from './cards/types';
import { useCardData } from './useCardData';
import { cn } from '../components/utils';

type Props = {
  recorderStatus: RecStatus;
  /** The recorder's own message for its broken states. */
  recorderError: string;
  config: ConfigurationSchema;
  appState: AppState;
  combatLoggingStatus: CombatLoggingStatus;
  videoState: RendererVideo[];
  /** An app update has been downloaded and is waiting for a restart. */
  updateAvailable: boolean;
};

const ipc = window.electron.ipcRenderer;

/** Raid nights and the last weeks of pulls (what the Dashboard reads). */
const loadWeek = async () => {
  const nights = await call<{ nights: CalendarNight[] }>({ action: 'nights' });
  if (!nights.ok) return nights;
  const newest = latestNight(nights.data.nights);
  const days = Math.max(RECENT_DAYS, daysToCover(newest, todayKey()));
  const list = await call<{ pulls: HomePull[] }>({ action: 'list', days });
  if (!list.ok) return list;
  return {
    ok: true as const,
    data: { nights: nights.data.nights, pulls: list.data.pulls } as WeekData,
  };
};

/** The app updater's state, as the sidebar's version line reads it. */
const useUpdateState = (): UpdateState => {
  const [state, setState] = React.useState<UpdateState>('idle');
  React.useEffect(() => {
    let live = true;
    // A push that lands first beats the slower first answer.
    let pushed = false;
    ipc
      .invoke('getUpdateStatus', [])
      .then((s) => {
        const next = (s as { state?: UpdateState } | null)?.state;
        if (live && !pushed && next) setState(next);
      })
      .catch(() => {});
    const unsubscribe = ipc.on('updateStatus', (s) => {
      pushed = true;
      const next = (s as { state?: UpdateState } | null)?.state;
      if (next) setState(next);
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);
  return state;
};

const DOT: Record<AttentionChip['tone'], string> = {
  bad: 'bg-error-text',
  warn: 'bg-warning',
  good: 'bg-success',
};

const Chip = ({
  chip,
  onAct,
}: {
  chip: AttentionChip;
  onAct: (chip: AttentionChip) => void;
}) => {
  const inner = (
    <>
      <span
        aria-hidden="true"
        className={cn('h-2 w-2 shrink-0 rounded-full', DOT[chip.tone])}
      />
      <span>{chip.text}</span>
    </>
  );
  const base =
    'flex items-center gap-x-2 rounded-xl border border-border-subtle bg-panel px-3 py-2 text-[13px] text-foreground-lighter shadow-control transition-colors';
  return chip.action ? (
    <button
      type="button"
      title={chip.title}
      onClick={() => onAct(chip)}
      className={cn(base, 'hover:border-brand/60 hover:bg-panel-raised', FOCUS)}
    >
      {inner}
    </button>
  ) : (
    <div title={chip.title} className={base}>
      {inner}
    </div>
  );
};

const HomePage = ({
  recorderStatus,
  recorderError,
  config,
  appState,
  combatLoggingStatus,
  videoState,
  updateAvailable,
}: Props) => {
  const { active } = React.useContext(TabContext);
  const goTo = useGoTo();
  const permissions = usePermissions();
  const labels = sidebarLabels(appState.language);

  const updateState = useUpdateState();
  // The app's own version, as the guild server's /health reports it back
  // (the one-time updateVersionDisplay message is missed by a later Home).
  const health = useCardData<{ app?: string }>({
    active,
    load: async () => {
      const r = await call<{ app?: string }>({ action: 'serverHealth' });
      return r;
    },
    everyMs: 10 * 60 * 1000,
  });
  const appVersion = health.data?.app || undefined;

  const canAnalysis = allows(permissions, 'analysisView');
  const signInState = appState.cloudStatus.signIn.state;
  const week = useCardData<WeekData>({
    active,
    enabled: canAnalysis,
    load: loadWeek,
    // pullDeskUpdated and live resync keep it fresh; this is the fallback.
    everyMs: 5 * 60 * 1000,
    ipcEvents: ['pullDeskUpdated'],
    refetchKey: `${config.cloudDiscordName}:${permissions?.viewAs ?? ''}`,
    refreshKey: signInState === 'connected' ? 'connected' : '',
  });

  // The status card's own lines (sidebarStatus.ts), so the two agree.
  const server = useServerCheck(signInState);
  const lastPull = useLastPull();
  const failedUploads = useUploadFailureCount();
  const row = signInRow(appState.cloudStatus, appState.language);
  const chips = attentionChips({
    recorder: recorderLine(recorderStatus, recorderError, labels),
    recorderAction: recorderFix(recorderStatus, recorderError),
    server: serverLine({
      variant: row.variant,
      rowLabel: row.rowLabel,
      userName: config.cloudDiscordName,
      server,
      labels,
    }),
    serverConnected: row.variant === 'connected',
    signingIn: signInState === 'connecting',
    serverCheck: server,
    watcher: watcherLine(combatLoggingStatus, labels),
    pull: pullLine(
      lastPull,
      lastPull ? describeUpload(lastPull).text : '',
      labels,
    ),
    failedUploads,
    updateState,
    updateReady: updateAvailable,
    appVersion,
  });
  const onChip = (chip: AttentionChip) => {
    if (chip.action?.kind === 'settings')
      goTo({ page: Pages.Settings, target: { tab: chip.action.tab } });
    else if (chip.action?.kind === 'update') ipc.sendMessage('doAppUpdate', []);
  };

  const nights = canAnalysis ? (week.data?.nights ?? []) : [];
  const lastNight = latestNight(nights);
  const name = config.cloudDiscordName;
  const cardProps = {
    active,
    goTo,
    permissions,
    userName: name,
    signInState,
    language: appState.language,
    week,
    videoState,
  };

  return (
    <main
      aria-label="Home"
      className="flex h-full w-full flex-col gap-y-5 overflow-y-auto px-7 pb-8 pt-5 text-foreground-lighter"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="flex flex-col gap-y-1">
          <p className="m-0 text-[13px] text-foreground">
            {dateLine(new Date(), isRaidNightToday(nights, todayKey()))}
          </p>
          <h1 className="m-0 font-display text-[26px] font-semibold tracking-[-0.02em] leading-8 text-foreground-lighter">
            {homeTitle(name)}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openPalette}
            className={cn(
              'flex h-9 items-center gap-x-2 rounded-lg border border-panel-line bg-panel px-3.5 text-sm font-medium text-foreground-lighter shadow-control transition-colors hover:border-foreground/30 hover:bg-panel-raised',
              FOCUS,
            )}
          >
            <Search size={14} aria-hidden="true" />
            Search or jump to…
            <kbd className="rounded border border-panel-line bg-panel-raised px-1.5 py-0.5 font-mono text-[11px] text-foreground">
              Ctrl K
            </kbd>
          </button>
          {lastNight && (
            <button
              type="button"
              onClick={(e) =>
                goTo(
                  { page: Pages.PullDesk, target: { night: lastNight } },
                  { newTab: e.ctrlKey || e.metaKey },
                )
              }
              onAuxClick={(e) => {
                if (e.button === 1)
                  goTo(
                    { page: Pages.PullDesk, target: { night: lastNight } },
                    { newTab: true },
                  );
              }}
              className={cn(
                'flex h-9 items-center rounded-lg bg-brand px-3.5 text-sm font-semibold text-primary-foreground shadow-control transition-all hover:brightness-105',
                FOCUS,
              )}
            >
              Open last night
            </button>
          )}
        </div>
      </div>

      <section
        aria-label="Needs your attention"
        className="flex flex-wrap gap-2"
      >
        {chips.map((chip) => (
          <Chip key={chip.id} chip={chip} onAct={onChip} />
        ))}
      </section>

      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}
      >
        {HOME_CARDS.filter((c) => !c.needs || allows(permissions, c.needs)).map(
          ({ id, Component }) => (
            <Component key={id} {...cardProps} />
          ),
        )}
      </div>
    </main>
  );
};

export default HomePage;
