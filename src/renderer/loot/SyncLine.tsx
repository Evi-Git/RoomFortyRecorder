// [RoomFortyRecorder] "Saving…" / offline line for a shared Loot document
// (a wishlist, Loot settings), as the Roster tabs show it.
import React from 'react';
import type { SharedDoc } from '../plans/usePlanDoc';

const SyncLine = ({
  doc,
}: {
  doc: Pick<SharedDoc<unknown>, 'offline' | 'saving'>;
}) => {
  if (!doc.offline && !doc.saving) return null;
  return (
    <p
      role="status"
      className={`m-0 text-xs ${doc.offline ? 'text-warning' : 'text-foreground'}`}
    >
      {doc.offline
        ? "Can't reach the guild server · not saved yet, retrying"
        : 'Saving…'}
    </p>
  );
};

export default SyncLine;
