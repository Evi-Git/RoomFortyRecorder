// Every route the guild server answers, with the access a request needs to
// reach its handler. handleApi (server.mjs) matches each /api request here
// first: a path that isn't listed is a 404, a listed path with another method
// is a 405, and the access rule is enforced before any handler runs.
//
// access:
//   'public'       anyone
//   'adminSecret'  the x-admin-secret header (GUILD_CLOUD_ADMIN_SECRET)
//   'member'       any signed-in session. Handlers may still tell own things
//                  from other people's (see the note) or hold back parts.
//   'owner'        an owner (GUILD_CLOUD_OWNER_IDS) who is not "viewing as" a
//                  role
//   'ownerAlways'  an owner, even while viewing as a role (permissions.mjs)
//   <capability>   a key from permissions.mjs capabilities(); the person
//                  needs that capability
//   [<cap>, ...]   a list of capability keys: any one of them is enough
//                  (needs a `denied` message of its own)
//   'other'        not gated: served before handleApi, or by a module that
//                  does its own check. Listed for documentation, with a note.
//
// `access` is the minimum to reach the handler as the code behaves today.
// The handlers keep their own checks as well (a second layer, with specific
// messages). `denied` is the 403 message when it differs from the default
// for the capability (DENIED below).
//
// A new route needs an entry here, and, if the app calls it, an example in
// the call-site list in routes.test.mjs.

export const ACCESS_KINDS = ['public', 'adminSecret', 'member', 'owner', 'ownerAlways', 'other'];

/** The 403 message for a capability when a route has no `denied` of its own. */
export const DENIED = {
  analysisView: 'Your Discord role cannot see Analysis',
  analysisEdit: 'Your Discord role cannot edit the pull desk',
  watcherManage: 'Only officers can change the guild watcher',
  clipChannels: 'Your Discord role cannot edit personal channels',
  charactersManage: 'Your Discord role cannot link characters',
  planView: 'Your Discord role cannot see cooldown plans',
  rosterView: 'Your Discord role cannot see the roster',
  rosterEdit: 'Only officers can change the roster',
  calendarView: 'Your Discord role cannot see the calendar',
  calendarEdit: 'Only officers can run the calendar',
  lootView: 'Your Discord role cannot see the Loot page',
  lootEdit: "Only officers can see or change other people's loot",
  owner: 'Only the owner can do that',
  ownerAlways: 'Only the owner can change permissions',
};
export const DEFAULT_DENIED = 'Your Discord role cannot do that';

/** The 403 message for a route the person may not use. */
export const deniedMessage = (route) =>
  route.denied || (typeof route.access === 'string' && DENIED[route.access]) || DEFAULT_DENIED;

