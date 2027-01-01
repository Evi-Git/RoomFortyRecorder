// [RoomFortyRecorder] Small parts the aura rule's fields share.
import React from 'react';

export const FIELD_LABEL =
  'flex min-w-0 flex-col gap-1 text-xs text-foreground';

/** A value from a newer server is listed too, so the box doesn't lie. */
export const Options = ({
  labels,
  value,
}: {
  labels: Record<string, string>;
  value: string;
}) => (
  <>
    {Object.entries(labels).map(([key, label]) => (
      <option key={key} value={key}>
        {label}
      </option>
    ))}
    {value !== '' && !Object.hasOwn(labels, value) && (
      <option value={value}>{value}</option>
    )}
  </>
);
