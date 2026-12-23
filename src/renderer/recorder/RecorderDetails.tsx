/**
 * [RoomFortyRecorder] The recorder's details: what it is doing and what to do
 * about it, shown in a popover (force end while recording, why it isn't ready,
 * which log folders are watched, the advanced combat logging warning).
 */
import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { getLocalePhrase } from 'localisation/translations';
import { Phrase } from 'localisation/phrases';
import { RecStatus } from 'main/types';
import { Button } from 'renderer/components/Button/Button';
import Separator from 'renderer/components/Separator/Separator';
import { Tooltip } from 'renderer/components/Tooltip/Tooltip';
import type { RecorderState } from './RecorderContext';

export type RecorderDetailsProps = Pick<
  RecorderState,
  'recorderStatus' | 'error' | 'config' | 'appState' | 'combatLoggingStatus'
>;

/** Is there anything to show? (Not while it is reconfiguring.) */
export const hasRecorderDetails = (status: RecStatus) =>
  status !== RecStatus.Reconfiguring;

const RecorderDetails = ({
  recorderStatus,
  error,
  config,
  appState,
  combatLoggingStatus,
}: RecorderDetailsProps) => {
  const { language } = appState;

  const stopRecording = () => {
    window.electron.ipcRenderer.forceStopRecording();
  };

  const getConfiguredFlavours = () => {
    const flavours: string[] = [];

    if (config.recordRetail) {
      const s = getLocalePhrase(language, Phrase.Retail);
      flavours.push(s);
    }

    if (config.recordRetailPtr) {
      const s = getLocalePhrase(language, Phrase.RetailPtr);
      flavours.push(s);
    }

    if (flavours.length > 0) {
      return `${flavours.join(', ')}.`;
    }

    return getLocalePhrase(language, Phrase.StatusDescriptionNothing);
  };

  // The description for each status, which shows in the popover when the status title is hovered
  // This can be undefined, to skip the popover functionality altogether
  const RecStatusDescription: Record<RecStatus, React.ReactNode | undefined> = {
    [RecStatus.Recording]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">
          {getLocalePhrase(language, Phrase.StatusDescriptionRecording)}
        </h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionForceEnd)}
        </p>
        <div className="flex w-full justify-end">
          <Button size="sm" onClick={stopRecording} className="mt-2 w-1/3">
            {getLocalePhrase(language, Phrase.StatusButtonForceEndLabel)}
          </Button>
        </div>
      </div>
    ),
    [RecStatus.WaitingForWoW]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">
          {getLocalePhrase(language, Phrase.StatusDescriptionWaiting)}
        </h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(
            language,
            Phrase.StatusDescriptionConfiguredToRecord,
          )}{' '}
          {getConfiguredFlavours()}
        </p>
      </div>
    ),
    [RecStatus.InvalidConfig]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">
          {getLocalePhrase(language, Phrase.StatusDescriptionMisconfigured)}
        </h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionPleaseResolve)}
        </p>
        <p className="text-xs text-error-text">{error}</p>
      </div>
    ),
    [RecStatus.ReadyToRecord]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">
          {getLocalePhrase(language, Phrase.StatusDescriptionDetectedRunning)}
        </h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionWatchingLogs)}
          {': '}
        </p>
        <ul className="text-xs text-foreground list-disc pl-4">
          {config.recordRetail && (
            <li>
              <span className="font-bold">
                {getLocalePhrase(language, Phrase.Retail)}
                {': '}
              </span>
              {!combatLoggingStatus.retail.advanced && (
                <Tooltip
                  content={getLocalePhrase(
                    language,
                    Phrase.AdvancedCombatLoggingDisabledWarning,
                  )}
                >
                  <TriangleAlert
                    size={12}
                    className="text-warning mr-1 inline align-middle -mt-0.5"
                  />
                </Tooltip>
              )}
              <code>{config.retailLogPath}</code>
            </li>
          )}

          {config.recordRetailPtr && (
            <li>
              <span className="font-bold">
                {getLocalePhrase(language, Phrase.RetailPtr)}
                {': '}
              </span>
              {!combatLoggingStatus.retailPtr.advanced && (
                <Tooltip
                  content={getLocalePhrase(
                    language,
                    Phrase.AdvancedCombatLoggingDisabledWarning,
                  )}
                >
                  <TriangleAlert
                    size={12}
                    className="text-warning mr-1 inline align-middle -mt-0.5"
                  />
                </Tooltip>
              )}
              <code>{config.retailPtrLogPath}</code>
            </li>
          )}
        </ul>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          <span className="font-bold">
            {getLocalePhrase(language, Phrase.StatusDescriptionTip)}
            {': '}
          </span>
          {getLocalePhrase(language, Phrase.StatusDescriptionIfNoRecording)}
        </p>
      </div>
    ),
    [RecStatus.FatalError]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">
          {getLocalePhrase(language, Phrase.StatusDescriptionFatalError)}
        </h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionPleaseResolve)}
        </p>
        <p className="text-xs text-error-text">{error}</p>
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionIfRecurring)}
        </p>
      </div>
    ),
    [RecStatus.Overrunning]: (
      <div className="flex flex-col gap-y-2">
        <h2 className="text-sm font-semibold">Overrunning ...</h2>
        <Separator className="my-1" />
        <p className="text-xs text-foreground">
          {getLocalePhrase(language, Phrase.StatusDescriptionOverrunning)}
        </p>
      </div>
    ),
    [RecStatus.Reconfiguring]: undefined,
  };

  return <>{RecStatusDescription[recorderStatus]}</>;
};

export default RecorderDetails;
