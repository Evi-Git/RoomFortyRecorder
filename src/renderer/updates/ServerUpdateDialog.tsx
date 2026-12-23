import { TriangleAlert } from 'lucide-react';
import ConfirmDialog from '../roster/team/ConfirmDialog';
import type { ServerWork } from './serverUpdate';

const MAX_NAMES = 6;

const names = (list: string[]) =>
  list.length > MAX_NAMES
    ? `${list.slice(0, MAX_NAMES).join(', ')} and ${list.length - MAX_NAMES} more`
    : list.join(', ');

/** [RoomFortyRecorder] "Update server": what happens, and who it interrupts. */
const ServerUpdateDialog = ({
  target,
  work,
  onConfirm,
  onClose,
}: {
  /** e.g. "v1.9.198". */
  target: string;
  work: ServerWork;
  onConfirm: () => void;
  onClose: () => void;
}) => {
  const busy = [
    { label: 'Streaming live', list: work.live ?? [] },
    { label: 'Uploading', list: work.uploads },
    { label: 'Being analysed', list: work.analyses },
  ].filter(({ list }) => list.length > 0);

  return (
    <ConfirmDialog
      open
      title={`Update the server to ${target}?`}
      confirmLabel="Update server"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p className="m-0">Everyone is disconnected for about a minute.</p>
      {busy.length > 0 && (
        <div
          data-testid="server-work"
          className="mt-3 flex gap-2.5 rounded-lg border border-warning-border/60 bg-warning/10 px-3 py-2.5"
        >
          <TriangleAlert
            size={16}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-warning"
          />
          <ul className="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-foreground-lighter">
            {busy.map(({ label, list }) => (
              <li key={label} className="break-words">
                {`${label}: ${names(list)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {work.live === null && (
        <p className="m-0 mt-3">{"Couldn't check who is streaming live."}</p>
      )}
    </ConfirmDialog>
  );
};

export default ServerUpdateDialog;
