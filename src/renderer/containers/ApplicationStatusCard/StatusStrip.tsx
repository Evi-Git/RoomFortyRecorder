/**
 * [RoomFortyRecorder] The sidebar's status strip. Nothing when all is well; a
 * one-line button while something is wrong (the worst, with "+N") or while
 * recording (REC dot, timer, mic). Clicking it opens the details with what to
 * do about each. Folded sidebar: just the dot, same details.
 *
 * It is always mounted, so upload progress, the server check and a Discord
 * sign-in in progress survive the strip and its details coming and going.
 */
import { useEffect, useState } from 'react';
import { HardDriveDownload, Mic, MicOff } from 'lucide-react';
import { getLocalePhrase } from 'localisation/translations';
import { Phrase } from 'localisation/phrases';
import { MicStatus, RecStatus, SaveStatus } from 'main/types';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from 'renderer/components/Popover/Popover';
import { cn } from 'renderer/components/utils';
import { problemList } from 'renderer/home/model';
import {
  closeStatusDetails,
  openStatusDetails,
  useStatusDetailsOpen,
} from 'renderer/nav/statusDetails';
import { useRecorder, RecorderState } from 'renderer/recorder/RecorderContext';
import { secToMmSs } from 'renderer/rendererutils';
import { recorderLine } from 'renderer/sidebarStatus';
import { sidebarLabels } from 'renderer/sidebarLabels';
import { usePreviewOverlay } from 'renderer/usePreviewOverlay';
import { useProblemInput, useUploadFailures } from 'renderer/useSidebarStatus';
import { useDiscordSignIn } from './CloudStatus';
import Dot, { TONE_TEXT } from './Dot';
import SidebarUploadWidget, { useCloudTransfers } from './SidebarUploadWidget';
import StatusDetails from './StatusDetails';

/** Seconds since the recording began; null when there is no activity. */
const useRecordingSeconds = (start: number | undefined) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (start === undefined) return undefined;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [start]);
  if (start === undefined) return null;
  return Math.max(0, Math.floor((now - start) / 1000));
};

const Strip = ({
  recorder,
  compact,
}: {
  recorder: RecorderState;
  compact: boolean;
}) => {
  const {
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
  } = recorder;
  const { language } = appState;

  const transfers = useCloudTransfers();
  const uploads = useUploadFailures();
  const input = useProblemInput({
    recorderStatus,
    error,
    appState,
    savedName: config.cloudDiscordName,
    combatLoggingStatus,
    errorReports,
    failedUploads: uploads.failures.length,
  });
  const discord = useDiscordSignIn(
    setConfig,
    language,
    appState.cloudStatus.signIn.state === 'connected',
  );

  const problems = problemList(input);
  const top = problems[0];
  const more = problems.length - 1;
  // Recording, or finishing one off: the strip stays, whatever else.
  const busy =
    recorderStatus === RecStatus.Recording ||
    recorderStatus === RecStatus.Overrunning;
  const shown = busy || Boolean(top);
  const seconds = useRecordingSeconds(busy ? activityStatus?.start : undefined);

  const open = useStatusDetailsOpen();
  // Nothing left to show: close, so it can't spring open by itself later.
  useEffect(() => {
    if (open && !shown) closeStatusDetails();
  }, [open, shown]);
  // The native OBS preview would cover the details.
  const setOverlayOpen = usePreviewOverlay(setPreviewEnabled);
  useEffect(() => {
    setOverlayOpen(open && shown);
  }, [open, shown, setOverlayOpen]);

  const renderStrip = () => {
    const label = recorderLine(recorderStatus, error, sidebarLabels(language));
    const tone = busy ? 'rec' : top.tone;
    const time = seconds === null ? '' : secToMmSs(seconds);
    const problem = top ? (top.short ?? top.text) : '';
    const summary = [
      busy ? [label.text, time].filter(Boolean).join(' ') : '',
      problem,
      more > 0 ? `+${more}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const title = problems.map((p) => p.text).join('\n') || undefined;
    const box =
      'mb-2 flex w-full items-center rounded-lg border border-panel-line bg-panel-raised/40 transition-colors hover:border-brand/40 hover:bg-panel-raised/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand';

    if (compact) {
      return (
        <button
          type="button"
          data-status="strip-dot"
          data-state={tone}
          aria-label={`Status: ${summary}`}
          title={summary}
          className={cn(box, 'relative h-8 justify-center')}
        >
          <Dot tone={tone} pulse={busy} />
          {busy && top && (
            <Dot
              tone={top.tone}
              className="absolute right-2 top-1.5 h-1.5 w-1.5 shadow-none"
            />
          )}
        </button>
      );
    }

    return (
      <button
        type="button"
        data-status="strip"
        data-state={tone}
        title={title}
        className={cn(
          box,
          'h-8 gap-x-2 px-2.5 text-left font-sans text-[13px] leading-5 font-medium whitespace-nowrap',
        )}
      >
        <Dot tone={tone} pulse={busy} />
        {busy && (
          <span className="flex min-w-0 shrink-0 items-center gap-x-1.5 text-foreground-lighter">
            {!top && <span>{label.text}</span>}
            {time && (
              <span className="num font-normal text-foreground">{time}</span>
            )}
            {micStatus === MicStatus.LISTENING && (
              <Mic
                size={14}
                aria-label={getLocalePhrase(
                  language,
                  Phrase.MicListeningTooltip,
                )}
              />
            )}
            {micStatus === MicStatus.MUTED && (
              <MicOff
                size={14}
                aria-label={getLocalePhrase(language, Phrase.MicMutedTooltip)}
              />
            )}
          </span>
        )}
        {savingStatus === SaveStatus.Saving && (
          <HardDriveDownload
            size={14}
            className="shrink-0 text-foreground"
            aria-label="Saving"
          />
        )}
        {top && (
          <span className={cn('min-w-0 flex-1 truncate', TONE_TEXT[top.tone])}>
            {problem}
          </span>
        )}
        {more > 0 && (
          <span className="num ml-auto shrink-0 text-xs text-foreground">
            {`+${more}`}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      <SidebarUploadWidget transfers={transfers} compact={compact} />
      {shown && (
        <Popover
          open={open}
          onOpenChange={(next) =>
            next ? openStatusDetails() : closeStatusDetails()
          }
        >
          <PopoverTrigger asChild>{renderStrip()}</PopoverTrigger>
          <PopoverContent
            side="right"
            align="end"
            sideOffset={16}
            collisionPadding={8}
            aria-label="Status details"
            data-status-details=""
            className="w-[340px] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto font-sans"
          >
            <StatusDetails
              recorder={recorder}
              input={input}
              problems={problems}
              busy={busy}
              discord={discord}
              uploads={uploads}
            />
          </PopoverContent>
        </Popover>
      )}
    </>
  );
};

const StatusStrip = ({ compact = false }: { compact?: boolean }) => {
  const recorder = useRecorder();
  return recorder ? <Strip recorder={recorder} compact={compact} /> : null;
};

export default StatusStrip;
