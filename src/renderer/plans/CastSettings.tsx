// [RoomFortyRecorder] Cooldown plans: one placed cooldown's details and
// settings (design D's cast panel: at, covers, ready again, timer, countdown,
// note, snap to a boss cast, remove). Used by the Timeline (side panel) and
// the Grid (Alt+right-click). FOUNDATION STUB: wu2b/timeline builds it.
import { usePlanEditor } from './editor';

export type CastSettingsProps = {
  cdId: string;
  onClose: () => void;
  /** 'panel' beside the timeline, 'popover' over the grid. */
  variant?: 'panel' | 'popover';
};

const CastSettings = ({
  cdId,
  onClose,
  variant = 'panel',
}: CastSettingsProps) => {
  const { plan } = usePlanEditor();
  void onClose;
  void variant;
  if (!Object.hasOwn(plan.cds, cdId)) return null;
  return null;
};

export default CastSettings;