export const ROUTES = [
  { method: 'GET', path: '/health', access: 'other', note: 'Local health check (health.mjs). Handled in requestHandler, not by the gate.' },
  { method: 'POST', path: '/internal/mediamtx-auth', access: 'other', note: 'MediaMTX asks who may publish or watch (session token or raider/viewer password). Handled in requestHandler.' },
  { method: 'POST', path: '/internal/flush', access: 'other', note: 'update-server.ps1 asks the server to save what it holds in memory before stopping it. Only from this PC itself (loopback, no X-Forwarded-For). Handled in requestHandler.' },
  { method: 'GET', path: '/auth/discord/start', access: 'other', note: 'Discord OAuth start. Handled in requestHandler.' },
  { method: 'GET', path: '/auth/discord/callback', access: 'other', note: 'Discord OAuth callback. Handled in requestHandler.' },
  { method: 'GET', path: '/link/:id', access: 'other', note: 'Public share page (Discord embed). Handled in requestHandler.' },
  { method: 'GET', path: '/link/:id/video', access: 'other', note: 'Public redirect to the signed video URL. Handled in requestHandler.' },
  { method: 'GET', path: '/link/:id/thumb.jpg', access: 'other', note: 'Public coaching clip preview image. Handled in requestHandler.' },
  { method: 'POST', path: '/link/:id/like', access: 'other', note: 'Public like button on the share page. Handled in requestHandler.' },
  { method: 'GET', path: '/recruit', access: 'other', note: 'Recruiting page: cookie session, recruit.mjs checks the recruit role itself.' },
  { method: 'GET', path: '/recruit/score.mjs', access: 'other', note: 'Script for the recruiting page (recruit.mjs).' },
  { method: 'GET', path: '/recruit/theme.css', access: 'other', note: 'Colours for the recruiting page (recruit.mjs).' },
  { method: 'GET', path: '/recruit/inter.woff2', access: 'other', note: 'Font for the recruiting page (recruit.mjs).' },
  { method: 'GET', path: '/recruit/logout', access: 'other', note: 'Clears the recruiting cookie (recruit.mjs).' },
  { method: 'GET', path: '/api/recruit/state', access: 'other', note: 'Cookie session; recruit.mjs checks the recruit role itself. Dispatched before handleApi, so the gate never sees it.' },
  { method: 'GET', path: '/api/recruit/results', access: 'other', note: 'Cookie session; recruit.mjs checks the recruit role itself. Dispatched before handleApi, so the gate never sees it.' },
  { method: 'POST', path: '/api/recruit/crawl', access: 'other', note: 'Cookie session; recruit.mjs checks the recruit role itself. Dispatched before handleApi, so the gate never sees it.' },
  { method: 'POST', path: '/api/recruit/stop', access: 'other', note: 'Cookie session; recruit.mjs checks the recruit role itself. Dispatched before handleApi, so the gate never sees it.' },
  { method: 'PUT', path: '/api/recruit/settings', access: 'other', note: 'Cookie session; recruit.mjs checks the recruit role itself. Dispatched before handleApi, so the gate never sees it.' },
  { method: 'POST', path: '/api/auth/discord/exchange', access: 'public', note: 'Trades the one-time login code for a session token.' },
  { method: 'GET', path: '/api/admin/users', access: 'adminSecret' },
  { method: 'POST', path: '/api/admin/revoke', access: 'adminSecret' },
  { method: 'POST', path: '/api/admin/revoke-all', access: 'adminSecret' },
  { method: 'GET', path: '/api/admin/orphans', access: 'adminSecret' },
  { method: 'POST', path: '/api/admin/orphans/delete', access: 'adminSecret' },
  { method: 'POST', path: '/api/bug-report', access: 'member' },
  { method: 'GET', path: '/api/live/publish', access: 'member', note: '404 when live streaming is not configured.' },
  { method: 'GET', path: '/api/live/streams', access: 'member', note: 'The handler answers allowed:false for people without the live-watch capability instead of a 403.' },
  { method: 'GET', path: '/api/user/affiliations', access: 'member', note: 'The old handler ignored the method; the app only GETs.' },
  { method: 'GET', path: '/api/guild/:guild', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/video', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/video', access: 'member', note: 'Own recording, or videoManage to replace someone else\'s (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/video/:key/timeline', access: 'member' },
  { method: 'PUT', path: '/api/guild/:guild/video/:key/timeline', access: 'member', note: 'Own video, or videoManage (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/video/:key/size', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/video/:key/link', access: 'member', note: 'Any member; one link per recording.' },
  { method: 'DELETE', path: '/api/guild/:guild/video/:key/link', access: 'member', note: 'Stop sharing: removes the recording link and the Discord clip links of that recording the caller may stop (their own, or all if they are the uploader or have videoManage; checked in the handler). Answers { removed, clips }.' },
  { method: 'POST', path: '/api/guild/:guild/upload', access: 'member', note: 'Own recording, or videoManage to overwrite someone else\'s (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/usage', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/limit', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/housekeeper', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/bulk/delete', access: 'member', note: 'Own recordings, or videoManage for others (the handler filters per video).' },
  { method: 'POST', path: '/api/guild/:guild/bulk/protect', access: 'member', note: 'Own recordings, or videoManage for others (the handler filters per video).' },
  { method: 'POST', path: '/api/guild/:guild/bulk/tag', access: 'member', note: 'Own recordings, or videoManage for others (the handler filters per video).' },
  { method: 'POST', path: '/api/guild/:guild/chat/:video/:start', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/chat/:correlator', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/chat/:correlator', access: 'member' },
  { method: 'DELETE', path: '/api/guild/:guild/chat/:id', access: 'member', note: 'Own message, or chatModerate (checked in the handler).' },
  { method: 'POST', path: '/api/guild/:guild/named-chat/:name', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/permissions/me', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/permissions', access: 'ownerAlways', note: 'permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'PUT', path: '/api/guild/:guild/permissions', access: 'ownerAlways', note: 'permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'GET', path: '/api/guild/:guild/permissions/members', access: 'ownerAlways', note: 'permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'POST', path: '/api/guild/:guild/permissions/sign-out', access: 'ownerAlways', note: 'permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'POST', path: '/api/guild/:guild/permissions/remove', access: 'ownerAlways', note: 'Take a signed-out person off the members list (their characters stay theirs). permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'POST', path: '/api/guild/:guild/permissions/reset', access: 'ownerAlways', note: 'permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'GET', path: '/api/guild/:guild/events', access: 'member', note: 'Server-Sent Events stream (live.mjs): stays open, 20 s heartbeat, 4 per person, 300 in all.' },
  { method: 'GET', path: '/api/guild/:guild/docs/:type/:id', access: 'member', note: 'Shared document (collab.mjs); the document type decides who may view it (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/docs/:type/:id/ops', access: 'member', note: 'Batches since a version (collab.mjs); the document type decides who may view it.' },
  { method: 'POST', path: '/api/guild/:guild/docs/:type/:id/ops', access: 'member', note: 'Edit a shared document (collab.mjs); the document type authorizes every op, and a refused op refuses the whole batch.' },
  { method: 'POST', path: '/api/guild/:guild/docs/subscribe', access: 'member', note: 'Subscribe the caller\'s own event stream to documents they may view (collab.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/docs/unsubscribe', access: 'member', note: 'Undo a subscribe on the caller\'s own event stream (collab.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/audit', access: 'ownerAlways', denied: 'Only the owner can read the audit log', note: 'audit.mjs; newest first, ?before=<epoch ms>&limit=&action=.' },
  { method: 'GET', path: '/api/guild/:guild/server-update', access: 'owner', denied: 'Only the owner can update the server', note: "The Updates page's button (server-update.mjs): newer release, update task, last result and what a restart would interrupt. The handler checks owner and view-as itself too." },
  { method: 'POST', path: '/api/guild/:guild/server-update', access: 'owner', denied: 'Only the owner can update the server', note: 'Asks Windows to run the update task (server-update.mjs). The body is not read; one update at a time.' },
  { method: 'PUT', path: '/api/guild/:guild/permissions/members/:discordId/overrides', access: 'ownerAlways', note: 'One person\'s allow/deny overrides (members.json). permissions.mjs ignores "view as", so the owner can always switch back.' },
  { method: 'GET', path: '/api/guild/:guild/members', access: 'member', note: 'Who is who: names, buckets and linked characters only. Overrides, app and addon versions and presence are owner-only (/permissions/members).' },
  { method: 'GET', path: '/api/guild/:guild/members/me', access: 'member', note: 'The caller\'s own Discord id, name, buckets and linked characters (members.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/members/me/characters', access: 'member', note: 'The app reports the character it recorded; always the caller\'s own link (members.mjs).' },
  { method: 'PUT', path: '/api/guild/:guild/members/:discordId/characters', access: 'charactersManage', note: 'Link or unlink characters for anyone (members.mjs checks charactersManage itself too).' },
  { method: 'GET', path: '/api/guild/:guild/auras', access: 'planView', denied: 'Your Discord role cannot see aura sounds', note: 'Which aura sound lists exist and how many rules each has (aura-rules.mjs). The rules themselves are shared documents (docs/auras/:id).' },
  { method: 'GET', path: '/api/guild/:guild/boards', access: 'planView', denied: 'Your Discord role cannot see strategy guides', note: "Which strategy guides exist and the season's bosses (boards.mjs); guides raiders can't see yet only for planEditAll. The guides themselves are shared documents (docs/boards/:id)." },
  { method: 'GET', path: '/api/guild/:guild/boards/people', access: 'planView', denied: 'Your Discord role cannot see strategy guides', note: 'Name, class, spec and role of each roster character, and which are the caller\'s own, for the names on a guide (boards.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/boards/pic', access: 'planEditAll', denied: 'Only officers can change a strategy guide', note: 'Save a map picture: the PNG, JPEG or WebP itself, 3 MB at most (boards.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/boards/pic/:name', access: 'planView', denied: 'Your Discord role cannot see strategy guides', note: 'A map picture by its hash (boards.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/plans', access: 'planView', note: 'Which cooldown plans exist (plans.mjs); ?encounterId=&difficultyId=. The plans themselves are shared documents (docs/plan/:id).' },
  { method: 'GET', path: '/api/guild/:guild/plans/bosses', access: 'planView', note: 'Bosses with pulls, by difficulty, for the planner (plan-info.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/plans/items', access: 'planView', note: 'Names, icons and use spells of the items on a plan, from the item cache (plan-items.mjs); { ids }, 50 at most.' },
  { method: 'GET', path: '/api/guild/:guild/plans/roster', access: 'planView', note: 'Raiders seen on a boss lately, with linked realms (plan-info.mjs); ?encounterId=&difficultyId=.' },
  { method: 'GET', path: '/api/guild/:guild/roster/report', access: 'rosterView', note: 'The team report: every roster character\'s gear, M+ and raid week (roster.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/roster/refresh', access: 'rosterEdit', note: 'Fetch fresh armory and Raider.io data for the roster (roster.mjs); rate limited.' },
  { method: 'GET', path: '/api/guild/:guild/roster/characters', access: 'rosterView', note: 'Characters seen in the guild\'s pulls lately and the guild\'s members (Blizzard), for adding to the roster by hand (roster.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/attendance', access: 'calendarView', note: 'Raid attendance from our logs (attendance.mjs); ?from=<epoch ms>&to=<epoch ms>, at most 120 days.' },
  { method: 'GET', path: '/api/guild/:guild/loot/table', access: 'lootView', note: "The season's raids, bosses and drops with item details (loot.mjs); ?refresh=1 rebuilds it for lootEdit." },
  { method: 'GET', path: '/api/guild/:guild/loot/sims', access: 'lootView', note: 'Sims: your own, or everyone\'s with lootEdit (loot-sims.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/loot/sims/preview', access: 'lootView', note: 'Fetch and parse a Raidbots / QE Live report; nothing is saved (loot-sims.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/loot/sims/import', access: 'lootView', note: 'Save a parsed report for one of your characters (anyone\'s with lootEdit) (loot-sims.mjs).' },
  { method: 'DELETE', path: '/api/guild/:guild/loot/sims/:cid/:key', access: 'lootView', note: 'Delete one sim (loot-sims.mjs checks it is yours unless lootEdit).' },
  { method: 'GET', path: '/api/guild/:guild/loot/simc', access: 'lootEdit', note: "Our own sims: what runs, what waits and why (simc-queue.mjs). { available: false } when SimC isn't set up." },
  { method: 'POST', path: '/api/guild/:guild/loot/simc', access: 'lootEdit', note: 'Queue our own sims for characters or the raid (simc-queue.mjs).' },
  { method: 'DELETE', path: '/api/guild/:guild/loot/simc', access: 'lootEdit', note: 'Take every waiting sim out of the queue (simc-queue.mjs).' },
  { method: 'DELETE', path: '/api/guild/:guild/loot/simc/:job', access: 'lootEdit', note: 'Take a sim out of the queue, stop it, or dismiss a failed one (simc-queue.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/loot/ledger', access: 'lootView', note: 'Loot history: your own rows, or everyone\'s with lootEdit (loot-ledger.mjs); ?season=.' },
  { method: 'POST', path: '/api/guild/:guild/loot/ledger/preview', access: 'lootEdit', note: 'Parse an RCLootCouncil export; nothing is saved (loot-ledger.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/loot/ledger/import', access: 'lootEdit', note: 'Import an RCLootCouncil export, deduped on its ids, or RoomForty_Loot awards from the Toolkit (source: toolkit), deduped on rfAwardId (loot-ledger.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/loot/ledger/entry', access: 'lootEdit', note: 'Add or fix one ledger row by hand (loot-ledger.mjs).' },
  { method: 'DELETE', path: '/api/guild/:guild/loot/ledger/entry/:id', access: 'lootEdit', note: 'Delete one ledger row (loot-ledger.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/addon/bundle', access: 'member', note: 'The in-game addon\'s data for Data.lua (addon-sync.mjs): plans need planView, roster rosterView, loot lootView (own characters) or lootEdit (everyone); ETag / 304.' },
  { method: 'GET', path: '/api/guild/:guild/addon/personal', access: 'member', note: 'Your own personal layer (muted / hidden / retimed reminders, pasted notes) for the in-game addon (personal.mjs); always the caller\'s, never a teammate\'s.' },
  { method: 'PUT', path: '/api/guild/:guild/addon/personal', access: 'member', note: 'Merge your personal layer, newest bucket wins; over 512 KB answers 413 and saves nothing (personal.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/loot/overview', access: 'lootEdit', note: 'Officers\' Team view: everyone\'s ranks, sims and loot (loot-overview.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/timers/lengths', access: 'member', note: 'Boss timer lengths the addon saved per pull, to learn which spell each timer is (timer-lengths.mjs). No names or ids are stored.' },
  { method: 'GET', path: '/api/guild/:guild/plans/timeline', access: 'planView', note: 'A boss timeline from one pull (boss-timeline.mjs); ?encounterId=&difficultyId=[&pullId=], newest kill by default.' },
  { method: 'GET', path: '/api/guild/:guild/plans/debuffs', access: 'planView', note: 'The debuffs a boss put on raiders, merged over recent pulls (boss-debuffs.mjs); ?encounterId=&difficultyId=.' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/config', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/claim', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/pulling', access: 'member', note: 'A raid pull started or ended: our own sims wait (simc-queue.mjs). Nothing is kept.' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/backfill', access: 'member' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/backfill/check', access: 'member' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/journal/boss/:id', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/journal/spell/:id', access: 'member', note: 'Spell tooltips for Pull desk, Cooldown plans and Recordings; guild hit stats and avoidable flags are omitted without analysisView.' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/journal/talents/:id', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/journal/icon/:name', access: 'member', note: 'Cached WoW spell and boss icons used across Pull desk, Cooldown plans and Recordings.' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/journal/raw/:id', access: 'analysisEdit', note: 'analysisEdit implies analysisView (IMPLIES in permissions.mjs).' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/journal/names', access: 'analysisView' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/journal/items', access: 'analysisView' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/journal/spells', access: 'member', note: 'Batch spell icon/tooltip lookup used by SpellIcons.ts across the app.' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/toplogs', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/toplogs/ours', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/toplogs/rankings', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/toplogs/trial', access: 'analysisView' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/toplogs/retry', access: 'analysisView', note: 'Asks again for up to 25 Top logs rows that failed; same access as reading them.' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/toplogs/crawl', access: 'analysisEdit', denied: 'Officers only', note: 'analysisEdit implies analysisView (IMPLIES in permissions.mjs).' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/season', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/settings', access: 'analysisView' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/settings', access: 'analysisEdit' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/analyze-presets', access: 'analysisView' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/analyze-presets/:specId', access: 'analysisEdit', denied: 'Your Discord role cannot edit guild presets' },
  { method: 'DELETE', path: '/api/guild/:guild/pulldesk/analyze-presets/:specId', access: 'analysisEdit', denied: 'Your Discord role cannot edit guild presets' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/progression-list', access: 'analysisEdit' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/meters/trends', access: 'analysisView' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/wcl/fights', access: 'owner', denied: 'Only the owner can compare with Warcraft Logs' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/wcl/table', access: 'owner', denied: 'Only the owner can compare with Warcraft Logs' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/import/guild', access: 'owner', denied: 'Only the owner can import a whole tier' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/import/guild/scan', access: 'owner', denied: 'Only the owner can import a whole tier' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/import/tier', access: 'owner', denied: 'Only the owner can import a whole tier' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/import', access: 'analysisEdit' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/pulls', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/pulls/:id', access: 'analysisView' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/pulls/:id/log', access: 'member', note: 'Only the raider the server picked for this pull (checked in the handler).' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/pulls/:id/full', access: 'member', note: 'Only the raider the server picked for this pull (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/pulls/:id/full', access: 'analysisView' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/pulls/:id/reanalyze', access: 'analysisEdit' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/pulls/:id/meters', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/summary/nights', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/summary/night/:date', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/summary/boss/:id', access: 'analysisView' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/bosses/:id', access: 'analysisView' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/note', access: 'analysisEdit' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/avoidable', access: 'analysisEdit' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/channel', access: 'analysisEdit' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/avoidable-toggle', access: 'analysisEdit' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/journal', access: 'analysisEdit' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/bosses/:id/killed-before', access: 'analysisEdit' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/watcher', access: 'analysisView', note: 'The handler tells the app whether they are an officer.' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/watcher/settings', access: 'watcherManage' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/watcher/crawl', access: 'watcherManage' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/watcher/stop', access: 'watcherManage' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/coach/config', access: 'member' },
  { method: 'PUT', path: '/api/guild/:guild/pulldesk/coach/mapping', access: 'clipChannels' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/coach/send', access: 'member', note: 'clipSendAny, or clipSendOwn plus the raider\'s own mapped channel (checked in the handler).' },
  { method: 'GET', path: '/api/guild/:guild/pulldesk/coach/flags', access: ['analysisView', 'liveWatch'], denied: 'Your Discord role cannot see flagged moments', note: 'Shown on the Dashboard and on Watch live.' },
  { method: 'POST', path: '/api/guild/:guild/pulldesk/coach/flags', access: 'liveWatch', denied: 'Your Discord role cannot flag moments', note: 'Flags are made on Watch live.' },
  { method: 'PATCH', path: '/api/guild/:guild/pulldesk/coach/flags/:id', access: 'member', note: 'Own flag, or flagsModerate (checked in the handler).' },
  { method: 'DELETE', path: '/api/guild/:guild/pulldesk/coach/flags/:id', access: 'member', note: 'Own flag, or flagsModerate (checked in the handler).' },
];

// ---- Matching -----------------------------------------------------------------

// Path segments: a literal, ':name' (exactly one segment) or a final '*'
// (one or more segments, for a handler that really takes any depth).
const compile = (route) => {
  const segments = route.path
    .split('/')
    .filter(Boolean)
    .map((part) => {
      if (part === '*') return { kind: 'rest' };
      if (part.startsWith(':')) return { kind: 'param', name: part.slice(1) };
      return { kind: 'literal', value: part };
    });
  return { route, segments };
};

// Same splitting and decoding as the server's parseParts. A caller that has
// the parts already passes them, so nothing is decoded twice.
const toParts = (pathname) =>
  pathname
    .split('/')
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));

const matchPath = (compiled, parts) => {
  const { segments } = compiled;
  const params = {};
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (segment.kind === 'rest') {
      if (parts.length <= i) return null;
      params['*'] = parts.slice(i);
      return params;
    }
    if (i >= parts.length) return null;
    if (segment.kind === 'literal') {
      if (segment.value !== parts[i]) return null;
    } else {
      params[segment.name] = parts[i];
    }
  }
  return parts.length === segments.length ? params : null;
};

