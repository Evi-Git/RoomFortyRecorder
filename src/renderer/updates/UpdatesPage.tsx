import { useEffect } from 'react';
import { useAddonSync } from '../addon/useAddonSync';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { ScrollArea } from '../components/ScrollArea/ScrollArea';
import { useRecorder } from '../recorder/RecorderContext';
import AddonCard from './AddonCard';
import AppCard from './AppCard';
import { markUpdatesSeen } from './pulse';
import ServerCard from './ServerCard';

/**
 * [RoomFortyRecorder] App, addon and guild server updates. It is mounted only
 * while its tab is showing (Layout.tsx).
 */
const UpdatesPage = () => {
  const recorder = useRecorder();
  const { status } = useAddonSync();
  const noticeAt = status?.addonNotice?.at;

  // What is on screen has been seen, so the arrow stops pulsing for it. Not
  // while the window is minimised or in the tray.
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === 'visible') markUpdatesSeen(noticeAt);
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [noticeAt]);

  return (
    <div className="w-full h-full">
      <ScrollArea withScrollIndicators={false} className="h-full">
        <div className="mx-auto flex max-w-[880px] flex-col gap-y-[22px] px-7 py-6 pb-10">
          <PageHeader title="Updates" />
          <AppCard />
          {recorder && (
            <>
              <AddonCard setConfig={recorder.setConfig} />
              <ServerCard
                appState={recorder.appState}
                config={recorder.config}
              />
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
};

export default UpdatesPage;
