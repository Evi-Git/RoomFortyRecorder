import { getLocalePhrase } from 'localisation/translations';
import { Phrase } from 'localisation/phrases';
import { HardDriveDownload } from 'lucide-react';
import { ConfigurationSchema } from 'config/configSchema';
import {
  ActivityStatus,
  CombatLoggingStatus,
  AppState,
  RecStatus,
  SaveStatus,
} from 'main/types';
import React, { Dispatch, SetStateAction, useEffect, useState } from 'react';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from 'renderer/components/HoverCard/HoverCard';
import { recorderLine } from 'renderer/sidebarStatus';
import type { Tone } from 'renderer/sidebarStatus';
import { sidebarLabels } from 'renderer/sidebarLabels';
import Dot from './Dot';
import { cn } from 'renderer/components/utils';
import { secToMmSs } from 'renderer/rendererutils';
import { usePreviewOverlay } from 'renderer/usePreviewOverlay';
import RecorderDetails, {
  hasRecorderDetails,
} from 'renderer/recorder/RecorderDetails';

type StatusProps = {
  status: RecStatus;
  error: string;
  savingStatus: SaveStatus;
  config: ConfigurationSchema;
  appState: AppState;
  activityStatus: ActivityStatus | null;
  combatLoggingStatus: CombatLoggingStatus;
  setPreviewEnabled: Dispatch<SetStateAction<boolean>>;
  /** Folded sidebar: just the dot. */
  compact?: boolean;
  /** The card's other lines, shown first in the hover card when folded. */
  summary?: React.ReactNode;
  /** The dot's colour when it isn't the recorder's own (folder unwatched). */
  dotTone?: Tone;
};

const Status = ({
  status,
  error,
  savingStatus,
  config,
  appState,
  activityStatus,
  combatLoggingStatus,
  setPreviewEnabled,
  compact = false,
  summary,
  dotTone,
}: StatusProps) => {
  const { language } = appState;
  const [recTimerSec, setRecTimerSec] = useState(0);

  useEffect(() => {
    if (!activityStatus) return;

    const tick = () => {
      const elapsed = Math.floor((Date.now() - activityStatus.start) / 1000);
      setRecTimerSec(elapsed);
    };

    tick();
    const id = setInterval(tick, 1000);

    return () => {
      clearInterval(id);
      setRecTimerSec(0);
    };
  }, [activityStatus]);

  const line = recorderLine(status, error, sidebarLabels(language));
  // "Ready to record" while WoW isn't running yet: the card says what it's waiting for.
  const waiting = status === RecStatus.WaitingForWoW;
  const isSaving = savingStatus === SaveStatus.Saving;
  const hasDetails = hasRecorderDetails(status);
  const hasCard = hasDetails || (compact && !!summary);

  const setOverlayOpen = usePreviewOverlay(setPreviewEnabled);

  return (
    <HoverCard
      openDelay={300}
      onOpenChange={(open) => {
        if (!open || hasCard) setOverlayOpen(open);
      }}
    >
      <HoverCardTrigger asChild>
        {/* [RoomFortyRecorder] Design A: 8 px dot + one line, details on hover. */}
        {compact ? (
          <button
            type="button"
            data-status="recorder"
            data-state={dotTone ?? line.tone}
            aria-label={line.text}
            className="relative flex h-6 w-6 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
          >
            <Dot tone={dotTone ?? line.tone} pulse={line.pulse} />
          </button>
        ) : (
          <div
            data-status="recorder"
            data-state={dotTone ?? line.tone}
            className="w-full flex items-center gap-x-2 hover:cursor-pointer min-h-5"
          >
            <Dot tone={dotTone ?? line.tone} pulse={line.pulse} />
            <div
              className="rf-status-text min-w-0 flex items-center gap-x-1.5 text-[13px] leading-5 font-medium text-foreground-lighter whitespace-nowrap"
              title={
                waiting
                  ? getLocalePhrase(language, Phrase.StatusDescriptionWaiting)
                  : undefined
              }
            >
              <span
                className={cn('truncate', {
                  'text-error-text': line.tone === 'bad',
                  'text-yellow-400': line.tone === 'warn',
                })}
              >
                {line.text}
              </span>
              {recTimerSec > 0 && (
                <span className="font-normal tabular-nums text-foreground">
                  {secToMmSs(recTimerSec)}
                </span>
              )}
              {isSaving && (
                <HardDriveDownload
                  size={14}
                  className="text-foreground"
                  aria-label="Saving"
                />
              )}
            </div>
          </div>
        )}
      </HoverCardTrigger>
      {hasCard && (
        <HoverCardContent
          className={compact ? 'w-[340px] mx-4' : 'w-[500px] mx-4'}
          side="right"
          align="end"
          sideOffset={20}
        >
          {compact && summary && (
            <div className="flex flex-col gap-y-1 mb-3">{summary}</div>
          )}
          {hasDetails && (
            <RecorderDetails
              recorderStatus={status}
              error={error}
              config={config}
              appState={appState}
              combatLoggingStatus={combatLoggingStatus}
            />
          )}
        </HoverCardContent>
      )}
    </HoverCard>
  );
};

export default Status;
