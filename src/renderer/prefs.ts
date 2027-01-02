/**
 * [RoomFortyRecorder] The one home for the renderer's saved preferences
 * (localStorage: kept across restarts; sessionStorage: this window only, so
 * a reload keeps it but a fresh start doesn't).
 *
 * Nothing here throws: a read that fails (storage off, corrupt value) gives
 * the fallback, a write that fails (full, blocked) returns false and the
 * preference just isn't remembered. Every key is listed in `PREF` below, and
 * a Jest test fails if a renderer file touches storage any other way.
 *
 * Key names are what people already have on disk: never rename one (that
 * would reset everyone's preference), only add.
 */

/** A storage key from the registry below; plain strings don't type-check. */
export type PrefKey = string & { readonly __prefKey: true };

export type PrefInfo = {
  /** The exact key, or for a family the prefix the rest is appended to. */
  key: string;
  family: boolean;
  store: 'local' | 'session';
  note: string;
};

const registry: PrefInfo[] = [];

const def = (key: string, store: PrefInfo['store'], note: string): PrefKey => {
  registry.push({ key, family: false, store, note });
  return key as PrefKey;
};

/** A family of keys that share a prefix, e.g. one per spec. */
const family = (prefix: string, store: PrefInfo['store'], note: string) => {
  registry.push({ key: prefix, family: true, store, note });
  return (rest: string | number): PrefKey => `${prefix}${rest}` as PrefKey;
};

/**
 * Every saved preference. `local` = localStorage, `session` = sessionStorage.
 * Keep each note to one line: what it holds, and its format when not obvious.
 */
