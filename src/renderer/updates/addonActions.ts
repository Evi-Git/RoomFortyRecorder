/**
 * [RoomFortyRecorder] Sync, install, update or repair the Room Forty addons and
 * say how it went. Settings > Game and the Updates page share these.
 */
import type { Dispatch, SetStateAction } from 'react';
import type { ConfigurationSchema } from 'config/configSchema';
import type { AddonSyncResponse, AddonSyncStatus } from 'main/addon/types';
import { toast } from '../components/Toast/useToast';
import { friendlyError } from '../friendlyError';

/** Settings' "Sync raid data" and the Updates page's "Sync now". */
export const syncAddonAndReport = async (
  sync: (force?: boolean) => Promise<AddonSyncResponse<unknown>>,
) => {
  const res = await sync(true);
  if (!res.ok) {
    toast({
      title: 'Addon sync failed',
      description: friendlyError(res.error),
      variant: 'destructive',
    });
  }
};

export const installAddonsAndReport = async (
  repair: boolean,
  install: (repair: boolean) => Promise<AddonSyncResponse<AddonSyncStatus>>,
  setConfig: Dispatch<SetStateAction<ConfigurationSchema>>,
) => {
  const startedAt = Date.now();
  const res = await install(repair);
  if (!res.ok) {
    toast({
      title: repair ? 'Addon repair failed' : 'Addon install failed',
      description: friendlyError(res.error),
      variant: 'destructive',
    });
    return;
  }
  setConfig((prev) => ({ ...prev, addonAutoSync: res.data.autoSync }));
  const sounds = res.data.addons.find((a) => a.id === 'RoomForty_Sounds');
  if (sounds && sounds.state !== 'installed') {
    toast({
      title: "Some of the addon's sounds weren't installed",
      description:
        'The app tries again by itself. If it stays like this, close WoW and install again.',
      variant: 'destructive',
    });
    return;
  }
  const ver = res.data.installedVersion ? ` v${res.data.installedVersion}` : '';
  // A version change already got the app-wide toast with the right
  // /reload-or-restart advice (`AddonUpdateNotice`); only add what it
  // doesn't say (`#289 N4`).
  const notice = res.data.addonNotice;
  if (notice && notice.at >= startedAt) {
    const extra =
      res.data.state === 'signedOut'
        ? 'Sign in with Discord to sync raid plans.'
        : !res.data.autoSync && !res.data.bundleHash
          ? 'Turn Auto-sync on to load raid plans.'
          : null;
    if (extra) {
      toast({ title: 'Raid plans not loaded yet', description: extra });
    }
    return;
  }
  const description =
    res.data.state === 'synced'
      ? 'Raid data synced. Run /reload in WoW if the game is already open.'
      : res.data.state === 'signedOut'
        ? 'Sign in with Discord to sync raid plans, then run /reload in WoW.'
        : !res.data.autoSync && !res.data.bundleHash
          ? 'Turn Auto-sync on to load raid plans, then run /reload in WoW.'
          : 'Run /reload in WoW if the game is already open.';
  toast({
    title: repair
      ? `Repaired Toolkit addons${ver}`
      : `Installed Toolkit addons${ver}`,
    description,
  });
};
