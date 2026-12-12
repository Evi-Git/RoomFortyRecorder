import {
  AppState,
  DeathMarkers,
  InstantReplayData,
  RawCombatant,
  RendererVideo,
  SliderMark,
  StorageFilter,
  VideoMarker,
  VideoPlayerSettings,
} from 'main/types';
import Spinner from './components/Spinner/Spinner';
import {
  forwardRef,
  RefObject,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Backdrop, Box, Slider } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeDownIcon from '@mui/icons-material/VolumeDown';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import VolumeMuteIcon from '@mui/icons-material/VolumeMute';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import MovieIcon from '@mui/icons-material/Movie';
import ClearIcon from '@mui/icons-material/Clear';
import DoneIcon from '@mui/icons-material/Done';
import ReactPlayer from 'react-player';
import { DisabledReason } from './components/Tooltip/DisabledReason';
import { nameAndReason } from './components/Tooltip/reason';
import { isPaletteOpen } from './nav/paletteOpen';
import screenfull from 'screenfull';
import { ConfigurationSchema } from 'config/configSchema';
import { getLocalePhrase } from 'localisation/translations';
import DeathIcon from '../../assets/icon/death.png';
import { ExcalidrawElement } from '@excalidraw/excalidraw/dist/types/excalidraw/element/types';
import {
  convertNumToDeathMarkers,
  getAllDeathMarkers,
  getEncounterMarkers,
  getOwnDeathMarkers,
  isClip,
  secToMmSs,
} from './rendererutils';
import { Button } from './components/Button/Button';
import { Tooltip } from './components/Tooltip/Tooltip';
import { DrawingOverlay } from './components/DrawingOverlay/DrawingOverlay';
import {
  CloudDownload,
  CloudUpload,
  FolderOpen,
  Link,
  Link2Off,
  Send,
  Pencil,
  RotateCw,
} from 'lucide-react';
import CloudIcon from '@mui/icons-material/Cloud';
import SaveIcon from '@mui/icons-material/Save';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import Separator from './components/Separator/Separator';
import { toast } from './components/Toast/useToast';
import { SendClipDialog } from './Coaching';
import { Phrase } from 'localisation/phrases';
import { VideoCategory } from 'types/VideoCategory';
import { SpellTimeline as SpellTimelineData } from 'main/types';
import SpellTimeline from './components/SpellTimeline/SpellTimeline';
import { ghostFor, useGhosts } from './toplogs/ghost';
import { GhostCard, GhostLanes } from './toplogs/GhostOverlay';
import { BRAND } from 'renderer/brand';
import { cn } from './components/utils';
import { TabContext } from './tabs/tabs';
import { focusFromPointer } from './a11y';
import {
  shareStateKey,
  showStopSharing,
  stopSharingDone,
  stopSharingLabel,
} from './stopSharing';

interface IProps {
  videos: RendererVideo[];
  // Instant replay takes precedence over the videos prop if present.
  instantReplay: InstantReplayData | null;
  filteredState: Array<RendererVideo>;
  persistentProgressRef: RefObject<number>;
  config: ConfigurationSchema;
  appState: AppState;
  setAppState: React.Dispatch<React.SetStateAction<AppState>>;
}

const ipc = window.electron.ipcRenderer;
const playbackRates = [2, 1, 0.25, 0.5];
const style = { backgroundColor: 'black' };

const sliderBaseSx = {
  '& .MuiSlider-thumb': {
    color: 'var(--text-primary)',
    width: '10px',
    height: '10px',
    '&:hover': {
      color: BRAND,
      boxShadow: 'none',
    },
  },
  '& .MuiSlider-track': {
    color: BRAND,
    height: '4px',
  },
  '& .MuiSlider-rail': {
    color: BRAND,
    height: '4px',
  },
  '& .MuiSlider-active': {
    color: BRAND,
  },
};

export interface VideoPlayerRef {
  // Exposes external seeking of the video player.
  // For example from by clicking a timestamp in chat.
  seekAllPlayersTo: (seconds: number) => void;
}

