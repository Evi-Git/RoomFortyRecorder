/**
 * [RoomFortyRecorder] App-wide toast when the Room Forty addon in WoW's AddOns
 * folder changed version (an addon-only release, or one built into a Toolkit
 * update), or only its sounds did, telling the raider whether `/reload` is
 * enough or WoW needs a restart.
 */
import { useEffect } from 'react';
import type { AddonUpdateNotice as Notice } from 'main/addon/types';
import { toast } from '../components/Toast/useToast';
import { useAddonSync } from './useAddonSync';

// Survives remounts, so one install shows one toast.
let lastShownAt = 0;

const noticeTitle = ({ from, to }: Notice) => {
  if (!from) return `Toolkit addon v${to} installed`;
  // Same version: only the sound pack changed.
  if (from === to) return 'Toolkit sounds updated';
  return `Toolkit addon updated to v${to}`;
};

export const addonNoticeText = (notice: Notice) => ({
  title: noticeTitle(notice),
  description: notice.needsGameRestart
    ? 'Restart WoW to load it. /reload is not enough this time.'
    : 'Type /reload in WoW to load it.',
});

const AddonUpdateNotice = () => {
  const { status } = useAddonSync();
  const notice = status?.addonNotice ?? null;

  useEffect(() => {
    if (!notice || notice.at <= lastShownAt) return;
    lastShownAt = notice.at;
    toast(addonNoticeText(notice));
  }, [notice]);

  return null;
};

/** Tests only. */
export const resetAddonUpdateNoticeForTests = () => {
  lastShownAt = 0;
};

export default AddonUpdateNotice;
