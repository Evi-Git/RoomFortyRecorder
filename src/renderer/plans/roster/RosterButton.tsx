// [RoomFortyRecorder] Cooldown plans: "Edit roster" (add raiders from the
// boss's recent pulls or by hand, order, absent, remove). Shown in both the
// Timeline and Grid toolbars. FOUNDATION STUB: wu2b/grid builds it.
import { usePlanEditor } from '../editor';

const RosterButton = () => {
  const { mayEditAll } = usePlanEditor();
  void mayEditAll;
  return null;
};

export default RosterButton;