export const PREF = {
  // Logs page (Meters.tsx, logs/*)
  logsMode: def('rf-logs-mode', 'local', 'Logs page: "pulls" or "trends".'),
  logsView: def(
    'rf-logs-view',
    'local',
    'Logs pane view: tables, timelines, events, queries.',
  ),
  logsTab: def(
    'rf-logs-tab',
    'local',
    'Logs pane meter tab (damage, taken, healing, ...).',
  ),
  logsZoom: def('rf-logs-zoom', 'local', 'Logs timeline zoom: "in" or "out".'),
  logsQueries: def(
    'rf-logs-queries',
    'local',
    'Saved Logs queries: JSON [{name, expr}].',
  ),
  logsNightView: def(
    'rf-logs-night-view',
    'local',
    'Night picker view: "pop" or "full".',
  ),
  logsNightZoom: def(
    'rf-logs-night-zoom',
    'local',
    'Night picker zoom: week, month or season.',
  ),
  logsNightDifficulty: def(
    'rf-logs-night-difficulty',
    'local',
    'Night picker difficulty filter ("All" or a name).',
  ),
  pullsFolded: def(
    'rf-pulls-folded',
    'local',
    'First Logs pane: pull list folded, "1"/"0".',
  ),
  pullsFoldedB: def(
    'rf-pulls-folded-b',
    'local',
    'Second (compare) Logs pane: pull list folded, "1"/"0".',
  ),
  logsSplit: def(
    'rf-logs-split',
    'session',
    'Logs page: second pane open, JSON boolean.',
  ),
  logsNight: def(
    'rf-logs-night',
    'session',
    'First Logs pane: picked night, JSON string.',
  ),
  logsNightB: def(
    'rf-logs-night-b',
    'session',
    'Second Logs pane: picked night, JSON string.',
  ),
  logsBoss: def(
    'rf-logs-boss',
    'session',
    'First Logs pane: picked boss, JSON string.',
  ),
  logsBossB: def(
    'rf-logs-boss-b',
    'session',
    'Second Logs pane: picked boss, JSON string.',
  ),
  logsPull: def(
    'rf-logs-pull',
    'session',
    'First Logs pane: picked pull, JSON string.',
  ),
  logsPullB: def(
    'rf-logs-pull-b',
    'session',
    'Second Logs pane: picked pull, JSON string.',
  ),
  logsPicked: def(
    'rf-logs-picked',
    'session',
    'First Logs pane: pulls picked to add up, JSON string[].',
  ),
  logsPickedB: def(
    'rf-logs-picked-b',
    'session',
    'Second Logs pane: pulls picked to add up, JSON string[].',
  ),
  analyzeRaider: def(
    'rf-analyze-raider',
    'local',
    'Analyze: the raider "me" (name).',
  ),
  analyzeLayout: family(
    'rf-analyze-layout-',
    'local',
    "Analyze: this PC's widget layout per spec id, JSON array. One per spec (about 40 at most).",
  ),
  wclReport: def(
    'rf-wcl-report',
    'local',
    'Warcraft Logs compare: last report code or link.',
  ),

  // Pull Desk (pulldesk/summary/*, PullDeskJournal.tsx; PullDeskPage.tsx
  // still reads its own three until its split lands)
  pulldeskSection: def(
    'rf-pulldesk-section',
    'local',
    'Pull Desk: last section.',
  ),
  pulldeskView: def('rf-pulldesk-view', 'local', 'Pull Desk: last view.'),
  pulldeskDifficulty: def(
    'rf-pulldesk-difficulty',
    'local',
    'Pull Desk: difficulty filter ("All" or a name).',
  ),
  pulldeskJournalBoss: def(
    'rf-pulldesk-journal-boss',
    'local',
    'Journal: last boss (encounter id).',
  ),
  pulldeskProgressionBoss: def(
    'rf-pulldesk-progression-boss',
    'local',
    'Progression: last boss, "encounterId:difficultyId".',
  ),
  pulldeskProgressionFilters: def(
    'rf-pulldesk-progression-filters',
    'local',
    'Progression: what is left out per boss and phase, JSON map (newest 100 kept).',
  ),
  pulldeskNightLeftOut: def(
    'rf-pulldesk-night-leftout',
    'local',
    'Night summary: raiders left out per night, JSON map (newest 60 nights kept).',
  ),

  // Top logs, trial
  topLogs: def(
    'rf-toplogs',
    'local',
    'Top logs: last boss, difficulty, spec and region, JSON object.',
  ),
  trialCharacter: def(
    'rf-trial-character',
    'local',
    'Time trial: last character name.',
  ),
  trialLineUp: def(
    'rf-trial-line-up',
    'local',
    'Time trial line-up: "start" or "phase".',
  ),

  // Watch live, spell timeline
  liveMuted: def(
    'rf-live-muted',
    'local',
    'Watch live: muted, "true"/"false".',
  ),
  liveVolume: def(
    'rf-live-volume',
    'local',
    'Watch live: volume 0 to 1, number as text.',
  ),
  liveLipSync: def(
    'rf-live-lipsync',
    'local',
    'Watch live: lip-sync on, "true"/"false".',
  ),
  timelineOpen: def(
    'rf-timeline-open',
    'local',
    'Spell timeline open, "true"/"false" (open when missing).',
  ),
  timelineHeight: def(
    'rf-timeline-height',
    'local',
    'Spell timeline height in px, number as text.',
  ),
  timelineHidden: def(
    'rf-timeline-hidden',
    'local',
    'Spell timeline rows hidden, JSON {rowKey: true}.',
  ),
  timelineHiddenSpells: def(
    'rf-timeline-hidden-spells',
    'local',
    'Spell timeline spells hidden, JSON number[].',
  ),

  // Strategy board (board/*)
  boardGuide: def(
    'rf-board-guide',
    'local',
    'Strategy board: last guide opened, "encounterId-difficultyId".',
  ),
  boardMine: def('rf-board-mine', 'local', 'Strategy board: "My jobs" is on.'),

  // Shell
  page: def(
    'rf-page',
    'session',
    'The page the window was on (name), so Ctrl+R comes back to it.',
  ),
  sidebarRail: def(
    'rf-sidebar-rail',
    'local',
    'Sidebar folded to icons in a wide window, "1"/"0".',
  ),
  sidebarRailNarrow: def(
    'rf-sidebar-rail-narrow',
    'local',
    'Sidebar folded to icons in a narrow window, "1"/"0".',
  ),
  // W7b: Updates page (updates/pulse.ts)
  updatesSeenAt: def(
    'rf-updates-seen-at',
    'session',
    'The addon update notice (its time, ms) already seen on the Updates page.',
  ),
  // W7d: test versions (updates/TestVersions.tsx)
  updatesTestVersions: def(
    'rf-updates-test-versions',
    'local',
    'Updates page: offer the owner test versions on this PC, "1"/"0".',
  ),
  // W7c: the owner's "Update server" button (updates/serverUpdate.ts)
  serverUpdateRun: def(
    'rf-server-update-run',
    'local',
    'A guild server update started from this PC and not finished yet, JSON {at, startedAt, to}.',
  ),
  // Wave 7: appearance (theme/appearance.ts)
  theme: def(
    'rf-theme',
    'local',
    'Appearance: colorway id (theme/colorways.ts COLORWAY_IDS).',
  ),
  glass: def(
    'rf-glass',
    'local',
    'Appearance: glass strength (rich, subtle, solid).',
  ),
  motion: def(
    'rf-motion',
    'local',
    'Appearance: motion (system, normal, reduced).',
  ),
  menuFold: family(
    'rf-menu-fold-',
    'local',
    'Sidebar section folded, "1"/"0", one per section (set in code).',
  ),
  showResets: def(
    'rf-show-resets',
    'local',
    'Show reset pulls in lists, "1"/"0".',
  ),
  dashboardSeen: def(
    'rf-dashboard-seen',
    'local',
    'When the Dashboard was last open (ms since 1970, as text).',
  ),
  serverNoticeDismissed: def(
    'rf-server-notice-dismissed',
    'local',
    '"serverVersion:neededVersion" whose "server needs an update" notice was dismissed.',
  ),
  coachLastChannel: def(
    'rf-coach-last-channel',
    'local',
    'Send to coach: last Discord channel id.',
  ),
  // Wave 1b: Ctrl+K palette (palette/CommandPalette.tsx)
  paletteRecent: def(
    'rf-palette-recent',
    'local',
    'Ctrl+K palette: JSON list of up to 8 recently opened item ids, newest first.',
  ),
  // Wave 2b: cooldown planner (plans/*)
  plansBoss: def(
    'rf-plans-boss',
    'local',
    'Cooldown plans: last boss opened, "encounterId-difficultyId".',
  ),
  plansView: def(
    'rf-plans-view',
    'local',
    'Cooldown plans: last view (timeline, grid, mine, versions).',
  ),
  plansHiddenCategories: def(
    'rf-plans-hidden-categories',
    'local',
    'Cooldown plans: JSON list of spell categories hidden by the filter chips.',
  ),
  // Wave 4: calendar (calendar/*)
  calendarTab: def(
    'rf-calendar-tab',
    'local',
    'Calendar: last tab (calendar, attendance, schedule).',
  ),
  calendarMonth: def(
    'rf-calendar-month',
    'session',
    'Calendar tab: the month shown (yyyy-mm-01), this window only.',
  ),
  calendarAttendanceRange: def(
    'rf-calendar-attendance-range',
    'local',
    'Calendar attendance: range (4w, 8w, season, custom).',
  ),
  calendarAttendanceCustom: def(
    'rf-calendar-attendance-custom',
    'local',
    'Calendar attendance: custom range, JSON {from, to} as yyyy-mm-dd.',
  ),
  calendarAttendanceSort: def(
    'rf-calendar-attendance-sort',
    'local',
    'Calendar attendance: player order (role, name, rate).',
  ),
  // Wave 5: loot (loot/*)
  lootTab: def(
    'rf-loot-tab',
    'local',
    'Loot: last tab (mine, team, ledger, settings).',
  ),
  // Wave 3: roster (roster/*)
  rosterTab: def(
    'rf-roster-tab',
    'local',
    'Roster: last tab (team, setups, report).',
  ),
  rosterSetupDifficulty: def(
    'rf-roster-setup-difficulty',
    'local',
    'Roster setups: last difficulty id opened.',
  ),
  rosterTeamFilter: def(
    'rf-roster-team-filter',
    'local',
    'Roster raid team: which characters the overview counts (mains, alts, all).',
  ),
  rosterReportView: def(
    'rf-roster-report-view',
    'local',
    'Roster report: last view (summary, gear, enchants, raid, mplus, data).',
  ),
  rosterReportFilters: def(
    'rf-roster-report-filters',
    'local',
    'Roster report: JSON of the filters (mains/alts, roles, group by).',
  ),
  // Wave 3: roster setups (roster/setups/*)
  rosterAutoComp: def(
    'rf-roster-autocomp',
    'local',
    'Roster setups: JSON of the AutoComp options (tanks, healers, keep current seats).',
  ),
  // Wave 3: roster, Raid team tab
  rosterTeamOverviewCollapsed: def(
    'rf-roster-team-overview-collapsed',
    'local',
    'Roster raid team: the overview card is folded to one line.',
  ),
};