const RANK = { literal: 2, param: 1, rest: 0 };

// Literal beats ':param' beats '*', segment by segment from the left.
const moreSpecific = (a, b) => {
  const length = Math.max(a.segments.length, b.segments.length);
  for (let i = 0; i < length; i++) {
    const ra = a.segments[i] ? RANK[a.segments[i].kind] : -1;
    const rb = b.segments[i] ? RANK[b.segments[i].kind] : -1;
    if (ra !== rb) return ra > rb;
  }
  return false;
};

/**
 * Finds the route for a request. `pathOrParts` is the URL path or the
 * already-split, decoded parts. The order of `routes` doesn't matter.
 * @returns {{route: object, params: object} | {methodNotAllowed: true} | null}
 */
export const createMatcher = (routes) => {
  const compiled = routes.map(compile);
  return (method, pathOrParts) => {
    const parts = Array.isArray(pathOrParts) ? pathOrParts : toParts(pathOrParts);
    let pathKnown = false;
    let best = null;
    for (const entry of compiled) {
      const params = matchPath(entry, parts);
      if (!params) continue;
      pathKnown = true;
      if (entry.route.method !== method) continue;
      if (!best || moreSpecific(entry, best.entry)) best = { entry, params };
    }
    if (best) return { route: best.entry.route, params: best.params };
    return pathKnown ? { methodNotAllowed: true } : null;
  };
};

export const matchRoute = createMatcher(ROUTES);
