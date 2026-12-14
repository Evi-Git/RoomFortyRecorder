/**
 * [RoomFortyRecorder] Wave 6: pure SSE event filter for background addon sync.
 * Kept Electron-free so Jest tests can import it directly on Linux.
 */

const RESYNC_EVENTS = new Set([
  'addonBundle',
  'plan',
  'plans',
  'roster',
  'lootWishlists',
  'lootSims',
  'lootLedger',
]);

/** Decide whether an incoming SSE event should trigger a background bundle sync. */
export const shouldResyncForLiveEvent = (ev: {
  event: string;
  data: unknown;
}): boolean => {
  if (RESYNC_EVENTS.has(ev.event)) return true;
  if (ev.event === 'doc' && ev.data && typeof ev.data === 'object') {
    const d = ev.data as { type?: unknown; id?: unknown };
    if (d.type === 'plan' || d.type === 'wishlist' || d.type === 'loot') {
      return true;
    }
    if (
      typeof d.id === 'string' &&
      (d.id.startsWith('plan/') ||
        d.id.startsWith('wishlist/') ||
        d.id.startsWith('loot/'))
    ) {
      return true;
    }
  }
  return false;
};
