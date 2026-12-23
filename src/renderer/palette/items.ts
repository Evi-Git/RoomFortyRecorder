/**
 * [RoomFortyRecorder] What the Ctrl+K palette can open, and how a typed
 * query turns into the list. Pure (the palette component supplies the
 * permissions, language, boss list and recent ids), tested in
 * src/__tests__/renderer/palette-items.test.ts.
 *
 * Groups, in this order: Pages, Bosses, Settings, Actions. Pages come from
 * `nav/destinations.ts`, so a page added there shows up here by itself.
 */
import {
  Cog,
  Download,
  LucideIcon,
  Mic,
  Radio,
  ScrollText,
  Swords,
  Trophy,
} from 'lucide-react';
import { Pages } from 'main/types';
import { Language } from 'localisation/phrases';
import { shortNight } from '../clock';
import { allows, Permissions } from '../usePermissions';
import {
  destinationLabel,
  DestinationGroup,
  visibleDestinations,
} from '../nav/destinations';
import type { GoTo } from '../nav/goTo';
import type { SettingsSection } from '../nav/targets';
import type { BossEntry } from './bossModel';
import { matchItem, Range } from './match';

export type ItemGroup = 'pages' | 'bosses' | 'settings' | 'actions';

export const GROUP_ORDER: ItemGroup[] = [
  'pages',
  'bosses',
  'settings',
  'actions',
];

export const GROUP_LABEL: Record<ItemGroup, string> = {
  pages: 'Pages',
  bosses: 'Bosses',
  settings: 'Settings',
  actions: 'Actions',
};

export type RunOptions = {
  newTab?: boolean;
  /** Shows a short message (actions that finish somewhere else). */
  notify?: (title: string, description?: string) => void;
};

export type PaletteItem = {
  /** Stable (saved in "recently opened"). */
  id: string;
  title: string;
  group: ItemGroup;
  /** Where it opens, muted on the right. */
  hint: string;
  keywords: string[];
  icon?: LucideIcon;
  /** Opens it (or does it). `goTo` is the app's one way to navigate. */
  run: (goTo: GoTo, options: RunOptions) => void;
};

const ipc = () => window.electron.ipcRenderer;

const PAGE_HINT: Record<DestinationGroup, string> = {
  home: 'Page',
  raid: 'Raid',
  review: 'Review',
  media: 'Media',
  setup: 'Setup',
};

type SettingsEntry = {
  tab: SettingsSection;
  title: string;
  /** The words a raider would type. Shown as "· word" when one matches. */
  keywords: string[];
};

// What each Settings tab holds (SettingsPage.tsx and the components in it).
export const SETTINGS_ENTRIES: SettingsEntry[] = [
  {
    tab: 'application',
    title: 'Settings › Application',
    keywords: [
      'Recordings folder',
      'Storage',
      'Storage space',
      'Disk space',
      'Buffer folder',
      'Start with Windows',
      'Start minimized',
      'Close to tray',
      'Minimize to tray',
      'Language',
      'Hide empty categories',
    ],
  },
  {
    tab: 'game',
    title: 'Settings › Game',
    keywords: [
      'Combat log folder',
      'WoW folder',
      'Retail',
      'Retail PTR',
      'Classic',
      'Classic Era',
      'Record raids',
      'Record Mythic+',
      'Minimum fight length',
      'Minimum raid difficulty',
      'Minimum keystone level',
      'Extra recording time',
      'Hotkey',
      'Manual recording hotkey',
      'Sound alert',
    ],
  },
  {
    tab: 'pro',
    title: 'Settings › Cloud',
    keywords: [
      'Pro',
      'Upload',
      'Limit upload speed',
      'What to upload',
      'Character filters',
      'Discord',
      'Account',
      'Sign in',
      'Guild',
      'Cloud playback',
      'Storage',
    ],
  },
];

/** Scene settings the raider looks for by name (they live on the Scene page). */
const SCENE_ITEM = (): PaletteItem => ({
  id: 'scene:audio',
  title: 'Scene › Microphone and speakers',
  group: 'settings',
  hint: 'Scene',
  keywords: [
    'Mic',
    'Audio',
    'Speakers',
    'Push to talk',
    'Audio suppression',
    'Video encoder',
    'Quality',
    'FPS',
    'Monitor',
    'Chat overlay',
  ],
  icon: Mic,
  run: (goTo, { newTab }) => goTo({ page: Pages.SceneEditor }, { newTab }),
});

export type BuildInput = {
  permissions: Permissions | null;
  language: Language;
  bosses: BossEntry[];
};

