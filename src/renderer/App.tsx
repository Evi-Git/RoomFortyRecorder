import { PREF, session } from './prefs';
import { MemoryRouter as Router, Routes, Route } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import UpdatingOverlay from './components/Brand/UpdatingOverlay';
import AmbientLayer from './components/Glass/AmbientLayer';
import {
  ErrorReport,
  MicStatus,
  Pages,
  RecStatus,
  SaveStatus,
  RendererVideo,
  CloudStatus,
  DiskStatus,
  StorageFilter,
  ActivityStatus,
  CombatLoggingStatus,
  InstantReplayState,
  InstantReplayData,
} from 'main/types';
import Box from '@mui/material/Box';
import { getLocalePhrase, Language } from 'localisation/translations';
import Layout from './Layout';
import RendererTitleBar from './RendererTitleBar';
import './App.css';
import './theme/theme.css';
import './theme/motion.css';
import { useSettings } from './useSettings';
import { configSchema } from 'config/configSchema';
import {
  correctionNote,
  parseCorrection,
  SchemaEntry,
} from 'config/configLogic';
import {
  getCategoryFromConfig,
  videoMatch,
  videoMatchName,
} from './rendererutils';
import { TooltipProvider } from './components/Tooltip/Tooltip';
import Toaster from './components/Toast/Toaster';
import AddonUpdateNotice from './addon/AddonUpdateNotice';
import SideMenu from './SideMenu';
import { useToast } from './components/Toast/useToast';
import { ToastAction } from './components/Toast/Toast';
import { failureToastText, nextTally, Tally } from './uploadToast';
import { Button } from './components/Button/Button';
import { ErrorBoundary } from 'react-error-boundary';
import { ArrowBigUpDash, RotateCcw } from 'lucide-react';
import { VideoCategory } from 'types/VideoCategory';
import { Phrase } from 'localisation/phrases';
import _ from 'lodash';
import { playAudio } from './sounds';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import KillVideoProgress from './KillVideoProgress';
import { MAX_TABS, TabContext, TabsContext, useTabs } from './tabs/tabs';
import TabStrip from './tabs/TabStrip';
import { GoToContext, makeGoTo } from './nav/goTo';
import CommandPalette from './palette/CommandPalette';
import ServerVersionNotice from './ServerVersionNotice';
import { RecorderContext } from './recorder/RecorderContext';
import { restartToUpdate } from './updates/store';

// One stable context value per tab and visibility.
const tabContexts = new Map<string, { id: string; active: boolean }>();
const tabContextFor = (id: string, active: boolean) => {
  const key = `${id}:${active}`;
  let value = tabContexts.get(key);
  if (!value) {
    value = { id, active };
    tabContexts.set(key, value);
  }
  return value;
};

const ipc = window.electron.ipcRenderer;
const queryClient = new QueryClient();

// [RoomFortyRecorder] The page the window was on, so a reload (Ctrl+R)
// comes back to it. sessionStorage lasts for this window only: a fresh
// start opens on Home.
const savedPage = () => {
  const name = session.getString(PREF.page, '');
  const page = name ? Pages[name as keyof typeof Pages] : undefined;
  // Instant replay needs state that doesn't survive a reload.
  return page === undefined || page === Pages.InstantReplay ? Pages.Home : page;
};

