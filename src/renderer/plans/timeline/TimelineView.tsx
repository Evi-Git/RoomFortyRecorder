// [RoomFortyRecorder] Cooldown plans, Timeline view (wave 2b, design D
// Blend.dc.html). FOUNDATION STUB: wu2b/timeline builds it.
import { EmptyState } from '../../components/States/States';
import { usePlanEditor } from '../editor';

const TimelineView = () => {
  const { plan } = usePlanEditor();
  return (
    <EmptyState>
      Timeline view: {Object.keys(plan.rows).length} raiders,{' '}
      {Object.keys(plan.cds).length} cooldowns.
    </EmptyState>
  );
};

export default TimelineView;