export const VideoPlayer = forwardRef<VideoPlayerRef, IProps>((props, ref) => {
  const {
    videos,
    persistentProgressRef,
    config,
    appState,
    setAppState,
    filteredState,
    instantReplay,
  } = props;

  const { playing, multiPlayerMode, language, selectedVideos, storageFilter } =
    appState;

  if (!instantReplay && (videos.length < 1 || videos.length > 4)) {
    // Protect against stupid programmer errors.
    throw new Error('VideoPlayer should only be passed up to 4 videos');
  }

  // Typically just have one player but we may have up to 4.
  // Ids for the hidden reason text of the control buttons.
  const reasonBase = useId();
  const player1 = useRef<HTMLVideoElement>(null);
  const player2 = useRef<HTMLVideoElement>(null);
  const player3 = useRef<HTMLVideoElement>(null);
  const player4 = useRef<HTMLVideoElement>(null);
  const players = [player1, player2, player3, player4];
  const { active: tabActive } = useContext(TabContext);
  const tabActiveRef = useRef(tabActive);
  tabActiveRef.current = tabActive;

  const seekPlayer = (
    player: RefObject<HTMLVideoElement | null>,
    seconds: number,
  ) => {
    if (!player.current) return;
    player.current.currentTime = seconds;
  };

  const seekAllPlayers = (seconds: number) => {
    players.forEach((p) => seekPlayer(p, seconds));
    persistentProgressRef.current = seconds;
  };

  // Allows triggering seek from outside the component.
  useImperativeHandle(ref, () => ({
    seekAllPlayersTo(seconds: number) {
      seekAllPlayers(seconds);
    },
  }));

  const numReady = useRef<number>(0);
  const progressSlider = useRef<HTMLSpanElement>(null);

  // Progress is in seconds. Strictly it is the position of the
  // slider, which is usally the same as the video except for
  // when the user is dragging.
  const [progress, setProgress] = useState<number>(0);
  const [sendOpen, setSendOpen] = useState(false);
  // The share state a Stop sharing press ended: the button stays hidden until
  // the video list brings a different one (the 30-second poll).
  const [stoppedShare, setStoppedShare] = useState<string | null>(null);

  // While the user is dragging the thumb of the slider, we don't
  // want to update the video position. This is used to conditionally
  // avoid this.
  const isDragging = useRef<boolean>(false);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [duration, setDuration] = useState<number>(0);

  // [RoomFortyRecorder] Spell timeline for raid pulls (null if none).
  const [spellTimeline, setSpellTimeline] = useState<SpellTimelineData | null>(
    null,
  );
  const timelineVideo = instantReplay ? undefined : videos[0];
  // [RoomFortyRecorder] The Time trial's top player as a ghost on this
  // recording, when the trial opened it (1.9.107).
  const ghosts = useGhosts();
  const ghost =
    timelineVideo?.category === VideoCategory.Raids
      ? ghostFor(
          ghosts,
          timelineVideo.encounterID,
          timelineVideo.difficultyID,
          timelineVideo.start,
        )
      : undefined;

  useEffect(() => {
    setSpellTimeline(null);

    if (!timelineVideo || timelineVideo.category !== VideoCategory.Raids) {
      return undefined;
    }

    let cancelled = false;

    ipc
      .invoke('getTimeline', [timelineVideo])
      .then((t) => {
        if (!cancelled && t) setSpellTimeline(t as SpellTimelineData);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
    // Refetch only when a different video is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelineVideo?.uniqueId]);

  // In clipping mode, the user controls three thumbs. The regular thumb
  // that controls the video position, and a start and stop thumb to
  // indicate where the clip should be made from.
  const [clipMode, setClipMode] = useState<boolean>(false);
  const [clipStartValue, setClipStartValue] = useState<number>(0);
  const [clipStopValue, setClipStopValue] = useState<number>(100);

  // This exists to force a re-render on resizing of the window, so that
  // the coloring of the progress slider remains correct across a resize.
  const [, refreshSlider] = useState<number>(0);

  // We show a progress spinner until the video is ready to play.
  const [spinner, setSpinner] = useState<boolean>(true);

  // Make the duration and progress show refresh state.
  const [refreshingInstantReplay, setRefreshingInstantReplay] =
    useState<boolean>(false);

  // On the initial seek we will attempt to resume playback from the
  // persistentProgressRef prop. The ideas is that when switching between
  // different POVs of the same activity we want to play from the same
  // point.
  const timestamp = useRef(`#t=${persistentProgressRef.current}`);

  // Check the category state to see if we have a cloud and/or disk
  // copy of this video. These variables refer to the total state of
  // the app rather than the selected video which is still either
  // local or remote.
  let nameMatches: RendererVideo[] = [];

  if (!instantReplay) {
    const videoName = videos[0].videoName;
    nameMatches = filteredState
      .flatMap((v) => [v, ...v.multiPov])
      .filter((v) => v.videoName === videoName);
  }

  const cloudVideo = nameMatches.find((v) => v.cloud);
  const diskVideo = nameMatches.find((v) => !v.cloud);
  const clippable = !multiPlayerMode;

  const srcs = instantReplay
    ? [instantReplay.path]
    : videos.map((rv) => rv.videoSource);

  // Read and store the video player state of 'volume' and 'muted' so that we may
  // restore it when selecting a different video. This config gets stored as a
  // variable in the main process that we update and retrieve, but is not written
  // to config so is lost on app restart.
  const videoPlayerSettings = ipc.sendSync('videoPlayerSettings', [
    'get',
  ]) as VideoPlayerSettings;

  const [volume, setVolume] = useState<number>(videoPlayerSettings.volume);
  const [muted, setMuted] = useState<boolean>(videoPlayerSettings.muted);

  const [isDrawingEnabled, setIsDrawingEnabled] = useState(false);
  const [, setDrawingElements] = useState<readonly ExcalidrawElement[]>([]);

  /**
   * Set if the video is playing or not.
   */
  const setPlaying = useCallback(
    (v: boolean) => {
      setAppState((prevState) => {
        return {
          ...prevState,
          playing: v,
        };
      });
    },
    [setAppState],
  );

  /**
   * Return a death marker appropriate for the MUI slider component.
   */
  const getDeathMark = (marker: VideoMarker): SliderMark => {
    return {
      value: marker.time,
      label: (
        <Tooltip content={marker.text}>
          <Box
            component="img"
            src={DeathIcon}
            sx={{
              p: '1px',
              height: '13px',
              width: '13px',
              objectFit: 'fill',
            }}
          />
        </Tooltip>
      ),
    };
  };

  /**
   * Get the video timeline markers appropriate for the current video and
   * configuration.
   */
  const getDeathMarkers = (): VideoMarker[] => {
    const loaded = duration !== 0;
    const clip = !instantReplay && isClip(videos[0]);

    if (!loaded || clip || clipMode) {
      return [];
    }

    const deaths = instantReplay ? instantReplay.deaths : videos[0].deaths;
    const deathMarkerConfig = convertNumToDeathMarkers(config.deathMarkers);

    if (!deaths) {
      return [];
    }

    let markers: VideoMarker[] = [];

    if (instantReplay || deathMarkerConfig === DeathMarkers.ALL) {
      markers = getAllDeathMarkers(deaths, language);
    } else if (deathMarkerConfig === DeathMarkers.OWN) {
      const { player } = videos[0];

      if (player) {
        markers = getOwnDeathMarkers(deaths, player, language);
      }
    }

    return markers.filter((m) => m.time <= duration);
  };

  const getMarks = (): SliderMark[] => getDeathMarkers().map(getDeathMark);

  /**
   * Return all the active video markers given the current video and config.
   */
  const getActiveMarkers = () => {
    const activeMarkers: VideoMarker[] = [];

    const { category } = instantReplay ? instantReplay : videos[0];

    if (category === VideoCategory.MythicPlus) {
      const { challengeModeTimeline } = instantReplay
        ? instantReplay
        : videos[0];

      activeMarkers.push(...getEncounterMarkers(challengeModeTimeline));
    }

    return activeMarkers.filter((m) => m.time + m.duration <= duration);
  };

  /**
   * Build a linear gradient CSS property from a list of video makers.
   * Returned string is something of the form:
   *   "linear-gradient(90deg, rgba(1, 1, 1, 1) 0px, rgba(1, 1, 1, 1) 10px, ... max)".
   */
  const markersToLinearGradient = (
    markers: VideoMarker[],
    fillerColor: string,
  ) => {
    const loaded = duration !== 0;
    const clip = !instantReplay && isClip(videos[0]);

    if (!progressSlider.current || !loaded || clip) {
      // Initial render shows a flash of the default color without this,
      // and this branch also protects us loading anything on the clips
      // category where the markers are bogus as they are just lifted
      // from the parent.
      return `linear-gradient(90deg, ${fillerColor} 0%, ${fillerColor} 100%)`;
    }

    let ptr = 0;
    const gradients = [];
    const sliderWidth = progressSlider.current.getBoundingClientRect().width;
    const pxToSecRatio = sliderWidth / duration;

    markers
      .sort((a, b) => a.time - b.time) // Chronological sort
      .forEach((marker) => {
        if (ptr !== marker.time) {
          // If we've not moved the pointer to this point yet, then add a
          // filler block to the gradient.
          const start = Math.round(ptr * pxToSecRatio);
          const end = Math.round(marker.time * pxToSecRatio);
          gradients.push(`${fillerColor} ${start}px`);
          gradients.push(`${fillerColor} ${end}px`);
        }

        // The pointer must have caught up now, so add the current marker.
        const start = Math.round(marker.time * pxToSecRatio);
        const end = Math.round((marker.time + marker.duration) * pxToSecRatio);
        gradients.push(`${marker.color} ${start}px`);
        gradients.push(`${marker.color} ${end}px`);

        // Move the pointer on.
        ptr = marker.time + marker.duration;
      });

    // If we didn't reach the end, add filler to there. We don't want the
    // last gradient to continue to the end.
    if (ptr !== duration) {
      const start = Math.round(ptr * pxToSecRatio);
      gradients.push(`${fillerColor} ${start}px`);
      gradients.push(`${fillerColor} ${sliderWidth}px`);
    }

    // Build the string from the list of colors and locations.
    const gradient = `linear-gradient(90deg, ${gradients.join(', ')})`;
    return gradient;
  };

  /**
   * Get a linear gradient style for the video rail for encounter markers.
   */
  const getRailGradient = () => {
    const fillerColor = 'var(--line-color)';
    const activeMarkers = getActiveMarkers();
    return markersToLinearGradient(activeMarkers, fillerColor);
  };

  /**
   * Get a linear gradient for the video track for encounter markers.
   */
  const getTrackGradient = () => {
    const fillerColor = BRAND;
    const activeMarkers = getActiveMarkers();

    // Lower the opacity of everything in the linear gradient otherwise it
    // looks out of place on the slider track. This doesn't need to happen
    // on the slider rail as it has blanket low opacity. Makes a replacement
    // like: "rgba(0, 0, 0, 1) -> rgba(0, 0, 0, 0.4)"
    return markersToLinearGradient(activeMarkers, fillerColor).replace(
      /, 1\)/g,
      ', 0.4)',
    );
  };

  /**
   * Conveince method to get an appropriate sx prop for the regular
   * progress slider.
   */
  const getProgressSliderSx = () => {
    return {
      ...sliderBaseSx,
      // [RoomFortyRecorder] Fill the space left in the controls bar instead
      // of taking 100% of it (the bar's children don't shrink, so 100% pushed
      // the time and the clip Done/Cancel buttons off the edge).
      mx: 2,
      flex: '1 1 0%',
      minWidth: 120,
      width: 'auto',
      '& .MuiSlider-markLabel': {
        top: '20px',
      },
      '& .MuiSlider-mark': {
        backgroundColor: 'var(--text-primary)',
        width: '2px',
        height: '4px',
      },
      '& .MuiSlider-rail': {
        background: getRailGradient(),
        height: '4px',
      },
      '& .MuiSlider-track': {
        background: getTrackGradient(),
        border: 'none',
        height: '4px',
      },
    };
  };

  /**
   * Conveince method to get an appropriate sx prop for the clip mode
   * progress slider.
   */
  const getProgressClipSliderSx = () => {
    return {
      ...sliderBaseSx,
      // [RoomFortyRecorder] Fill the space left in the controls bar instead
      // of taking 100% of it (the bar's children don't shrink, so 100% pushed
      // the time and the clip Done/Cancel buttons off the edge).
      mx: 2,
      flex: '1 1 0%',
      minWidth: 120,
      width: 'auto',
      '& .MuiSlider-thumb': {
        "&[data-index='0']": {
          backgroundColor: 'var(--text-primary)',
          width: '5px',
          height: '20px',
          borderRadius: 0,
          '& .MuiSlider-valueLabel': {
            fontSize: '0.75rem',
            transform: 'translate(-43%, -100%)', // This moves the whole label.
            '&::before': {
              transform: 'translate(460%, 40%) rotate(45deg)', // This moves the notch.
            },
          },
          '&:hover': {
            backgroundColor: BRAND,
            boxShadow: 'none',
          },
        },
        "&[data-index='1']": {
          width: '10px',
          height: '10px',
          zIndex: 1,
          backgroundColor: 'var(--text-primary)',
          '& .MuiSlider-valueLabel': {
            fontSize: '0.75rem',
            rotate: '180deg',
            transform: 'translateY(-15%) scale(1)',
            '& .MuiSlider-valueLabelCircle': {
              rotate: '180deg',
            },
          },
          '&:hover': {
            backgroundColor: BRAND,
            boxShadow: 'none',
          },
        },
        "&[data-index='2']": {
          backgroundColor: 'var(--text-primary)',
          width: '5px',
          height: '20px',
          borderRadius: 0,
          '& .MuiSlider-valueLabel': {
            fontSize: '0.75rem',
            transform: 'translate(43%, -100%)', // This moves the whole label.
            '&::before': {
              transform: 'translate(-525%, 40%) rotate(45deg)', // This moves the notch.
            },
          },
          '&:hover': {
            backgroundColor: BRAND,
            boxShadow: 'none',
          },
        },
      },
    };
  };

  /**
   *
   */
  const togglePlaying = () => {
    players.forEach((player) => {
      if (!player1.current) return;
      if (!player.current) return;
      setPlaying(player1.current.paused); // Always use player1 as the source of truth.
    });
  };

  const progressBarSyncRef = useRef<number | null>(null);

  const startProgressBarSync = () => {
    if (progressBarSyncRef.current) return;

    progressBarSyncRef.current = window.setInterval(() => {
      if (!player1.current) return;
      if (isDragging.current) return;
      if (
        player1.current.seeking ||
        player2.current?.seeking ||
        player3.current?.seeking ||
        player4.current?.seeking
      ) {
        return;
      }

      setProgress(player1.current.currentTime);
      persistentProgressRef.current = player1.current.currentTime;
    }, 100); // 10fps-ish smooth UI
  };

  const stopProgressBarSync = () => {
    if (!progressBarSyncRef.current) return;
    window.clearInterval(progressBarSyncRef.current);
    progressBarSyncRef.current = null;
  };

  const onDurationChange = () => {
    if (!player1.current || Number.isNaN(player1.current.duration)) {
      return;
    }

    setDuration(player1.current.duration);

    if (instantReplay) {
      setRefreshingInstantReplay(false);
      setSpinner(false);
    }
  };

  // By default the window hijacks media keys even when
  // the window isn't focused or it is minimized
  // so we override the action handlers
  useEffect(() => {
    const offFocus = ipc.on('window-focus-status', (arg: unknown) => {
      const focused = arg as boolean;
      if (focused) {
        // unset action handlers when focused, making them work like initially
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
      } else {
        navigator.mediaSession.setActionHandler('play', () => {});
        navigator.mediaSession.setActionHandler('pause', () => {});
      }
      // note that this kind of solution doesn't work for the stop key for some reason.
      // it seems to behave differently and it clears the entire session
    });
    return () => {
      offFocus?.();
    };
  }, []);

  /**
   * Handle the user clicking on the rate button by going to the next rate
   * option.
   */
  const handleRateChange = () => {
    const index = playbackRates.indexOf(playbackRate);

    if (index === playbackRates.length - 1) {
      setPlaybackRate(playbackRates[0]);
    } else {
      setPlaybackRate(playbackRates[index + 1]);
    }
  };

  /**
   * Handle a click from the user on the progress slider by seeking to that
   * position.
   */
  const handleProgressSliderChange = (
    _event: Event,
    value: number | number[],
    index: number,
  ) => {
    if (Array.isArray(value)) {
      setClipStartValue(value[0]);
      setClipStopValue(value[2]);

      if (index === 1) {
        setProgress(value[1]);
      }
    }

    if (typeof value === 'number') {
      setProgress(value);
    }
  };

  const handleChangeCommitted = (
    _event: React.SyntheticEvent | Event,
    value: number | number[],
  ) => {
    isDragging.current = false;

    if (Array.isArray(value) && typeof value[1] == 'number') {
      // In Clip mode we have 3 thumbs and the middle is the progress.
      seekAllPlayers(value[1]);
    } else if (typeof value === 'number') {
      seekAllPlayers(value);
    }
  };

  /**
   * Handle a mouse down event for the slider.
   */
  const onSliderMouseDown = () => {
    isDragging.current = true;

    if (multiPlayerMode) {
      // Force a pause in multi player mode to avoid any risk of video
      // desync or weird slider behaviour.
      numReady.current = 0;
      setSpinner(true);
      setPlaying(false);
    }
  };

  /**
   * Enter / exit fullscreen mode.
   */
  const toggleFullscreen = () => {
    const playerElement = document.getElementById('player-and-controls');

    if (playerElement) {
      screenfull.toggle(playerElement);
    }
  };

  /**
   * Handle the onReady event. This is fired by each player when it is ready
   * to play, shortly after initial mount and also on completion of a seek.
   */
  const onReady = () => {
    numReady.current++;
    const check = instantReplay ? 1 : videos.length;

    if (numReady.current < check) {
      // Don't react until all the players have emitted a ready event.
      return;
    }

    if (persistentProgressRef.current > 0) {
      // Without this the progress bar will show zero until playback starts.
      setProgress(persistentProgressRef.current);
    }

    if (!instantReplay) {
      setSpinner(false);
    }
  };

  /**
   * A video player error. Maybe should pass this through to the actual
   * log file for debug sake? Occasionally see R2 give a 503 when loading
   * videos. Don't know why, and goes away on retry. Maybe can make that
   * retry happen automatically?
   */
  const onError = (e: unknown) => {
    console.error('[VideoPlayer] Video Player Error', e);
  };

  /**
   * Format the clip mode labels.
   */
  const getClipLabelFormat = (value: number, index: number) => {
    if (clipMode) {
      if (index === 0)
        return `${getLocalePhrase(language, Phrase.Start)} (${secToMmSs(value)})`;
      if (index === 1) return secToMmSs(value);
      if (index === 2)
        return `${getLocalePhrase(language, Phrase.End)} (${secToMmSs(value)})`;
    }

    return secToMmSs(value);
  };

  /**
   * Returns the progress slider for the video controls.
   */
  const renderProgressSlider = () => {
    const sx = clipMode ? getProgressClipSliderSx() : getProgressSliderSx();

    const value = clipMode
      ? [clipStartValue, progress, clipStopValue]
      : progress;

    const valueLabelFormat = clipMode ? getClipLabelFormat : secToMmSs;
    const valueLabelDisplay = clipMode ? 'on' : 'auto';
    const marks = getMarks();

    return (
      <Slider
        ref={progressSlider}
        aria-label="Seek"
        sx={sx}
        value={value}
        valueLabelFormat={valueLabelFormat}
        valueLabelDisplay={valueLabelDisplay}
        onChange={handleProgressSliderChange}
        onChangeCommitted={handleChangeCommitted}
        onMouseDown={onSliderMouseDown}
        onKeyDown={(e) => {
          // Don't have keys interact with the slider directly. This lets
          // arrow keys seek as if the video player is in focus. Tab must
          // still move on, or the keyboard is stuck on the slider.
          if (e.key !== 'Tab') e.preventDefault();
        }}
        max={duration}
        marks={marks}
        step={0.01}
      />
    );
  };

  // Queued media events may describe a playback state that has already changed.
  const onPlay = (
    primary: boolean,
    event: React.SyntheticEvent<HTMLVideoElement>,
  ) => {
    if (primary && !event.currentTarget.paused) {
      setPlaying(true);
      startProgressBarSync();
    }
  };

  const onPause = (
    primary: boolean,
    event: React.SyntheticEvent<HTMLVideoElement>,
  ) => {
    if (primary && event.currentTarget.paused) {
      setPlaying(false);
      stopProgressBarSync();
    }
  };

  const onEnded = (
    primary: boolean,
    event: React.SyntheticEvent<HTMLVideoElement>,
  ) => {
    if (primary) {
      // ReactPlayer may have restarted before this queued event is handled.
      event.currentTarget.pause();
      setPlaying(false);
      stopProgressBarSync();
    }
  };

  /**
   * Returns the video player itself, passing through all necessary callbacks
   * and props for it to function and be controlled.
   */
  const renderPlayer = (src: string, index: number) => {
    const primary = index === 0;
    const player = players[index];

    if (!player) {
      // Protect against stupid programmer errors.
      throw new Error('No player reference');
    }

    let safe = src.startsWith('https://') ? src : `vod://wcr/${src}`;
    safe += timestamp.current;

    return (
      <ReactPlayer
        id="react-player"
        preload={'auto'}
        ref={player}
        height="100%"
        width="100%"
        key={src}
        src={safe}
        style={style}
        playing={playing}
        volume={volume}
        muted={primary ? muted : true}
        playbackRate={playbackRate}
        onDurationChange={primary ? onDurationChange : undefined}
        onClick={togglePlaying}
        onDoubleClick={toggleFullscreen}
        onPlay={(event) => onPlay(primary, event)}
        onPause={(event) => onPause(primary, event)}
        onEnded={(event) => onEnded(primary, event)}
        onReady={onReady}
        onSeeked={onReady}
        onError={onError}
      />
    );
  };

  /**
   * Returns the play/pause button for the video controls.
   */
  const renderPlayPause = () => {
    return (
      <Button
        variant="ghost"
        size="xs"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={togglePlaying}
      >
        {playing && (
          <PauseIcon sx={{ color: 'currentColor', fontSize: '22px' }} />
        )}
        {!playing && (
          <PlayArrowIcon sx={{ color: 'currentColor', fontSize: '22px' }} />
        )}
      </Button>
    );
  };

  /**
   * Toggles if the volume is muted.
   */
  const toggleMuted = () => {
    setMuted(!muted);
  };

  /**
   * Return an appropriate volume icon for the muted and volume state.
   */
  const getAppropriateVolumeIcon = () => {
    if (muted) {
      return <VolumeOffIcon sx={{ color: 'currentColor', fontSize: '22px' }} />;
    }

    if (volume === 0) {
      return (
        <VolumeMuteIcon sx={{ color: 'currentColor', fontSize: '22px' }} />
      );
    }

    if (volume < 0.5) {
      return (
        <VolumeDownIcon sx={{ color: 'currentColor', fontSize: '22px' }} />
      );
    }

    return <VolumeUpIcon sx={{ color: 'currentColor', fontSize: '22px' }} />;
  };

  /**
   * Returns the volume button for the video controls.
   */
  const renderVolumeButton = () => {
    return (
      <Button
        variant="ghost"
        size="xs"
        aria-label={muted ? 'Unmute' : 'Mute'}
        onClick={toggleMuted}
      >
        {getAppropriateVolumeIcon()}
      </Button>
    );
  };

  /**
   * Returns the progress text indicator for the video controls.
   */
  const renderProgressText = () => {
    const elapsed = secToMmSs(progress);
    let max = secToMmSs(duration);

    if (refreshingInstantReplay) {
      max = '--:--';
    }

    return (
      <div className="mx-1 flex">
        <span className="whitespace-nowrap text-foreground-lighter text-[11px] font-semibold font-mono num">
          {elapsed} / {max}
        </span>
      </div>
    );
  };

  /**
   * Returns the playback rate button for the video controls.
   */
  const renderPlaybackRateButton = () => {
    const playbackRateText = `${playbackRate}x`;

    return (
      <Tooltip content={getLocalePhrase(language, Phrase.PlaybackSpeedTooltip)}>
        <Button
          variant="ghost"
          size="xs"
          onClick={handleRateChange}
          className="whitespace-nowrap text-foreground-lighter text-[11px] font-semibold font-mono num"
        >
          {playbackRateText}
        </Button>
      </Tooltip>
    );
  };

  /**
   * Message the backend to download a video.
   */
  const downloadVideo = async () => {
    if (!cloudVideo) return;
    ipc.sendMessage('videoButtonCloud', ['download', cloudVideo]);
  };

  /**
   * Message the backend to upload a video.
   */
  const uploadVideo = async () => {
    if (!diskVideo) return;
    ipc.sendMessage('videoButtonCloud', ['upload', diskVideo.videoSource]);
  };

  /**
   * Render the download button.
   */
  const renderDownloadButton = () => {
    const disabled = storageFilter !== StorageFilter.BOTH;
    // The name is always the action; the tooltip is the reason when disabled.
    const name = getLocalePhrase(language, Phrase.DownloadButtonTooltip);
    const tooltip = disabled
      ? getLocalePhrase(language, Phrase.DisabledDueToFilter)
      : name;
    const reasonId = `${reasonBase}-download`;

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            onClick={downloadVideo}
            variant="ghost"
            size="xs"
            {...nameAndReason(name, tooltip, reasonId)}
            disabled={disabled}
          >
            <CloudDownload size={20} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * Render the upload button.
   */
  const renderUploadButton = () => {
    const disabled = storageFilter !== StorageFilter.BOTH;
    const name = getLocalePhrase(language, Phrase.UploadButtonTooltip);
    const tooltip = disabled
      ? getLocalePhrase(language, Phrase.DisabledDueToFilter)
      : name;
    const reasonId = `${reasonBase}-upload`;

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            onClick={uploadVideo}
            variant="ghost"
            size="xs"
            {...nameAndReason(name, tooltip, reasonId)}
            disabled={disabled}
          >
            <CloudUpload size={20} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * Return the no cloud icon.
   */
  const getNoCloudIcon = () => {
    return (
      <Button disabled variant="ghost" size="xs" aria-label="Not in the cloud">
        <CloudOffIcon sx={{ height: '20px', width: '20px' }} />
      </Button>
    );
  };

  /**
   * Set the selected videos.
   */
  const setSelectedVideos = (v: RendererVideo | undefined) => {
    if (!v) {
      return;
    }

    const sameActivity = selectedVideos[0]?.uniqueHash === v.uniqueHash;

    if (!sameActivity) {
      persistentProgressRef.current = 0;
    }

    setAppState((prevState) => {
      const playing = sameActivity ? prevState.playing : false;

      return {
        ...prevState,
        selectedVideos: [v],
        multiPlayerMode: false,
        playing,
      };
    });
  };

  /**
   * Return the cloud icon.
   */
  const getCloudIcon = () => {
    const isSelected = cloudVideo?.uniqueId === videos[0].uniqueId;
    const color = cloudVideo ? 'currentColor' : 'var(--text-secondary)';
    const opacity = isSelected ? 1 : 0.35;

    if (!cloudVideo && !config.cloudUpload) {
      return getNoCloudIcon();
    }

    if (!cloudVideo && config.cloudUpload) {
      return renderUploadButton();
    }

    const disableDueToFilter =
      !isSelected && storageFilter !== StorageFilter.BOTH;

    const name = getLocalePhrase(language, Phrase.CloudButtonTooltip);
    let tooltip = name;
    const reasonId = `${reasonBase}-cloud`;

    if (disableDueToFilter) {
      tooltip = getLocalePhrase(language, Phrase.DisabledDueToFilter);
    }

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            disabled={!cloudVideo || disableDueToFilter}
            onClick={() => setSelectedVideos(cloudVideo)}
            variant="ghost"
            size="xs"
            {...nameAndReason(name, tooltip, reasonId)}
          >
            <CloudIcon sx={{ height: '20px', width: '20px', color, opacity }} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * Return the disk icon.
   */
  const getDiskIcon = () => {
    const isSelected = diskVideo?.uniqueId === videos[0].uniqueId;
    const color = diskVideo ? 'currentColor' : 'var(--text-secondary)';
    const opacity = isSelected ? 1 : 0.35;

    if (!diskVideo && cloudVideo) {
      return renderDownloadButton();
    }

    const name = getLocalePhrase(language, Phrase.DiskButtonTooltip);
    let tooltip = name;
    const reasonId = `${reasonBase}-disk`;

    const disableDueToFilter =
      !isSelected && storageFilter !== StorageFilter.BOTH;

    if (disableDueToFilter) {
      tooltip = getLocalePhrase(language, Phrase.DisabledDueToFilter);
    }

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            value="disk"
            disabled={!diskVideo || disableDueToFilter}
            onClick={() => setSelectedVideos(diskVideo)}
            variant="ghost"
            size="xs"
            {...nameAndReason(name, tooltip, reasonId)}
          >
            <SaveIcon sx={{ height: '20px', width: '20px', color, opacity }} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  const renderVideoSourceToggle = () => {
    return (
      <div className="flex flex-row items-center">
        {getCloudIcon()}
        {getDiskIcon()}
      </div>
    );
  };

  /**
   * Open the folder containing the video.
   */
  const openLocation = (event: React.SyntheticEvent) => {
    event.stopPropagation();
    if (!diskVideo) return;

    window.electron.ipcRenderer.sendMessage('videoButtonDisk', [
      'open',
      diskVideo.videoSource,
      false,
    ]);
  };

  /**
   * Render the open folder button.
   */
  const renderOpenFolderButton = () => {
    let disabled = false;
    const name = getLocalePhrase(language, Phrase.OpenFolderButtonTooltip);
    let tooltip = name;
    const reasonId = `${reasonBase}-folder`;

    if (storageFilter === StorageFilter.CLOUD) {
      disabled = true;
      tooltip = getLocalePhrase(language, Phrase.DisabledDueToFilter);
    } else if (!diskVideo) {
      disabled = true;
    }

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            variant="ghost"
            size="xs"
            onClick={openLocation}
            {...nameAndReason(name, tooltip, reasonId)}
            disabled={disabled}
          >
            <FolderOpen size={20} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * Get a shareable URL for the video.
   */
  const getShareableLink = async (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();
    if (!cloudVideo) return;

    try {
      await ipc.invoke('getShareableLink', [cloudVideo.videoName]);
      toast({
        title: getLocalePhrase(appState.language, Phrase.ShareableLinkTitle),
        description: getLocalePhrase(
          appState.language,
          Phrase.ShareableLinkText,
        ),
        duration: 5000,
      });
    } catch {
      toast({
        title: getLocalePhrase(
          appState.language,
          Phrase.ShareableLinkFailedTitle,
        ),
        description: getLocalePhrase(
          appState.language,
          Phrase.ShareableLinkFailedText,
        ),
        variant: 'destructive',
        duration: 5000,
      });
    }
  };

  /**
   * Stop sharing the video: the public link stops working.
   */
  const stopSharing = async (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();
    if (!cloudVideo) return;

    const result = await ipc.invoke('stopSharingLink', [cloudVideo.videoName]);

    if (result?.ok) {
      setStoppedShare(shareStateKey(cloudVideo));
      toast({
        title: 'Sharing stopped',
        description: stopSharingDone(result.removed, result.clips),
        duration: 5000,
      });
      return;
    }

    toast({
      title: "Couldn't stop sharing",
      description: result?.error || undefined,
      variant: 'destructive',
      duration: 5000,
    });
  };

  /**
   * Render the stop sharing button, only while the recording (or a clip of
   * it sent to Discord) is shared and this person may stop it.
   */
  const renderStopSharingButton = () => {
    if (!showStopSharing(cloudVideo)) return null;
    if (stoppedShare !== null && stoppedShare === shareStateKey(cloudVideo)) {
      return null;
    }
    const label = stopSharingLabel(cloudVideo);

    return (
      <Tooltip content={label}>
        <div>
          <Button
            variant="ghost"
            size="xs"
            onClick={stopSharing}
            aria-label={label}
          >
            <Link2Off size={20} />
          </Button>
        </div>
      </Tooltip>
    );
  };

  /**
   * Render the get link button.
   */
  const renderGetLinkButton = () => {
    let disabled = false;
    const name = getLocalePhrase(language, Phrase.ShareLinkButtonTooltip);
    let tooltip = name;
    const reasonId = `${reasonBase}-link`;

    if (storageFilter === StorageFilter.DISK) {
      disabled = true;
      tooltip = getLocalePhrase(language, Phrase.DisabledDueToFilter);
    } else if (!cloudVideo) {
      disabled = true;
    }

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            variant="ghost"
            size="xs"
            onClick={getShareableLink}
            {...nameAndReason(name, tooltip, reasonId)}
            disabled={disabled}
          >
            <Link size={20} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * [RoomFortyRecorder] Send this video to a Discord channel (coaching).
   */
  const renderSendToDiscordButton = () => {
    // A local copy is faster to cut; otherwise read the cloud copy.
    const sendVideo = diskVideo ?? cloudVideo;
    const name = 'Send a 30 s clip from here to Discord';
    const tooltip = sendVideo ? name : 'Nothing to send';
    const reasonId = `${reasonBase}-send`;
    const video = videos[0];
    const title = [
      video?.encounterName || video?.zoneName || video?.category,
      video?.player?._name,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <>
        <Tooltip content={tooltip}>
          <div>
            <Button
              variant="ghost"
              size="xs"
              onClick={(event) => {
                event.stopPropagation();
                setSendOpen(true);
              }}
              disabled={!sendVideo}
              {...nameAndReason(name, tooltip, reasonId)}
            >
              <Send size={18} />
            </Button>
            <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
          </div>
        </Tooltip>
        {sendVideo && (
          <SendClipDialog
            open={sendOpen}
            onOpenChange={setSendOpen}
            video={sendVideo}
            source={sendVideo.videoSource}
            title={title}
            currentTime={progress}
          />
        )}
      </>
    );
  };

  /**
   * Returns the playback rate button for the video controls.
   */
  const renderClipButton = () => {
    const color = clippable ? 'currentColor' : 'var(--text-secondary)';
    const opacity = clippable ? 1 : 0.35;
    const name = getLocalePhrase(language, Phrase.ClipTooltip);
    const tooltip = clippable
      ? name
      : getLocalePhrase(language, Phrase.ClipUnavailableTooltip);
    const reasonId = `${reasonBase}-clip`;

    return (
      <Tooltip content={tooltip}>
        <div>
          <Button
            variant="ghost"
            size="xs"
            {...nameAndReason(name, tooltip, reasonId)}
            onClick={() => {
              setClipStartValue(Math.max(0, progress - 15));
              setClipStopValue(Math.min(duration, progress + 15));
              setClipMode(true);
            }}
          >
            <MovieIcon sx={{ color, opacity, fontSize: '22px' }} />
          </Button>
          <DisabledReason id={reasonId} name={name} tooltip={tooltip} />
        </div>
      </Tooltip>
    );
  };

  /**
   * Make a request to the main process to clip a video.
   */
  const doClip = () => {
    const clipDuration = clipStopValue - clipStartValue;
    const clipOffset = clipStartValue;
    ipc.clipVideo(videos[0], clipOffset, clipDuration);
    setClipMode(false);
  };

  /**
   * Render the button to end the clipping session.
   */
  const renderClipFinishedButton = () => {
    return (
      <Tooltip content={getLocalePhrase(language, Phrase.ConfirmTooltip)}>
        <Button
          variant="ghost"
          size="xs"
          aria-label={getLocalePhrase(language, Phrase.ConfirmTooltip)}
          onClick={doClip}
        >
          <DoneIcon sx={{ color: 'currentColor' }} />
        </Button>
      </Tooltip>
    );
  };

  /**
   * Render the cancel clipping mode button.
   */
  const renderClipCancelButton = () => {
    return (
      <Tooltip content={getLocalePhrase(language, Phrase.CancelTooltip)}>
        <Button
          variant="ghost"
          size="xs"
          aria-label={getLocalePhrase(language, Phrase.CancelTooltip)}
          onClick={() => setClipMode(false)}
        >
          <ClearIcon sx={{ color: 'currentColor' }} />
        </Button>
      </Tooltip>
    );
  };

  /**
   * Returns the fullscreen button for the video controls.
   */
  const renderFullscreenButton = () => {
    return (
      <Tooltip content={getLocalePhrase(language, Phrase.FullScreenTooltip)}>
        <Button
          variant="ghost"
          size="xs"
          aria-label={getLocalePhrase(language, Phrase.FullScreenTooltip)}
          onClick={toggleFullscreen}
        >
          <FullscreenIcon sx={{ color: 'currentColor' }} />
        </Button>
      </Tooltip>
    );
  };

  /**
   * Handle a change event from the volume slider.
   */
  const handleVolumeChange = (_event: Event, value: number | number[]) => {
    if (typeof value === 'number') {
      setMuted(false);
      setVolume(value / 100);
    }
  };

  /**
   * Returns the volume slider.
   */
  const renderVolumeSlider = () => {
    return (
      <Slider
        aria-label="Volume"
        sx={{ m: 1, width: '75px', ...sliderBaseSx }}
        value={muted ? 0 : volume * 100}
        onChange={handleVolumeChange}
        valueLabelFormat={Math.round}
        valueLabelDisplay="auto"
        onKeyDown={(e) => {
          if (e.key !== 'Tab') e.preventDefault();
        }}
      />
    );
  };

  /**
   * Returns the drawing button for the video controls.
   */
  const renderDrawingButton = () => (
    <Tooltip content={getLocalePhrase(language, Phrase.ToggleDrawingMode)}>
      <Button
        variant="ghost"
        size="xs"
        aria-label={getLocalePhrase(language, Phrase.ToggleDrawingMode)}
        aria-pressed={isDrawingEnabled}
        onClick={() => setIsDrawingEnabled(!isDrawingEnabled)}
      >
        <Pencil size={20} color={isDrawingEnabled ? BRAND : 'currentColor'} />
      </Button>
    </Tooltip>
  );

  const doInstantReplayRefresh = () => {
    if (!player1.current || !instantReplay) {
      return;
    }

    setPlaying(false);
    setRefreshingInstantReplay(true);
    setSpinner(true);

    player1.current.pause();
    player1.current.src = `vod://wcr/${instantReplay.path}?${Date.now()}#t=${persistentProgressRef.current}`;
    player1.current.load();
  };

  const renderInstantReplayRefreshButton = () => (
    <Tooltip content={getLocalePhrase(language, Phrase.InstantReplayRefresh)}>
      <Button
        variant="ghost"
        size="xs"
        aria-label={getLocalePhrase(language, Phrase.InstantReplayRefresh)}
        onClick={doInstantReplayRefresh}
      >
        <RotateCw size={20} />
      </Button>
    </Tooltip>
  );

  /**
   * Returns the entire video control component.
   */
  // [RoomFortyRecorder] Raid recordings with a spell timeline scrub on the
  // timeline itself; the slider only returns for clip mode (three handles).
  const timelineIsScrubber = Boolean(spellTimeline) && !clipMode;

  const renderControls = () => {
    return (
      // [RoomFortyRecorder] Scrolls sideways instead of widening the page
      // when the window is narrow (e.g. with the viewpoints drawer open).
      // In clip mode the bar is taller and doesn't clip, so the handle labels
      // (start above, playhead below, end above) stay visible.
      <div
        className={cn(
          'vod-hud-bottom w-full min-w-0 flex flex-row justify-start items-center border-t border-border-subtle px-2 text-foreground-lighter [&>*]:shrink-0',
          clipMode
            ? 'h-20 py-6 overflow-visible'
            : 'h-10 py-2 overflow-x-auto overflow-y-hidden',
        )}
        style={{ scrollbarWidth: 'none' }}
      >
        {renderPlayPause()}
        {renderVolumeButton()}
        {renderVolumeSlider()}
        {timelineIsScrubber ? (
          <div className="flex-1" />
        ) : (
          renderProgressSlider()
        )}
        {renderProgressText()}
        {!multiPlayerMode && !clipMode && !instantReplay && (
          <Separator className="mx-2" orientation="vertical" />
        )}
        {!multiPlayerMode &&
          !clipMode &&
          !instantReplay &&
          renderVideoSourceToggle()}
        {!multiPlayerMode && !clipMode && !instantReplay && (
          <Separator className="mx-2" orientation="vertical" />
        )}
        {!multiPlayerMode &&
          !clipMode &&
          !instantReplay &&
          renderOpenFolderButton()}
        {!multiPlayerMode &&
          !clipMode &&
          !instantReplay &&
          renderGetLinkButton()}
        {!multiPlayerMode &&
          !clipMode &&
          !instantReplay &&
          renderStopSharingButton()}
        {!multiPlayerMode &&
          !clipMode &&
          !instantReplay &&
          renderSendToDiscordButton()}
        <Separator className="mx-2" orientation="vertical" />
        {instantReplay && (
          <>
            {renderInstantReplayRefreshButton()}
            <Separator className="mx-2" orientation="vertical" />
          </>
        )}
        {renderDrawingButton()}
        {!instantReplay &&
          !clipMode &&
          !isClip(videos[0]) &&
          renderClipButton()}
        {!multiPlayerMode && !clipMode && (
          <Separator className="mx-2" orientation="vertical" />
        )}
        {!clipMode && renderPlaybackRateButton()}
        {!clipMode && renderFullscreenButton()}
        {clipMode && renderClipFinishedButton()}
        {clipMode && renderClipCancelButton()}
      </div>
    );
  };

  /**
   * Handle a key down event. It would be nice to pass a "onKeyDown" react
   * callback to the player / controls box, but the player seems to swallow
   * such events, so instead we do this.
   */
  const handleKeyDown = (e: KeyboardEvent) => {
    if (isPaletteOpen()) {
      return;
    }

    if (
      Array.from(
        document.querySelectorAll('[role="dialog"], [aria-modal="true"]'),
      ).some((el) => el.getClientRects().length > 0)
    ) {
      return;
    }

    // [RoomFortyRecorder] Typing in a text box (the Send to Discord note,
    // tags, chat) must not pause or seek the video.
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
        target.isContentEditable)
    ) {
      return;
    }

    // Outside the player, a key some control already handled (Space on a
    // focused row, the preview video in a dialog) isn't also play/pause.
    // Inside the player its own sliders preventDefault on purpose.
    if (e.defaultPrevented && !target?.closest('#player-and-controls')) {
      return;
    }

    // Space on a button or tab reached with Tab activates that control (the
    // keyboard's way of clicking it), not play/pause. After a mouse click,
    // and inside the player's own controls, Space stays play/pause.
    if (
      e.key === ' ' &&
      !focusFromPointer() &&
      target?.closest(
        'button, a[href], summary, [role="button"], [role="tab"], [role="switch"], [role="menuitem"]',
      ) &&
      !target.closest('#player-and-controls')
    ) {
      return;
    }

    if (e.key === 'k' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();

      if (player1.current && !e.repeat) {
        togglePlaying();
      }

      return;
    }

    if (!player1.current) {
      return;
    }

    if (e.key === 'j' || e.key === 'ArrowLeft') {
      const current = player1.current.currentTime;
      seekAllPlayers(current - 5);
      setProgress(current - 5);
    }

    if (e.key === 'l' || e.key === 'ArrowRight') {
      const current = player1.current.currentTime;
      seekAllPlayers(current + 5);
      setProgress(current + 5);
    }

    if (e.key === '.') {
      const current = player1.current.currentTime;
      const frame = 1 / 30; // Assume 30fps, not the end of the world if we skip 2 frames.
      seekAllPlayers(current + frame);
      setProgress(current + frame);
    }

    if (e.key === ',') {
      const current = player1.current.currentTime;
      const frame = 1 / 30; // Assume 30fps, not the end of the world if we skip 2 frames.
      seekAllPlayers(current - frame);
      setProgress(current - frame);
    }
  };

  // Listener for keydown events when the player is open.
  // [RoomFortyRecorder] Only the showing tab's player takes keys.
  // The listener is added once; it calls the latest handleKeyDown (which uses
  // the current props: persistentProgressRef, setPlaying, ...).
  const handleKeyDownRef = useRef(handleKeyDown);
  useEffect(() => {
    handleKeyDownRef.current = handleKeyDown;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tabActiveRef.current) handleKeyDownRef.current(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A hidden tab's recording pauses.
  useEffect(() => {
    if (tabActive) return;
    players.forEach((player) => player.current?.pause());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- players are refs (stable); pause only when the tab turns hidden
  }, [tabActive]);

  // This hook updates some state to force a re-render on window resize,
  // otherwise resizing the window (and hence the progress bar) causes
  // all the makers to be offset until next render.
  useLayoutEffect(() => {
    const slider = progressSlider.current;
    if (!slider) return;

    const onResize = () => {
      refreshSlider((v) => v + 1);
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(slider);

    return () => {
      resizeObserver.disconnect();
    };
  }, [refreshSlider]);

  // Inform the main process of a volume or muted state change.
  useEffect(() => {
    const soundSettings: VideoPlayerSettings = { volume, muted };
    ipc.sendMessage('videoPlayerSettings', ['set', soundSettings]);
  }, [volume, muted]);

  // Used to pause when the app is minimized to the system tray.
  useEffect(() => {
    const offPause = ipc.on('pausePlayer', () => setPlaying(false));

    return () => {
      offPause?.();
    };
  }, [setPlaying]);

  let playerDivClass = 'w-full h-full ';

  if (srcs.length === 2) {
    playerDivClass += 'grid grid-cols-2 grid-rows-1';
  } else if (srcs.length === 3) {
    playerDivClass += 'grid grid-cols-2 grid-rows-2';
  } else if (srcs.length === 4) {
    playerDivClass += 'grid grid-cols-2 grid-rows-2';
  }

  const raiders = Array.from(
    new Map(
      videos
        .flatMap((video) => [video, ...video.multiPov])
        .flatMap((video) => video.combatants)
        .filter((raider: RawCombatant) => raider._name)
        .map((raider) => [raider._GUID || raider._name, raider]),
    ).values(),
  );

  const renderDrawingOverlay = () => {
    return (
      <div className="absolute top-0 left-0 w-full h-full">
        <DrawingOverlay
          isDrawingEnabled={isDrawingEnabled}
          onDrawingChange={setDrawingElements}
          appState={appState}
          raiders={raiders}
        />
      </div>
    );
  };

  const renderLoadingSpinner = () => {
    return (
      <Backdrop
        sx={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 1,
          backgroundColor: 'var(--overlay-fill)',
        }}
        open={spinner}
      >
        <div className="vod-hud-chip flex items-center justify-center rounded-full border border-border-subtle p-3">
          <Spinner size={20} />
        </div>
      </Backdrop>
    );
  };

  return (
    <div
      id="player-and-controls"
      className="w-full min-w-0 h-full flex flex-col"
    >
      <div className="flex-1 min-h-0">
        <div className="w-full h-full relative">
          <div className={playerDivClass}>{srcs.map(renderPlayer)}</div>
          {isDrawingEnabled && renderDrawingOverlay()}
          {ghost && !ghost.hidden && !clipMode && (
            <GhostCard ghost={ghost} t={progress} />
          )}
          {renderLoadingSpinner()}
        </div>
      </div>

      {ghost && !clipMode && (
        <GhostLanes
          ghost={ghost}
          t={progress}
          duration={duration}
          onSeek={(seconds) => {
            seekAllPlayers(seconds);
            setProgress(seconds);
          }}
        />
      )}

      {spellTimeline && (
        <SpellTimeline
          timeline={spellTimeline}
          duration={duration}
          progress={progress}
          deaths={getDeathMarkers()}
          bands={getActiveMarkers()}
          onSeek={(seconds) => {
            seekAllPlayers(seconds);
            setProgress(seconds);
          }}
          onScrubStart={onSliderMouseDown}
          onScrub={(seconds) => setProgress(seconds)}
          onScrubEnd={(seconds) => {
            isDragging.current = false;
            seekAllPlayers(seconds);
            setProgress(seconds);
          }}
        />
      )}

      <div className="shrink-0" style={{ height: clipMode ? 80 : 40 }}>
        {renderControls()}
      </div>
    </div>
  );
});
VideoPlayer.displayName = 'VideoPlayer';

export default VideoPlayer;
