/**
 * [RoomFortyRecorder] What the recorder is doing, for whoever shows it (the
 * sidebar's status strip, the chip in page headers). App.tsx provides it.
 */
import { createContext, Dispatch, SetStateAction, useContext } from 'react';
import type { ConfigurationSchema } from 'config/configSchema';
import type {
  ActivityStatus,
  AppState,
  CombatLoggingStatus,
  ErrorReport,
  MicStatus,
  RecStatus,
  SaveStatus,
} from 'main/types';

export type RecorderState = {
  recorderStatus: RecStatus;
  /** Why it is `InvalidConfig` or `FatalError`. */
  error: string;
  activityStatus: ActivityStatus | null;
  savingStatus: SaveStatus;
  micStatus: MicStatus;
  errorReports: ErrorReport[];
  combatLoggingStatus: CombatLoggingStatus;
  config: ConfigurationSchema;
  setConfig: Dispatch<SetStateAction<ConfigurationSchema>>;
  /** The active tab's (language and cloud status are the same in all). */
  appState: AppState;
  setPreviewEnabled: Dispatch<SetStateAction<boolean>>;
  /** Clears the crash reports shown (until the next one). */
  dismissErrorReports: () => void;
};

export const RecorderContext = createContext<RecorderState | null>(null);

/** Null outside the app's provider (a page rendered on its own). */
export const useRecorder = () => useContext(RecorderContext);
