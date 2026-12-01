// [RoomFortyRecorder] Cooldown plans, Grid view (wave 2b, design D
// BlendGrid.dc.html). FOUNDATION STUB: wu2b/grid builds it.
import { EmptyState } from '../../components/States/States';
import { usePlanEditor } from '../editor';

const GridView = () => {
  const { plan } = usePlanEditor();
  return (
    <EmptyState>Grid view: {Object.keys(plan.rows).length} raiders.</EmptyState>
  );
};

export default GridView;