export const buildItems = ({
  permissions,
  language,
  bosses,
}: BuildInput): PaletteItem[] => {
  const items: PaletteItem[] = [];

  visibleDestinations(permissions).forEach((d) => {
    items.push({
      id: `page:${d.id}`,
      title: destinationLabel(d, language),
      group: 'pages',
      hint: PAGE_HINT[d.group],
      keywords: [d.label, ...d.keywords],
      icon: d.icon,
      run: (goTo, { newTab }) => goTo(d.to, { newTab }),
    });
  });

  if (allows(permissions, 'analysisView')) {
    bosses.forEach((b) => {
      if (b.night) {
        const { night, pullId } = b;
        items.push({
          id: `boss:pulls:${b.encounterId}`,
          title: `${b.name} pulls`,
          group: 'bosses',
          hint: `Dashboard · ${shortNight(night)}`,
          keywords: [],
          icon: Swords,
          run: (goTo, { newTab }) =>
            goTo(
              {
                page: Pages.PullDesk,
                target: pullId ? { night, pullId } : { night },
              },
              { newTab },
            ),
        });
      }
      items.push({
        id: `boss:top:${b.encounterId}`,
        title: `${b.name} top logs`,
        group: 'bosses',
        hint: `Top logs · ${b.difficultyId === 15 ? 'Heroic' : 'Mythic'}`,
        keywords: [],
        icon: Trophy,
        run: (goTo, { newTab }) =>
          goTo(
            {
              page: Pages.TopLogs,
              target: {
                encounterId: b.encounterId,
                difficultyId: b.difficultyId,
              },
            },
            { newTab },
          ),
      });
      if (b.night && b.pullId) {
        const { night, pullId } = b;
        items.push({
          id: `boss:logs:${b.encounterId}`,
          title: `${b.name} last pull in Logs`,
          group: 'bosses',
          hint: `Logs · ${shortNight(night)}`,
          keywords: [],
          icon: ScrollText,
          // A pull always opens in a new Logs tab (goTo).
          run: (goTo) => goTo({ page: Pages.Logs, target: { night, pullId } }),
        });
      }
    });
  }

  SETTINGS_ENTRIES.forEach((s) => {
    items.push({
      id: `settings:${s.tab}`,
      title: s.title,
      group: 'settings',
      hint: 'Settings',
      keywords: s.keywords,
      icon: Cog,
      run: (goTo, { newTab }) =>
        goTo({ page: Pages.Settings, target: { tab: s.tab } }, { newTab }),
    });
  });
  items.push(SCENE_ITEM());

  items.push({
    id: 'action:update',
    title: 'Check for updates',
    group: 'actions',
    hint: 'Action',
    keywords: ['update', 'upgrade', 'new version', 'version'],
    icon: Download,
    run: (_goTo, { notify }) => {
      notify?.('Checking for updates…');
      ipc()
        .invoke('checkForUpdates', [])
        .then((status) => {
          const s = status as { state?: string; message?: string } | undefined;
          if (s?.state === 'upToDate') notify?.('You have the latest version');
          else if (s?.state === 'error')
            notify?.('Update check failed', s.message);
          else if (s?.state === 'ready')
            notify?.('An update is ready', 'Restart from the Updates page.');
          else if (s?.state === 'downloading')
            notify?.('Downloading the update');
        })
        .catch(() => notify?.('Update check failed'));
    },
  });
  items.push({
    id: 'action:golive',
    title: 'Go live',
    group: 'actions',
    hint: 'Action',
    keywords: ['stream', 'broadcast', 'live', 'share my screen'],
    icon: Radio,
    // One call, like the Go live button; never stops a stream that is on.
    run: (_goTo, { notify }) => {
      ipc()
        .invoke('liveStreamGetState', [])
        .then((state) => {
          const status = (state as { status?: string } | undefined)?.status;
          if (status && status !== 'off' && status !== 'error') {
            notify?.('You are already live');
            return undefined;
          }
          return ipc()
            .invoke('liveStreamToggle', [])
            .then((after) => {
              const a = after as
                | { status?: string; error?: string }
                | undefined;
              if (a?.status === 'error') notify?.('Could not go live', a.error);
            });
        })
        .catch(() => notify?.('Could not start the stream'));
    },
  });

  return items;
};

export type ResultItem = {
  item: PaletteItem;
  ranges: Range[];
  /** The keyword that carried the match (shown as "· keyword"). */
  keyword?: string;
};

export type ResultGroup = {
  /** 'recent' only on an empty query. */
  key: ItemGroup | 'recent';
  label: string;
  rows: ResultItem[];
};

export const MAX_RESULTS = 50;
export const MAX_RECENT = 8;

/** The list for a query (empty query: recent ids first, then the pages). */
export const search = (
  items: PaletteItem[],
  query: string,
  recentIds: string[] = [],
): ResultGroup[] => {
  if (!query.trim()) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const recent = recentIds
      .map((id) => byId.get(id))
      .filter((i): i is PaletteItem => Boolean(i))
      .slice(0, MAX_RECENT);
    const seen = new Set(recent.map((i) => i.id));
    const groups: ResultGroup[] = [];
    if (recent.length)
      groups.push({
        key: 'recent',
        label: 'Recently opened',
        rows: recent.map((item) => ({ item, ranges: [] })),
      });
    const pages = items.filter((i) => i.group === 'pages' && !seen.has(i.id));
    if (pages.length)
      groups.push({
        key: 'pages',
        label: GROUP_LABEL.pages,
        rows: pages.map((item) => ({ item, ranges: [] })),
      });
    return groups;
  }

  const scored = items
    .map((item, order) => ({
      item,
      order,
      m: matchItem(query, item.title, item.keywords),
    }))
    .filter((r) => r.m !== null)
    .sort((a, b) => (b.m?.score ?? 0) - (a.m?.score ?? 0) || a.order - b.order)
    .slice(0, MAX_RESULTS);

  return GROUP_ORDER.map((key) => ({
    key,
    label: GROUP_LABEL[key],
    rows: scored
      .filter((r) => r.item.group === key)
      .map((r) => ({
        item: r.item,
        ranges: r.m?.ranges ?? [],
        keyword: r.m?.keyword,
      })),
  })).filter((g) => g.rows.length);
};

/** The rows in the order they show (for arrow keys). */
export const flatten = (groups: ResultGroup[]) => groups.flatMap((g) => g.rows);

/** Pushes `id` to the front of the recent list (no repeats, at most 8). */
export const pushRecent = (recent: string[], id: string) =>
  [id, ...recent.filter((r) => r !== id)].slice(0, MAX_RECENT);
