// [RoomFortyRecorder] "Connected · saves as you go" for a live shared document.
import React from 'react';
import { cn } from '../components/utils';
import type { SharedDoc } from './usePlanDoc';

const SyncStatus = <T,>({
  doc,
  testId,
}: {
  doc: SharedDoc<T>;
  testId: string;
}) => {
  if (doc.status !== 'ready') return null;
  let text = 'Saves as you go · checking for changes every few seconds';
  let tone = 'text-foreground';
  if (doc.offline) {
    text = "Can't reach the guild server · retrying";
    tone = 'text-warning';
  } else if (doc.saving) text = 'Saving…';
  else if (doc.mode === 'live') {
    text = 'Connected · saves as you go';
    tone = 'text-foreground-lighter';
  }
  return (
    <span className={cn('text-xs', tone)} data-testid={testId}>
      {text}
    </span>
  );
};

export default SyncStatus;
