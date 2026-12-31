import { local, PREF, PrefKey } from './prefs';
import {
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Search,
  Square,
} from 'lucide-react';
import {
  ActivityStatus,
  AppState,
  InstantReplayState,
  Pages,
  RecStatus,
} from 'main/types';
import {
  Dispatch,
  RefObject,
  SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ConfigurationSchema } from 'config/configSchema';
import KeyholeMark from './components/Brand/KeyholeMark';
import { getLocalePhrase } from 'localisation/translations';
import { VideoCategory } from '../types/VideoCategory';
import { cn } from './components/utils';
import Menu from './components/Menu';
import { SidebarRailContext } from './components/Menu/Menu';
import TestButton from './TestButton';
import BugButton from './BugButton';
import LiveButton from './LiveButton';
import StatusStrip from './containers/ApplicationStatusCard/StatusStrip';
import UpdateNotifier from './containers/UpdateNotifier/UpdateNotifier';
import { startAppUpdateStore, useAppUpdate } from './updates/store';
import { Phrase } from 'localisation/phrases';
import { Button } from './components/Button/Button';
import { Tooltip } from './components/Tooltip/Tooltip';
import DiagnosticsDialog from './DiagnosticsDialog';
import { ScrollArea } from './components/ScrollArea/ScrollArea';
import { allows, usePermissions } from './usePermissions';
import { useNewPulls } from './newPulls';
import { useGoTo } from './nav/goTo';
import {
  Destination,
  destinationById,
  destinationIdOf,
  destinationLabel,
  GROUPS,
  visibleDestinations,
} from './nav/destinations';
import { openPalette } from './nav/paletteOpen';

const ipc = window.electron.ipcRenderer;

interface IProps {
  recorderStatus: RecStatus;
  videoCounters: Record<VideoCategory, number>;
  appState: AppState;
  setAppState: React.Dispatch<React.SetStateAction<AppState>>;
  persistentProgressRef: RefObject<number>;
  config: ConfigurationSchema;
  recorderCategory: VideoCategory | undefined;
  activityStatus: ActivityStatus | null;
  setPreviewEnabled: Dispatch<SetStateAction<boolean>>;
  instantReplayState: InstantReplayState;
  setInstantReplayState: Dispatch<SetStateAction<InstantReplayState>>;
}

const NARROW_PX = 1200;
const RAIL_KEY = PREF.sidebarRail;
const RAIL_NARROW_KEY = PREF.sidebarRailNarrow;

// Undefined until the user has chosen (the default depends on the width).
const readRailPref = (key: PrefKey): boolean | undefined => {
  const v = local.getString(key, '');
  return v === '' ? undefined : v === '1';
};

const writeRailPref = (key: PrefKey, folded: boolean) => {
  local.setFlag(key, folded);
};

