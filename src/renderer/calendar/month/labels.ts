// [RoomFortyRecorder] Calendar tab: button words for the answers (the stored
// status names stay fixed).
import type { SignupStatus } from '../model';

export const BUTTON_LABEL: Record<SignupStatus, string> = {
  present: 'Present',
  late: 'Late',
  tentative: 'Tentative',
  standby: 'Standby',
  absent: "Can't make it",
};
