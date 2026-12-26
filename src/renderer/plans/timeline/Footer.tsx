// [RoomFortyRecorder] Cooldown plans, Timeline view: the last change by
// someone else, a small notice, and the shortcuts this person can use.
import React from 'react';
import { usePlanEditor } from '../editor';
import { describeChange } from '../describe';
import { ago } from './geometry';

const Key = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded border border-b-2 border-input bg-panel-raised px-[5px] font-sans text-xs text-foreground-lighter">
    {children}
  </kbd>
);

const useNow = (everyMs: number) => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
};

const Footer = ({ canEdit, notice }: { canEdit: boolean; notice: string }) => {
  const { doc, plan } = usePlanEditor();
  const now = useNow(20000);
  const last = doc.remote[0];
  return (
    <footer
      data-testid="tl-footer"
      className="sticky -bottom-8 z-20 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-panel-line bg-panel px-4 py-2 text-xs text-foreground"
    >
      {canEdit ? (
        <>
          <span>
            Click a row to place · drag to move · <Key>Alt</Key> + right-click
            for settings
          </span>
          <span>
            <Key>Ctrl</Key> + click adds a line
          </span>
          <span>
            <Key>Ctrl</Key> + drag to box-select
          </span>
          <span>
            <Key>Ctrl</Key> <Key>C</Key> / <Key>V</Key> copy with settings
          </span>
          <span>
            <Key>←</Key> <Key>→</Key> nudge (<Key>Shift</Key> for 10 s)
          </span>
        </>
      ) : (
        <span>Click a cast to see its details</span>
      )}
      <span>
        <Key>Shift</Key> <Key>Z</Key> full fight
      </span>
      <span>
        <Key>Ctrl</Key> + wheel zoom
      </span>
      <div className="flex-1" />
      {notice && (
        <span
          role="status"
          data-testid="tl-notice"
          className="text-foreground-lighter"
        >
          {notice}
        </span>
      )}
      {last && (
        <span data-testid="tl-last-change">
          {describeChange(last.ops, last.by, plan)} · {ago(last.at, now)}
        </span>
      )}
    </footer>
  );
};

export default Footer;
