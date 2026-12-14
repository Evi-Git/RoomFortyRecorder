/**
 * [RoomFortyRecorder] Wave 6: pure SSE event filter for background addon sync.
 * Kept Electron-free so Jest tests can import it directly on Linux.
 */

const RESYNC_EVENTS = new Set(['addonBundle', 'permissions']);

/**
 * Decide whether an incoming SSE event should trigger a background bundle sync.
 * The server coalesces plan, roster, wishlist, sim, and ledger updates into a
 * single `addonBundle` hint addressed to the exact affected members; `permissions`
 * also triggers a resync so revoked capabilities immediately purge `Data.lua`.
 */
export const shouldResyncForLiveEvent = (ev: {
  event: string;
  data: unknown;
}): boolean => RESYNC_EVENTS.has(ev.event);
