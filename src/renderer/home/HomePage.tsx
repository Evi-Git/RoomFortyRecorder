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
import { useProblemInput, useUploadFailures } from '../useSidebarStatus';
import { useAppUpdate } from '../updates/store';
import { useRecorder } from '../recorder/RecorderContext';
import { openStatusDetails } from '../nav/statusDetails';
import {
  attentionChips,
  dateLine,
  homeTitle,
  isRaidNightToday,
  latestNight,
  RECENT_DAYS,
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
};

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
}: Props) => {
  const { active } = React.useContext(TabContext);
  const goTo = useGoTo();
  const permissions = usePermissions();
  const app = useAppUpdate();
  const errorReports = useRecorder()?.errorReports;
  const uploads = useUploadFailures();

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

  // The same list of problems as the sidebar strip (home/model.ts).
  const problemInput = useProblemInput({
    recorderStatus,
    error: recorderError,
    appState,
    savedName: config.cloudDiscordName,
    combatLoggingStatus,
    errorReports: errorReports ?? [],
    failedUploads: uploads.failures.length,
  });
  const chips = attentionChips({
    ...problemInput,
    updateState: app.status.state,
    updateReady: app.ready,
    appVersion: app.version,
  });
  const onChip = ({ action }: AttentionChip) => {
    if (action?.kind === 'settings') {
      goTo({
        page: Pages.Settings,
        target: { tab: action.tab, section: action.section },
      });
    } else if (action?.kind === 'updates') {
      goTo({ page: Pages.Updates });
    } else if (action?.kind === 'details') {
      openStatusDetails();
    }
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
