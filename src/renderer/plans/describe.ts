// [RoomFortyRecorder] Cooldown plans: one change in words ("Shadeaux moved
// Divine Hymn to 3:20"), for Versions and the timeline's last-change line.
// FOUNDATION STUB: wu2b/outputs writes it (pure, tested).
import type { CollabOp, PlanData } from './model';

/** One batch of ops in a short sentence, using names from `plan` (the plan now). */
export const describeChange = (
  ops: readonly CollabOp[],
  by: { userName: string } | null,
  plan: PlanData,
): string => {
  void plan;
  const who = by?.userName || 'Someone';
  return `${who} changed ${ops.length === 1 ? 'one thing' : `${ops.length} things`}`;
};