/** Every key and family above, for the docs and the tests. */
export const PREF_REGISTRY: readonly PrefInfo[] = registry;

// ---------------------------------------------------------------------------
// Shape checks for getJson / getBoundedMap

export const isString = (v: unknown): v is string => typeof v === 'string';
export const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
export const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(isString);
export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// ---------------------------------------------------------------------------
// The store

export type PrefStore = {
  getString: (key: PrefKey, fallback: string) => string;
  /** False when it could not be saved. */
  setString: (key: PrefKey, value: string) => boolean;
  remove: (key: PrefKey) => boolean;
  /** "1" is true, anything else false; a missing key gives `fallback`. */
  getFlag: (key: PrefKey, fallback: boolean) => boolean;
  /** Saved as "1" / "0". */
  setFlag: (key: PrefKey, on: boolean) => boolean;
  /** The fallback unless the stored text is JSON that `isValid` accepts. */
  getJson: <T>(key: PrefKey, fallback: T, isValid: (v: unknown) => v is T) => T;
  setJson: (key: PrefKey, value: unknown) => boolean;
  /**
   * A JSON object whose values pass `isValue` (entries that don't are
   * dropped), keeping only the last `max` entries.
   */
  getBoundedMap: <V>(
    key: PrefKey,
    isValue: (v: unknown) => v is V,
    max: number,
  ) => Record<string, V>;
  /** Saves the last `max` entries of `map` (in object order). */
  setBoundedMap: (
    key: PrefKey,
    map: Record<string, unknown>,
    max: number,
  ) => boolean;
};