const SideMenu = (props: IProps) => {
  const {
    recorderStatus,
    recorderCategory,
    videoCounters,
    appState,
    config,
    activityStatus,
    setPreviewEnabled,
    instantReplayState,
  } = props;

  // [RoomFortyRecorder] The sidebar folds down to an icon strip; the page
  // next to it takes the room.
  // Below NARROW_PX wide it starts folded; a choice made at that width is
  // remembered on its own, so unfolding there sticks and doesn't change what
  // the user picked in a wide window.
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW_PX);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < NARROW_PX);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [widePref, setWidePref] = useState(() => readRailPref(RAIL_KEY));
  const [narrowPref, setNarrowPref] = useState(() =>
    readRailPref(RAIL_NARROW_KEY),
  );
  const rail = narrow ? (narrowPref ?? true) : (widePref ?? false);
  const toggleRail = () => {
    const next = !rail;
    writeRailPref(narrow ? RAIL_NARROW_KEY : RAIL_KEY, next);
    if (narrow) setNarrowPref(next);
    else setWidePref(next);
  };
  const { language } = appState;
  const lastManualStartStopClickRef = useRef(0);

  // [RoomFortyRecorder] The sidebar is there from the start, so the updater's
  // one-time messages (the version) are caught for every page.
  useEffect(() => startAppUpdateStore(), []);
  const { version: appVersion } = useAppUpdate();

  useEffect(() => {
    // If the recording status changes, reset the last manual start/stop click time.
    lastManualStartStopClickRef.current = 0;
  }, [recorderStatus]);

  const renderManualStopStartButton = () => {
    const recordingOrReady =
      recorderStatus !== RecStatus.Recording &&
      recorderStatus !== RecStatus.ReadyToRecord;

    const recordingNonManual =
      recorderCategory && recorderCategory !== VideoCategory.Manual;

    const disabled =
      !config.manualRecord || // Disable the buttons if manual recording is disabled.
      recordingOrReady || // Disable if not recording or ready to record.
      recordingNonManual; // If recording something else don't show the stop button.

    if (disabled) {
      return <></>;
    }

    let icon = <Play size={14} fill="currentColor" />;
    let tooltip = getLocalePhrase(language, Phrase.StartManualRecordingTooltip);

    if (recorderStatus === RecStatus.Recording) {
      icon = <Square size={14} fill="currentColor" />;
      tooltip = getLocalePhrase(language, Phrase.StopManualRecordingTooltip);
    }

    return (
      <Tooltip content={tooltip}>
        <Button
          size="sm"
          variant="ghost"
          className="mx-2 p-1 h-6 w-6 hover:bg-secondary"
          aria-label={tooltip}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            // Drops spam clicks, only let one click per second.
            // Gets reset on recorder status change.
            const now = Date.now();
            if (now - lastManualStartStopClickRef.current < 1000) return;
            lastManualStartStopClickRef.current = now;
            ipc.toggleManualRecording();
          }}
        >
          {icon}
        </Button>
      </Tooltip>
    );
  };

  // [RoomFortyRecorder] Who can see what (Admin page), from the server.
  const permissions = usePermissions();

  // [RoomFortyRecorder] Opening pages goes through nav/goTo.ts (shared
  // with Home and Ctrl+K).
  const goTo = useGoTo();
  const openDestination = (id: string, newTab?: boolean) => {
    const d = destinationById(id);
    if (d) goTo(d.to, { newTab });
  };

  // [RoomFortyRecorder] Watch raiders live in the app. Shows how many are
  // live; the page itself explains if your role can't watch.
  const [liveCount, setLiveCount] = useState(0);
  // Pulls since this PC last had the Dashboard open ("2 new").
  const newPulls = useNewPulls(
    allows(permissions, 'analysisView'),
    appState.page === Pages.PullDesk,
  );

  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      ipc
        .invoke('liveListStreams', [])
        .then((list) => {
          const { allowed, streams } = list as {
            allowed: boolean;
            streams: unknown[];
          };
          if (!cancelled) setLiveCount(allowed ? streams.length : 0);
        })
        .catch(() => {});

    refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // One current page for the whole sidebar.
  const currentId = destinationIdOf(appState.page, appState.category);

  // Keep the current page's row on screen when the list scrolls (the rail
  // at a small window height shows only a few rows).
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [currentId, rail]);

  const visible = visibleDestinations(permissions);
  const homeDestination = visible.find((d) => d.group === 'home');
  // Updates has its own arrow in the bottom row, not a setup button.
  const setupDestinations = visible.filter(
    (d) => d.group === 'setup' && d.id !== 'updates',
  );

  const numTotalVideos = Object.values(videoCounters).reduce(
    (t, v) => t + v,
    0,
  );

  // What each destination adds to its row: a count, a badge, a dot in the
  // rail, a button. Rows themselves come from the registry.
  const renderItem = (d: Destination) => {
    const name = destinationLabel(d, language);
    const Icon = d.icon;
    let label = name;
    let railDot: 'live' | 'brand' | undefined;
    let disabled = false;
    let iconClass = '';
    let nameClass = '';
    const wrapClass = 'inline-flex items-center w-full';
    let tooltip: string | undefined;
    let extra: React.ReactNode = null;

    if ('category' in d.to) {
      const tabCategory = d.to.category;
      const count = videoCounters[tabCategory];
      const forceShowManual =
        tabCategory === VideoCategory.Manual && config.manualRecord;
      if (
        config.hideEmptyCategories && // Hide empty categories is enabled.
        numTotalVideos > 0 && // Only hide categories if there are atleast some videos.
        !forceShowManual && // Always show manual if manual recording is enabled, it has buttons on it.
        count < 1 // If this category has no videos, so hide it.
      ) {
        return null;
      }
      extra = (
        <>
          {tabCategory === VideoCategory.Manual &&
            renderManualStopStartButton()}
          <Menu.Item.Badge value={count} />
        </>
      );
    } else if (d.id === 'instantreplay') {
      disabled = !(
        instantReplayState.current || appState.page === Pages.InstantReplay
      );
      tooltip = disabled
        ? getLocalePhrase(language, Phrase.InstantReplayDisabled)
        : name;
      label = tooltip;
      if (!disabled) {
        iconClass = 'text-brand';
        nameClass = 'text-brand drop-shadow-[0_0_6px_hsl(var(--brand)/0.35)]';
      }
    } else if (d.id === 'live') {
      const someoneLive = liveCount > 0;
      if (someoneLive) {
        label = `Watch live (${liveCount} live)`;
        railDot = 'live';
        iconClass = 'text-success';
        extra = (
          <span className="ml-auto flex items-center gap-x-1.5 text-xs text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success shadow-[0_0_0_3px_hsl(var(--success)/0.2)]" />
            {`${liveCount} live`}
          </span>
        );
      }
    } else if (d.id === 'dashboard' && newPulls > 0) {
      label = `Dashboard (${newPulls} new)`;
      railDot = 'brand';
      extra = (
        <span className="ml-auto rounded-full bg-brand px-2 text-xs leading-[18px] font-semibold text-primary-foreground">
          {`${newPulls} new`}
        </span>
      );
    }

    const row = (
      <span className={wrapClass}>
        <Menu.Item.Icon>
          <Icon size={16} className={iconClass} />
        </Menu.Item.Icon>
        <span className={nameClass}>{name}</span>
        {extra}
      </span>
    );

    return (
      <Menu.Item
        key={d.id}
        value={d.id}
        label={label}
        disabled={disabled}
        railDot={railDot}
      >
        {tooltip ? <Tooltip content={tooltip}>{row}</Tooltip> : row}
      </Menu.Item>
    );
  };

  // [RoomFortyRecorder] Settings, Scene and Admin (owner only) are icon
  // buttons in the bottom row. Same opening rules as a menu item:
  // Ctrl/Cmd-click or middle-click opens a new tab.
  const renderSetupButton = (d: Destination) => {
    const open = currentId === d.id;
    const name = destinationLabel(d, language);
    const Icon = d.icon;
    return (
      <Tooltip key={d.id} content={name} side="top">
        <Button
          variant="ghost"
          size="icon"
          aria-label={name}
          aria-current={open ? 'page' : undefined}
          className={cn(
            'rounded-lg border border-transparent',
            d.id === 'admin' && '!text-brand hover:!text-brand',
            open && 'border-brand/30 bg-brand/15 !text-brand hover:!text-brand',
          )}
          onClick={(e) => openDestination(d.id, e.ctrlKey || e.metaKey)}
          onAuxClick={(e) => {
            if (e.button === 1) openDestination(d.id, true);
          }}
        >
          <Icon size={16} />
        </Button>
      </Tooltip>
    );
  };

  // [RoomFortyRecorder] Home has no menu row: a button beside the search box
  // (above it in the icon strip).
  const renderHomeButton = (d: Destination) => {
    const open = currentId === d.id;
    const name = destinationLabel(d, language);
    const Icon = d.icon;
    return (
      <Tooltip content={name} side={rail ? 'right' : 'bottom'}>
        <Button
          variant="outline"
          size="icon"
          aria-label={name}
          aria-current={open ? 'page' : undefined}
          className={cn(
            'h-9 shrink-0 rounded-[10px] border-panel-line bg-panel-raised/40 text-foreground hover:border-brand/40 hover:bg-brand/15 hover:text-foreground-lighter',
            rail ? 'w-full' : 'w-9',
            open && 'border-brand/30 bg-brand/15 !text-brand hover:!text-brand',
          )}
          onClick={(e) => openDestination(d.id, e.ctrlKey || e.metaKey)}
          // Middle-click opens a new tab, without the scroll cursor.
          onMouseDown={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          onAuxClick={(e) => {
            if (e.button === 1) openDestination(d.id, true);
          }}
        >
          <Icon size={16} />
        </Button>
      </Tooltip>
    );
  };

  const renderGroup = (
    id: string,
    heading: string | undefined,
    items: Destination[],
    className?: string,
  ) => {
    const rows = items.map(renderItem).filter(Boolean);
    if (rows.length === 0) return null;
    return (
      <Menu
        key={id}
        className={className}
        value={currentId}
        onChange={openDestination}
        label={heading}
        foldKey={heading ? id : undefined}
      >
        {rows}
      </Menu>
    );
  };

  // Where focus goes when the status strip disappears from under it.
  const belowStripRef = useRef<HTMLDivElement>(null);

  return (
    <SidebarRailContext.Provider value={rail}>
      <div
        // Layer 4 glass chrome owning the full left height (spec §5): 232px,
        // or a 64px icon rail. The main column's top bar starts at its right
        // edge, so the two glass layers never stack.
        className={`glass-chrome ag-sidebar-width flex flex-col h-full shrink-0 items-center pb-3 border-r border-panel-line ${
          rail
            ? 'w-[var(--sidebar-width-collapsed)] px-2'
            : 'w-[var(--sidebar-width)] px-3'
        }`}
        data-sidebar={rail ? 'rail' : 'full'}
      >
        {/* Brand lockup + fold control, aligned with the 48px top bar. In the
            64px rail, both the emblem and expand button stay visible so
            unfolding is always discoverable on narrow (<1200px) windows. */}
        <div
          className={`mb-2.5 flex w-full shrink-0 items-center ${
            rail
              ? 'flex-col gap-1.5 pt-2.5'
              : 'h-[var(--topbar-height)] gap-2.5 pl-1'
          }`}
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand/30 bg-brand/15 text-brand"
          >
            <KeyholeMark size={17} />
          </span>
          {!rail && (
            <div className="min-w-0 flex-1 truncate whitespace-nowrap leading-tight tracking-[-0.01em]">
              <div className="font-display text-[13px] font-semibold text-foreground-lighter">
                Toolkit
              </div>
              <div className="font-sans text-[11px] text-foreground">
                by Room Forty
              </div>
            </div>
          )}
          <Tooltip
            content={rail ? 'Show the sidebar' : 'Fold the sidebar'}
            side="right"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label={rail ? 'Show the sidebar' : 'Fold the sidebar'}
              onClick={toggleRail}
              className="h-7 w-7 shrink-0 rounded-lg border border-panel-line/70 text-foreground hover:border-brand/40 hover:bg-brand/15 hover:text-foreground-lighter"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              {rail ? (
                <PanelLeftOpen size={15} />
              ) : (
                <PanelLeftClose size={15} />
              )}
            </Button>
          </Tooltip>
        </div>
        {/* Home, and Ctrl+K: search or jump to any page, boss, setting or
            action. */}
        <div
          className={cn(
            'flex w-full shrink-0',
            rail ? 'flex-col gap-1' : 'gap-2',
          )}
        >
          {homeDestination && renderHomeButton(homeDestination)}
          {rail ? (
            <Tooltip content="Search (Ctrl+K)" side="right">
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-full rounded-[10px] border-panel-line bg-panel-raised/40 text-foreground hover:border-brand/40 hover:bg-brand/15 hover:text-foreground-lighter"
                aria-label="Search or jump to"
                aria-keyshortcuts="Control+K"
                onClick={openPalette}
              >
                <Search size={16} />
              </Button>
            </Tooltip>
          ) : (
            <button
              type="button"
              aria-label="Search or jump to"
              aria-keyshortcuts="Control+K"
              onClick={openPalette}
              className="flex h-9 min-w-0 flex-1 items-center gap-x-2 whitespace-nowrap rounded-[10px] border border-panel-line bg-panel-raised/40 px-2.5 text-[13px] font-sans text-foreground transition-colors hover:border-brand/40 hover:bg-panel-raised/70 hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
            >
              <Search size={15} aria-hidden="true" />
              <span className="flex-1 text-left">Search</span>
              <kbd className="rounded-md border border-panel-line bg-panel/60 px-1.5 py-0.5 font-mono text-[10.5px] leading-none">
                Ctrl K
              </kbd>
            </button>
          )}
        </div>

        {/* Only this list scrolls; the status strip and Go live stay put. */}
        <ScrollArea
          ref={listRef}
          className="w-full flex-1 min-h-0 mt-3"
          withScrollIndicators={rail}
        >
          <>
            {GROUPS.map((g) =>
              renderGroup(
                g.id,
                g.label,
                visible.filter((d) => d.group === g.id && !d.paletteOnly),
                'mt-4 first:mt-0',
              ),
            )}
          </>
        </ScrollArea>

        <div className="mt-auto w-full shrink-0 border-t border-panel-line pt-2">
          <StatusStrip compact={rail} nextRef={belowStripRef} />
          <div ref={belowStripRef} className="contents">
            <LiveButton compact={rail} />
            <div
              // Seven 28px buttons with 1px gaps fit one row at 232px.
              className={`mt-2 flex flex-wrap items-center justify-center text-foreground [&_svg]:h-4 [&_svg]:w-4 [&_button]:h-7 [&_button]:text-foreground [&_button:hover]:text-foreground-lighter ${
                rail
                  ? 'grid grid-cols-2 justify-items-center gap-x-0.5 gap-y-0.5 [&_button]:w-6'
                  : 'gap-x-px gap-y-1 [&_button]:w-7'
              }`}
            >
              {setupDestinations.map(renderSetupButton)}
              <UpdateNotifier
                open={currentId === 'updates'}
                onOpen={(newTab) => openDestination('updates', newTab)}
              />
              <DiagnosticsDialog
                appState={appState}
                setPreviewEnabled={setPreviewEnabled}
              >
                <Button
                  variant="ghost"
                  size="icon"
                  title="Diagnostics"
                  aria-label="Diagnostics"
                >
                  <FileText size={16} />
                </Button>
              </DiagnosticsDialog>
              <TestButton
                recorderStatus={recorderStatus}
                appState={appState}
                activityStatus={activityStatus}
              />
              <BugButton
                appState={appState}
                setPreviewEnabled={setPreviewEnabled}
              />
            </div>
          </div>
          {!rail && appVersion && (
            <div className="mt-1 text-center font-sans text-xs text-foreground">
              {`${getLocalePhrase(language, Phrase.Version)} ${appVersion}`}
            </div>
          )}
        </div>
      </div>
    </SidebarRailContext.Provider>
  );
};

export default SideMenu;
