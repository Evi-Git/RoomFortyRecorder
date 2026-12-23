/**
 * [RoomFortyRecorder] What the recorder is doing, as a small chip in a page
 * header (Scene, Raids, Mythic+, Manual): a dot and a few words, the details
 * on hover or keyboard focus. In a narrow header only the dot shows.
 */
import { useEffect, useState } from 'react';
import { HardDriveDownload, Mic, MicOff } from 'lucide-react';
import { Phrase } from 'localisation/phrases';
import { getLocalePhrase } from 'localisation/translations';
import { MicStatus, RecStatus, SaveStatus } from 'main/types';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from 'renderer/components/HoverCard/HoverCard';
import Separator from 'renderer/components/Separator/Separator';
import { cn } from 'renderer/components/utils';
import Dot, { TONE_TEXT } from 'renderer/containers/ApplicationStatusCard/Dot';
import { formatDurationPadded } from 'renderer/format';
import { sidebarLabels } from 'renderer/sidebarLabels';
import { pullLine, recorderLine, watcherLine } from 'renderer/sidebarStatus';
import { describeUpload } from 'renderer/uploadLines';
import { usePreviewOverlay } from 'renderer/usePreviewOverlay';
import { useLastPull } from 'renderer/useSidebarStatus';
import { useRecorder, type RecorderState } from './RecorderContext';
import RecorderDetails, { hasRecorderDetails } from './RecorderDetails';

/**
 * Goes on the `PageHeader` that holds the chip: the chip folds to its dot by
 * that header's width (the container query below), not the window's.
 */
export const RECORDER_CHIP_HEADER = '[container-type:inline-size]';

/** Counts up by itself, so only these digits re-render every second. */
const Elapsed = ({ start }: { start: number }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((now - start) / 1000));

  return (
    <span className="num font-normal text-foreground">
      {formatDurationPadded(seconds)}
    </span>
  );
};

const Chip = ({
  recorderStatus,
  error,
  activityStatus,
  savingStatus,
  micStatus,
  combatLoggingStatus,
  config,
  appState,
  setPreviewEnabled,
}: RecorderState) => {
  const { language } = appState;
  const labels = sidebarLabels(language);
  const line = recorderLine(recorderStatus, error, labels);
  // The reason it isn't ready is in the details, not in the header.
  const text =
    recorderStatus === RecStatus.InvalidConfig ||
    recorderStatus === RecStatus.FatalError
      ? labels.notReady
      : line.text;

  // Nothing records from a log folder that can't be watched, so a green or
  // grey dot turns yellow (a red or busy one already says more).
  const watcher = watcherLine(combatLoggingStatus, labels);
  const tone =
    watcher && (line.tone === 'good' || line.tone === 'quiet')
      ? 'warn'
      : line.tone;

  const lastPull = useLastPull();
  const pull = pullLine(
    lastPull,
    lastPull ? describeUpload(lastPull).text : '',
    labels,
  );

  const MicIcon = micStatus === MicStatus.MUTED ? MicOff : Mic;
  const micText =
    micStatus === MicStatus.LISTENING
      ? getLocalePhrase(language, Phrase.MicListeningTooltip)
      : micStatus === MicStatus.MUTED
        ? getLocalePhrase(language, Phrase.MicMutedTooltip)
        : '';

  const hasDetails = hasRecorderDetails(recorderStatus);
  const hasCard = hasDetails || !!watcher || !!micText || !!pull;

  // The details would open under the native OBS preview on the Scene page.
  // Mirrored here: the card can gain or lose its content while the pointer
  // stays. Not passed back as `open`: controlled, Radix can miss the close of
  // a card that opens just after the pointer left (a quick click).
  const [open, setOpen] = useState(false);
  const setOverlayOpen = usePreviewOverlay(setPreviewEnabled);
  useEffect(() => {
    setOverlayOpen(open && hasCard);
  }, [open, hasCard, setOverlayOpen]);

  return (
    <HoverCard onOpenChange={setOpen} openDelay={300}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          data-status="recorder-chip"
          data-state={tone}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-panel-line bg-panel px-3 font-sans text-xs font-medium leading-none text-foreground-lighter',
            'transition-colors hover:border-foreground/30 hover:bg-panel-raised',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
            '[@container(max-width:860px)]:w-7 [@container(max-width:860px)]:justify-center [@container(max-width:860px)]:gap-0 [@container(max-width:860px)]:px-0',
          )}
        >
          <Dot tone={tone} pulse={line.pulse} />
          {/* Still read out when only the dot shows. */}
          <span
            className={cn(
              'inline-flex items-center gap-1.5 [@container(max-width:860px)]:sr-only',
              line.tone === 'bad' && TONE_TEXT.bad,
              line.tone === 'warn' && TONE_TEXT.warn,
            )}
          >
            {text}
            {recorderStatus === RecStatus.Recording && activityStatus && (
              <Elapsed
                key={activityStatus.start}
                start={activityStatus.start}
              />
            )}
          </span>
          {savingStatus === SaveStatus.Saving && (
            <HardDriveDownload
              size={14}
              aria-label="Saving"
              className="text-foreground [@container(max-width:860px)]:hidden"
            />
          )}
          {micText && (
            <MicIcon
              size={14}
              aria-label={micText}
              className="text-foreground [@container(max-width:860px)]:hidden"
            />
          )}
        </button>
      </HoverCardTrigger>
      {hasCard && (
        <HoverCardContent
          // Solid, not glass: on Scene it sits over the black preview, where
          // a light colorway's text would be lost.
          className="!bg-popover flex w-[420px] flex-col gap-y-2 [&_code]:break-all"
          align="end"
          sideOffset={8}
          collisionPadding={12}
        >
          {hasDetails && (
            <RecorderDetails
              recorderStatus={recorderStatus}
              error={error}
              config={config}
              appState={appState}
              combatLoggingStatus={combatLoggingStatus}
            />
          )}
          {watcher && (
            <div className="text-xs">
              <p className="m-0 text-warning">{watcher.text}</p>
              <p className="m-0 whitespace-pre-line break-all text-foreground">
                {watcher.title}
              </p>
            </div>
          )}
          {(micText || pull) && (
            <>
              {(hasDetails || watcher) && <Separator className="my-1" />}
              {micText && (
                <p className="m-0 flex items-center gap-x-1.5 text-xs text-foreground">
                  <MicIcon size={12} aria-hidden="true" />
                  {micText}
                </p>
              )}
              {pull && (
                <p
                  className={cn('m-0 text-xs', TONE_TEXT[pull.tone])}
                  title={pull.title}
                >
                  {pull.text}
                </p>
              )}
            </>
          )}
        </HoverCardContent>
      )}
    </HoverCard>
  );
};

/** Nothing outside the app's `RecorderContext` (a page rendered on its own). */
const RecorderChip = () => {
  const recorder = useRecorder();
  return recorder ? <Chip {...recorder} /> : null;
};

export default RecorderChip;