const RoomFortyToolkit = () => {
  const [config, setConfig] = useSettings();
  const [error, setError] = useState<string>('');
  const [micStatus, setMicStatus] = useState<MicStatus>(MicStatus.NONE);
  const [errorReports, setErrorReports] = useState<ErrorReport[]>([]);
  const updateNotified = useRef(false);
  const uploadToast = useRef<{
    handle: ReturnType<typeof toast>;
    tally: Tally;
  } | null>(null);
  const { toast } = useToast();
  const [combatLoggingStatus, setCombatLoggingStatus] =
    useState<CombatLoggingStatus>({
      retail: { advanced: true, latestLogAgeMs: -1 },
      retailPtr: { advanced: true, latestLogAgeMs: -1 },
    });
  const [previewEnabled, setPreviewEnabled] = useState(true);

  const [recorderStatus, setRecorderStatus] = useState<RecStatus>(
    RecStatus.WaitingForWoW,
  );

  const [activityStatus, setActivityStatus] = useState<ActivityStatus | null>(
    null,
  );

  const [savingStatus, setSavingStatus] = useState<SaveStatus>(
    SaveStatus.NotSaving,
  );

  const [updateAvailable, setUpdateAvailable] = useState(false);

  // [RoomFortyRecorder] Navigation lives per tab (tabs/tabs.ts); appState and
  // setAppState here are the active tab's.
  const tabSet = useTabs(
    {
      // Navigation.
      page: savedPage(),
      category: getCategoryFromConfig(config),
      selectedVideos: [],
      multiPlayerMode: false,
      viewpointSelectionOpen: false,

      // Any text applied in the filter bar gets translated into a filter here.
      videoFilterTags: [],

      // Date range filter.
      dateRangeFilter: {
        startDate: null,
        endDate: null,
      },

      // The storage filter.
      storageFilter: StorageFilter.BOTH,

      // We use this to conditionally hide the recording preview.
      videoFullScreen: false,

      // This allows us to retain the playing state of the video when switching viewpoints.
      playing: false,

      // The language the client is in.
      language: config.language as Language,

      // The cloud storage status.
      cloudStatus: {
        signIn: { state: 'connecting' },
        enabled: false,
        authenticated: false,
        authorized: false,
        guild: '',
        available: [],
        read: false,
        write: false,
        del: false,
        usage: 0,
        limit: 0,
        migrated: false,
      },

      // The disk storage status.
      diskStatus: { usage: 0, limit: 0 },

      // The chat panel state.
      chatOpen: false,

      // The preferred viewpoint for activities with multiple viewpoints.
      // This is updated when a user switches viewpoint to in the viewpoint
      // selector to remember their preference when changing rows in the table.
      preferredViewpoint: '',
    },
    () =>
      toast({
        title: `Up to ${MAX_TABS} tabs`,
        description: 'Close a tab to open another.',
      }),
  );
  const { appState, setAppState } = tabSet;

  useEffect(() => {
    // Storage blocked: a reload just opens on the recordings.
    session.setString(PREF.page, Pages[appState.page]);
  }, [appState.page]);

  // The video state contains most of the frontend state.
  const [videoState, setVideoState] = useState<RendererVideo[]>([]);

  // Fragmented MP4 path.
  const [instantReplayState, setInstantReplayState] =
    useState<InstantReplayState>({
      current: null,
      open: null,
    });

  // The counters for display on the side menu. It's convient to keep these
  // seperate to the video state so we can apply filtering without changing the
  // counters.
  const videoCounters = useMemo<Record<VideoCategory, number>>(() => {
    const counts = {
      [VideoCategory.MythicPlus]: 0,
      [VideoCategory.Raids]: 0,
      [VideoCategory.Manual]: 0,
      [VideoCategory.Clips]: 0,
    };

    // Don't count the same video with different storage types twice. Still
    // count different points of view of the same activity multiple times.
    const seen: string[] = [];

    videoState.forEach((rv) => {
      if (seen.includes(rv.videoName)) return;
      counts[rv.category]++;
      seen.push(rv.videoName);
    });

    return counts;
  }, [videoState]);

  // Used to allow for hot switching of video players when moving between POVs.
  // [RoomFortyRecorder] Each tab has its own; this is the active tab's.
  const persistentProgressRef = tabSet.activeTab.progress;

  // Used to remember the player height when switching categories.
  const playerHeightRef = useRef(500);

  // [RoomFortyRecorder] One way to open a page (sidebar, Home, Ctrl+K):
  // nav/goTo.ts.
  const goTo = useMemo(
    () =>
      makeGoTo({
        tabs: tabSet.api,
        page: appState.page,
        setAppState,
        persistentProgressRef,
        setInstantReplayState,
      }),
    [
      tabSet.api,
      appState.page,
      setAppState,
      persistentProgressRef,
      setInstantReplayState,
    ],
  );

  const updateRecStatus = (status: unknown, err: unknown) => {
    setRecorderStatus(status as RecStatus);

    if (status === RecStatus.InvalidConfig || status === RecStatus.FatalError) {
      setError(err as string);
    }
  };

  const updateActivityStatus = (status: unknown) => {
    setActivityStatus(status as ActivityStatus);
  };

  const updateSaveStatus = (status: unknown) => {
    setSavingStatus(status as SaveStatus);
  };

  const updateMicStatus = (status: unknown) => {
    setMicStatus(status as MicStatus);
  };

  const updateErrorReports = (report: unknown) => {
    setErrorReports((prevArray) => [...prevArray, report as ErrorReport]);
  };

  const cloudActionFailed = (message: unknown) => {
    toast({
      title: "Couldn't change that",
      description: String(message),
      variant: 'destructive',
    });
  };

  // [RoomFortyRecorder] A video upload gave up (after its retries): say so
  // once. The sidebar's Cloud card keeps the list with Try again / Dismiss.
  const uploadFailed = (failure: unknown) => {
    const f = failure as {
      id?: string;
      name?: string;
      message?: string;
      what?: string;
    };
    const tally = nextTally(uploadToast.current?.tally ?? null, Date.now());
    const text = failureToastText(tally.count, f);
    const shown = uploadToast.current;

    if (shown && tally.count > 1) {
      // Same toast, counting up (and back open if it was closed).
      shown.handle.update({
        ...text,
        id: shown.handle.id,
        open: true,
        variant: 'destructive',
      });
      shown.tally = tally;
      return;
    }

    const handle = toast({
      ...text,
      variant: 'destructive',
      action: f.id ? (
        <ToastAction
          altText="Try again"
          onClick={() => {
            ipc
              .invoke('uploadFailureAction', [{ action: 'retry', id: f.id }])
              .catch(() => {});
          }}
        >
          Try again
        </ToastAction>
      ) : undefined,
    });
    uploadToast.current = { handle, tally };
  };

  const updateDiskStatus = (status: unknown) => {
    setAppState((prevState) => {
      return {
        ...prevState,
        diskStatus: status as DiskStatus,
      };
    });
  };

  const updateCloudStatus = (status: unknown) => {
    setAppState((prevState) => {
      return {
        ...prevState,
        cloudStatus: status as CloudStatus,
      };
    });
  };

  const onUpdateAvailable = () => {
    setUpdateAvailable(true);

    if (updateNotified.current) {
      // We already told the user. Don't bother them again.
      return;
    }

    const title = getLocalePhrase(
      appState.language,
      Phrase.UpdateAvailableTitle,
    );

    const description = getLocalePhrase(
      appState.language,
      Phrase.UpdateAvailableText,
    );

    const installButtonText = getLocalePhrase(
      appState.language,
      Phrase.UpdateAvailableInstallButtonText,
    );

    const remindButtonText = getLocalePhrase(
      appState.language,
      Phrase.UpdateAvailableRemindButtonText,
    );

    // [RoomFortyRecorder] Looks like the "guild server needs an update"
    // card (ServerVersionNotice): icon, title, muted body, Install / Later.
    // Install is the same as "Restart to update" (updates/store.ts), so the
    // "Quit when it's done" check in the main process still applies.
    const updateToast = toast({
      title: (
        <div className="flex gap-x-3">
          <ArrowBigUpDash size={18} className="mt-0.5 shrink-0 text-brand" />
          <div className="flex min-w-0 flex-col gap-y-1">
            <span className="font-semibold text-foreground-lighter">
              {title}
            </span>
            <span className="text-xs font-normal text-foreground">
              {description}
            </span>
          </div>
        </div>
      ),
      className: 'rounded-lg border-brand/50 border-l p-3 pr-8 gap-y-3',
      duration: 60000,
      action: (
        <div className="flex gap-2 pl-[30px]">
          <Button
            size="sm"
            onClick={() => {
              updateToast.dismiss();
              restartToUpdate();
            }}
          >
            {installButtonText}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => updateToast.dismiss()}
          >
            {remindButtonText}
          </Button>
        </div>
      ),
    });

    // Don't show this prompt again.
    updateNotified.current = true;
  };

  const updateCombatLoggingStatus = (status: unknown) => {
    setCombatLoggingStatus(status as CombatLoggingStatus);
  };

  const setCloudVideos = (videos: unknown) => {
    setVideoState((prev) => {
      const disk = prev.filter((video) => !video.cloud);
      return [...disk, ...(videos as RendererVideo[])];
    });

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const setDiskVideos = (videos: unknown) => {
    setVideoState((prev) => {
      const cloud = prev.filter((video) => video.cloud);
      return [...cloud, ...(videos as RendererVideo[])];
    });

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  // Incrementally add a new cloud video to the frontend, or update
  // it if it exists already.
  const displayAddCloudVideo = (video: unknown) => {
    const rv = video as RendererVideo;

    // An exact match needs no re-render: checked against the pending state,
    // not the last render's.
    setVideoState((prev) => {
      const match = prev.find((v) => videoMatch(v, rv));
      if (match && _.isEqual(match, rv)) return prev;
      return [...prev.filter((v) => !videoMatch(v, rv)), rv];
    });

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const displayRemoveCloudVideos = (videoNames: unknown) => {
    const names = videoNames as string[];

    setVideoState((prev) => {
      const updated = prev.filter(
        (video) => !video.cloud || !names.includes(video.videoName),
      );

      return updated;
    });

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const displayProtectCloudVideos = (videoNames: unknown) => {
    const names = videoNames as string[];

    setVideoState((prev) =>
      prev.map((rv) => {
        if (!rv.cloud || !names.includes(rv.videoName)) {
          return rv;
        }

        // Pretty sure only one of these matters.
        return { ...rv, protected: true, isProtected: true };
      }),
    );

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const displayUnprotectCloudVideos = (videoNames: unknown) => {
    const names = videoNames as string[];

    setVideoState((prev) =>
      prev.map((rv) => {
        if (!rv.cloud || !names.includes(rv.videoName)) {
          return rv;
        }

        // Pretty sure only one of these matters.
        return { ...rv, protected: false, isProtected: false };
      }),
    );

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const displayTagCloudVideo = (videoName: unknown, tag: unknown) => {
    const name = videoName as string;

    setVideoState((prev) =>
      prev.map((rv) => {
        if (!rv.cloud || !videoMatchName(rv, name)) {
          return rv;
        }

        return { ...rv, tag: tag as string };
      }),
    );

    setAppState((prevState) => {
      return {
        ...prevState,
        // Fixes issue 410 which caused the preview not to re-appear if
        // refreshState triggered when full screen.
        videoFullScreen: false,
      };
    });
  };

  const updateInstantReplayState = (value: unknown) => {
    setInstantReplayState((prev) => {
      const incoming = value as InstantReplayData | null;

      if (!incoming) {
        return { ...prev, current: null };
      }

      if (prev.open && incoming.path === prev.open.path) {
        return { open: incoming, current: incoming };
      }

      return { ...prev, current: incoming };
    });
  };

  // A setting the main process clamped or refused: say so briefly (the
  // settings pages show the stored value themselves, see useSettings).
  const correctionToast = useRef<ReturnType<typeof toast> | null>(null);
  useEffect(() => {
    const unsubscribe = ipc.on('configCorrected', (payload) => {
      const correction = parseCorrection(payload);
      if (!correction) return;
      const entry = (configSchema as Record<string, SchemaEntry>)[
        correction.key
      ];
      const note = correctionNote(entry, correction);
      if (!note) return;
      correctionToast.current?.dismiss();
      correctionToast.current = toast({ title: note });
    });
    return () => unsubscribe?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast is stable; subscribe once
  }, []);

  // The IPC listeners below are registered once, but these handlers read
  // props/state (onUpdateAvailable the language, displayAddCloudVideo the
  // video list). They go through a ref refreshed after every render, so a
  // listener always runs the latest handler.
  const latestHandlers = useRef({
    cloudActionFailed,
    displayAddCloudVideo,
    displayProtectCloudVideos,
    displayRemoveCloudVideos,
    displayTagCloudVideo,
    displayUnprotectCloudVideos,
    onUpdateAvailable,
    setCloudVideos,
    setDiskVideos,
    updateCloudStatus,
    updateDiskStatus,
    uploadFailed,
  });
  useEffect(() => {
    latestHandlers.current = {
      cloudActionFailed,
      displayAddCloudVideo,
      displayProtectCloudVideos,
      displayRemoveCloudVideos,
      displayTagCloudVideo,
      displayUnprotectCloudVideos,
      onUpdateAvailable,
      setCloudVideos,
      setDiskVideos,
      updateCloudStatus,
      updateDiskStatus,
      uploadFailed,
    };
  });

  useEffect(() => {
    const latest =
      (name: keyof typeof latestHandlers.current) =>
      (...args: unknown[]) =>
        (latestHandlers.current[name] as (...a: unknown[]) => void)(...args);

    const unsubs = [
      ipc.on('updateRecStatus', updateRecStatus),
      ipc.on('updateActivityStatus', updateActivityStatus),
      ipc.on('updateSaveStatus', updateSaveStatus),
      ipc.on('updateMicStatus', updateMicStatus),
      ipc.on('updateErrorReport', updateErrorReports),
      ipc.on('updateDiskStatus', latest('updateDiskStatus')),
      ipc.on('updateCloudStatus', latest('updateCloudStatus')),
      ipc.on('cloudActionFailed', latest('cloudActionFailed')),
      ipc.on('uploadFailed', latest('uploadFailed')),
      ipc.on('updateAvailable', latest('onUpdateAvailable')),
      ipc.on('playAudio', playAudio),
      ipc.on('setCloudVideos', latest('setCloudVideos')),
      ipc.on('setDiskVideos', latest('setDiskVideos')),
      ipc.on('displayAddCloudVideo', latest('displayAddCloudVideo')),
      ipc.on('displayRemoveCloudVideos', latest('displayRemoveCloudVideos')),
      ipc.on('displayProtectCloudVideos', latest('displayProtectCloudVideos')),
      ipc.on(
        'displayUnprotectCloudVideos',
        latest('displayUnprotectCloudVideos'),
      ),
      ipc.on('displayTagCloudVideo', latest('displayTagCloudVideo')),
      ipc.on('updateCombatLoggingStatus', updateCombatLoggingStatus),
      ipc.on('updateInstantReplayState', updateInstantReplayState),
    ];

    return () => {
      unsubs.forEach((off) => off?.());
    };
  }, []);

  // [RoomFortyRecorder] What the recorder is doing, for the sidebar strip and
  // the page headers (recorder/RecorderContext.tsx).
  const recorderState = {
    recorderStatus,
    error,
    activityStatus,
    savingStatus,
    micStatus,
    errorReports,
    combatLoggingStatus,
    config,
    setConfig,
    appState,
    setPreviewEnabled,
    // Until the app restarts; a new crash report shows again.
    dismissErrorReports: () => setErrorReports([]),
  };

  return (
    <ErrorBoundary fallbackRender={renderErrorPage}>
      <Box
        id="main-box"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          width: '100%',
        }}
      >
        <AmbientLayer />
        <Toaster />
        <AddonUpdateNotice />
        <UpdatingOverlay />
        <KillVideoProgress language={appState.language} />
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <RecorderContext.Provider value={recorderState}>
              <GoToContext.Provider value={goTo}>
                <div className="flex flex-row items-center h-full w-full font-sans">
                  <TabsContext.Provider value={tabSet.api}>
                    <SideMenu
                      recorderStatus={recorderStatus}
                      videoCounters={videoCounters}
                      appState={appState}
                      setAppState={setAppState}
                      persistentProgressRef={persistentProgressRef}
                      error={error}
                      micStatus={micStatus}
                      errorReports={errorReports}
                      savingStatus={savingStatus}
                      config={config}
                      setConfig={setConfig}
                      updateAvailable={updateAvailable}
                      recorderCategory={activityStatus?.category}
                      activityStatus={activityStatus}
                      combatLoggingStatus={combatLoggingStatus}
                      setPreviewEnabled={setPreviewEnabled}
                      instantReplayState={instantReplayState}
                      setInstantReplayState={setInstantReplayState}
                    />
                  </TabsContext.Provider>
                  <TabsContext.Provider value={tabSet.api}>
                    <div className="flex flex-1 flex-col min-w-0 h-full">
                      {/* In-flow 48px glass top bar for the main column (z-20),
                          above the isolated tab panes (z-0): scrollbars start
                          below the bar, sticky headers never hide under it, and
                          pages need no topbar padding. */}
                      <RendererTitleBar>
                        <TabStrip tabs={tabSet.api} />
                      </RendererTitleBar>
                      <div className="relative flex-1 min-h-0 isolate z-0">
                        {tabSet.api.tabs.map((tab) => {
                          const active = tab.id === tabSet.api.activeId;
                          return (
                            <div
                              key={tab.id}
                              className="absolute inset-0 flex flex-row"
                              style={{ display: active ? 'flex' : 'none' }}
                            >
                              <TabContext.Provider
                                value={tabContextFor(tab.id, active)}
                              >
                                <Layout
                                  recorderStatus={recorderStatus}
                                  videoState={videoState}
                                  setVideoState={setVideoState}
                                  appState={tabSet.appStateFor(tab)}
                                  setAppState={tabSet.setterFor(tab.id)}
                                  persistentProgressRef={tab.progress}
                                  playerHeightRef={playerHeightRef}
                                  config={config}
                                  setConfig={setConfig}
                                  combatLoggingStatus={combatLoggingStatus}
                                  previewEnabled={previewEnabled}
                                  setPreviewEnabled={setPreviewEnabled}
                                  instantReplayState={instantReplayState}
                                  setInstantReplayState={setInstantReplayState}
                                  active={active}
                                  revision={tab.rev}
                                  recorderError={error}
                                  updateAvailable={updateAvailable}
                                />
                              </TabContext.Provider>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </TabsContext.Provider>
                </div>
                <CommandPalette />
              </GoToContext.Provider>
            </RecorderContext.Provider>
            <ServerVersionNotice />
          </TooltipProvider>
        </QueryClientProvider>
      </Box>
    </ErrorBoundary>
  );
};

const renderErrorPage = () => {
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-background">
      <h1 className="text-2xl font-bold text-secondary-foreground">
        It&apos;s a wipe, blame the <s>healer</s> programmer.
      </h1>
      <h2 className="text-md font-semibold text-foreground">
        You hit a bug in the code. Please try refreshing.
      </h2>
      <Button
        className="m-2"
        aria-label="Refresh the app"
        onClick={() => window.location.reload()}
      >
        <RotateCcw />
      </Button>
    </div>
  );
};

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<RoomFortyToolkit />} />
      </Routes>
    </Router>
  );
}
