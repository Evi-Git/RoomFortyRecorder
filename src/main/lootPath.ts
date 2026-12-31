// [RoomFortyRecorder] Wave 5: which loot routes the renderer may call
// through PullDesk.ts (action 'loot'). Its own file so tests can load it
// without Electron.

/**
 * [RoomFortyRecorder] The loot routes the renderer may call (wave 5), below
 * /api/guild/<guild>/loot. Anything else is refused before it leaves the app.
 */
export const LOOT_PATH =
  /^\/(table(\?refresh=1)?|sims(\/(preview|import))?|sims\/h[a-z0-9]{6,20}\/(raid-myth|raid-heroic|mplus)\.[1-9][0-9]{0,4}\.(st|2t|aoe)|ledger(\?season=s[a-z0-9]{2,20})?|ledger\/(preview|import|entry)|ledger\/entry\/[A-Za-z0-9_-]{1,80}|overview|simc(\/j[a-z0-9]{6,30})?)$/;
