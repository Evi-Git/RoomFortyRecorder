// [RoomFortyRecorder] Cooldown plans: a boss and week with no plan yet.
// Officers start it; wu2b/outputs adds "carry forward from last week".
import { Button } from '../components/Button/Button';
import { EmptyState } from '../components/States/States';
import type { PlanEditor } from './editor';
import { setTimelinePull } from './model';

const StartPlan = ({ editor }: { editor: PlanEditor }) => {
  if (!editor.mayEditAll) {
    return (
      <EmptyState>
        No plan for {editor.bossName} this week yet. Officers start the plans.
      </EmptyState>
    );
  }
  return (
    <EmptyState
      action={
        <Button
          size="sm"
          onClick={() =>
            editor.doc.send(setTimelinePull(null), { undoable: false })
          }
        >
          Start this week&apos;s plan
        </Button>
      }
    >
      No plan for {editor.bossName} this week yet.
    </EmptyState>
  );
};

export default StartPlan;
