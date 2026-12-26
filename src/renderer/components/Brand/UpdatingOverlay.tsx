import { useEffect, useState } from 'react';
import KeyholeMark from './KeyholeMark';
import { GlideBar } from '../Progress/Progress';

const ipc = window.electron.ipcRenderer;

/**
 * [RoomFortyRecorder] Full-window brand screen shown while an update installs
 * until the installer's progress window takes over (it reopens the app).
 */
const UpdatingOverlay = () => {
  const [version, setVersion] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const off = ipc.on('appUpdating', (v) =>
      setVersion(typeof v === 'string' ? v : null),
    );
    // The installer didn't start: give the app back (the Updates page and the
    // sidebar show the error).
    const offStatus = ipc.on('updateStatus', (status) => {
      if ((status as { state?: string } | null)?.state === 'error')
        setVersion(undefined);
    });
    return () => {
      if (off) off();
      if (offStatus) offStatus();
    };
  }, []);

  if (version === undefined) return null;

  return (
    <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-y-5 bg-walnut text-foreground-lighter">
      <div className="flex h-24 w-24 items-center justify-center rounded-2xl border border-brand/35 bg-panel text-brand shadow-card">
        <KeyholeMark size={64} />
      </div>
      <div className="font-display text-2xl font-bold tracking-[-0.02em] text-foreground-lighter">
        Updating Room Forty Toolkit{version ? ` to ${version}` : ''}
      </div>
      <div className="w-64">
        <GlideBar label="Installing update" className="h-1.5" />
      </div>
      <div className="text-sm text-foreground">
        The installer window takes over in a moment and reopens the app when
        it&apos;s done.
      </div>
    </div>
  );
};

export default UpdatingOverlay;
