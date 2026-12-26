// [RoomFortyRecorder] Cooldown plans: how one or several lines look and sound in
// game, for everyone. One control per field; "Mixed" where the lines differ.
import type { LineIds } from './look';

export type ReminderSettingsProps = {
  /** The cooldowns and notes to change: only ones this person may edit. */
  ids: LineIds;
};

/** Foundation stub: filled in by the settings panel slice. */
const ReminderSettings = ({ ids }: ReminderSettingsProps) => {
  void ids;
  return null;
};

export default ReminderSettings;