/**
 * Keeps the last `max` entries in object order (the order they were added;
 * keys that look like whole numbers always sort first, so use keys that
 * don't). To make an entry the newest, delete it and add it again.
 */
export const newestEntries = <V>(
  map: Record<string, V>,
  max: number,
): Record<string, V> => {
  const entries = Object.entries(map).filter(([k]) => k !== '__proto__');
  return Object.fromEntries(
    max <= 0 ? [] : entries.slice(Math.max(0, entries.length - max)),
  );
};

/** Reads storage lazily and inside try, since even touching it can throw. */
export const createPrefStore = (
  getStorage: () => Storage | undefined,
): PrefStore => {
  const read = (key: string): string | null => {
    try {
      return getStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const write = (key: string, value: string): boolean => {
    try {
      const storage = getStorage();
      if (!storage) return false;
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };
  const parse = (key: string): unknown => {
    const raw = read(key);
    if (raw === null) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  };

  return {
    getString: (key, fallback) => read(key) ?? fallback,
    setString: (key, value) => write(key, value),
    remove: (key) => {
      try {
        const storage = getStorage();
        if (!storage) return false;
        storage.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
    getFlag: (key, fallback) => {
      const raw = read(key);
      return raw === null ? fallback : raw === '1';
    },
    setFlag: (key, on) => write(key, on ? '1' : '0'),
    getJson: (key, fallback, isValid) => {
      const value = parse(key);
      return value !== undefined && isValid(value) ? value : fallback;
    },
    setJson: (key, value) => {
      try {
        const text = JSON.stringify(value);
        return text === undefined ? false : write(key, text);
      } catch {
        return false;
      }
    },
    getBoundedMap: (key, isValue, max) => {
      const value = parse(key);
      if (!isPlainObject(value)) return {};
      const kept: Record<string, never> = {};
      Object.entries(value).forEach(([k, v]) => {
        if (k !== '__proto__' && isValue(v)) {
          (kept as Record<string, unknown>)[k] = v;
        }
      });
      return newestEntries(kept, max) as Record<string, never>;
    },
    setBoundedMap: (key, map, max) => {
      try {
        return write(key, JSON.stringify(newestEntries(map, max)));
      } catch {
        return false;
      }
    },
  };
};

/** localStorage: kept across restarts. */
export const local = createPrefStore(() => window.localStorage);
/** sessionStorage: this window only; a reload keeps it. */
export const session = createPrefStore(() => window.sessionStorage);
