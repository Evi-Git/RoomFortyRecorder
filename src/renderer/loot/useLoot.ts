// [RoomFortyRecorder] Hooks every Loot tab uses (wave 5): the live Loot
// settings, one card's wishlist, the season's loot table, and who "I" am
// (my roster card, my characters and what I may do).
import React from 'react';
import { useSharedDoc, SharedDoc } from '../plans/usePlanDoc';
import { allows, usePermissions } from '../usePermissions';
import { useRosterDoc, useRosterMe, RosterMe } from '../roster/useRoster';
import type { RosterData } from '../roster/model';
import {
  EMPTY_SETTINGS,
  EMPTY_WISHLIST,
  LOOT_TYPE,
  LootSettings,
  LootTable,
  SETTINGS_ID,
  WISHLIST_TYPE,
  WishlistData,
  cidsOf,
  myLootPid,
} from './model';

export { cidsOf, myLootPid };
import { getLootTable } from './api';

/** `loot/settings`, live (defaults until an officer first saves). */
export const useLootSettings = (enabled = true): SharedDoc<LootSettings> =>
  useSharedDoc<LootSettings>(
    LOOT_TYPE,
    enabled ? SETTINGS_ID : null,
    EMPTY_SETTINGS,
  );

/** `wishlist/<pid>`, live. null = none open. */
export const useWishlistDoc = (pid: string | null): SharedDoc<WishlistData> =>
  useSharedDoc<WishlistData>(WISHLIST_TYPE, pid, EMPTY_WISHLIST);

export type LootMe = RosterMe & {
  lootView: boolean;
  lootEdit: boolean;
  /** My roster card's player id, or null (no claimed card yet). */
  pid: string | null;
  /** My card's characters (roster ids), mains first. */
  cids: string[];
};

/** Who I am on the Loot page, from the roster and my permissions. */
export const useLootMe = (team: SharedDoc<RosterData>): LootMe => {
  const permissions = usePermissions();
  const me = useRosterMe();
  const pid = React.useMemo(
    () => myLootPid(team.data.players, me.discordId),
    [team.data.players, me.discordId],
  );
  const cids = React.useMemo(() => cidsOf(team.data, pid), [team.data, pid]);
  return {
    ...me,
    lootView: allows(permissions, 'lootView'),
    lootEdit: allows(permissions, 'lootEdit'),
    pid,
    cids,
  };
};

/**
 * Changes when the account or what it may see changes (sign-in, another
 * account, lost rights, View As): rows already fetched are then stale.
 */
export const useViewerKey = (me: LootMe): string => {
  const viewAs = usePermissions()?.viewAs ?? '';
  return `${me.discordId}:${me.lootEdit}:${viewAs}`;
};

/** The team document for Loot (cards and characters). */
export const useLootTeam = (enabled: boolean) => useRosterDoc(enabled);

export type LootTableState = {
  status: 'loading' | 'ready' | 'failed';
  table: LootTable | null;
  error: string | null;
  /** 404: the guild server is older than wave 5. */
  outdated: boolean;
  reload: (refresh?: boolean) => void;
};

const PENDING_RETRY_MS = 4000;
const PENDING_TRIES = 15;

type TableState = Omit<LootTableState, 'reload'>;

/** One GET /loot/table, then again while `pending > 0` (if still current). */
const fetchTable = (
  isCurrent: () => boolean,
  setState: React.Dispatch<React.SetStateAction<TableState>>,
  refresh: boolean,
  tries: number,
) => {
  getLootTable(refresh)
    .then((r) => {
      if (!isCurrent()) return;
      if (!r.ok) {
        setState((s) => ({
          status: s.table ? 'ready' : 'failed',
          table: s.table,
          error: r.error,
          outdated: r.status === 404,
        }));
        return;
      }
      setState({
        status: 'ready',
        table: r.data,
        error: null,
        outdated: false,
      });
      if (r.data.pending > 0 && tries < PENDING_TRIES) {
        window.setTimeout(() => {
          if (isCurrent()) fetchTable(isCurrent, setState, false, tries + 1);
        }, PENDING_RETRY_MS);
      }
    })
    .catch(() => {});
};

/**
 * GET /loot/table. While the server is still fetching bosses or items
 * (`pending > 0`) it asks again every few seconds, a limited number of times.
 */
export const useLootTable = (enabled: boolean): LootTableState => {
  const [state, setState] = React.useState<TableState>({
    status: 'loading',
    table: null,
    error: null,
    outdated: false,
  });
  const generation = React.useRef(0);
  const load = React.useCallback((refresh = false) => {
    generation.current += 1;
    const mine = generation.current;
    fetchTable(() => mine === generation.current, setState, refresh, 0);
  }, []);
  React.useEffect(() => {
    if (!enabled) return undefined;
    load();
    return () => {
      generation.current += 1;
    };
  }, [enabled, load]);
  return { ...state, reload: load };
};
