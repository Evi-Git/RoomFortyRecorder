// [RoomFortyRecorder] Hooks every Roster tab uses (wave 3): the live team
// document, a live setup document, the team report and who "I" am.
import React from 'react';
import { useSharedDoc, SharedDoc } from '../plans/usePlanDoc';
import { allows, usePermissions } from '../usePermissions';
import { subscribeLive } from '../liveEvents';
import { TabContext } from '../tabs/tabs';
import {
  EMPTY_ROSTER,
  EMPTY_SETUP,
  ROSTER_ID,
  ROSTER_TYPE,
  RosterData,
  RosterReport,
  SETUP_TYPE,
  SetupData,
} from './model';
import { getRosterReport } from './api';

/**
 * The raid team (`roster/team`), live. `enabled` false (the rank can't see
 * the roster) neither loads nor polls it.
 */
export const useRosterDoc = (enabled = true): SharedDoc<RosterData> =>
  useSharedDoc<RosterData>(
    ROSTER_TYPE,
    enabled ? ROSTER_ID : null,
    EMPTY_ROSTER,
  );

/** One setup (`setup/<difficultyId>-<week>`), live. null = none open. */
export const useSetupDoc = (id: string | null): SharedDoc<SetupData> =>
  useSharedDoc<SetupData>(SETUP_TYPE, id, EMPTY_SETUP);

export type RosterMe = {
  /** The signed-in member's Discord id (null until known). */
  discordId: string | null;
  userName: string;
  /** Their linked characters (members.mjs), for "add my characters". */
  characters: { name: string; realm: string }[];
  rosterView: boolean;
  rosterEdit: boolean;
  /** Plans too: the setup's CD links open them. */
  planView: boolean;
  /**
   * The last ask got no answer and we don't know who this is: `characters`
   * being empty says nothing. "Signed out" counts too, as that is also the
   * answer while the sign-in is only being checked again.
   */
  failed: boolean;
  /** No answer yet: nothing to say about who this is, not even a failure. */
  loading: boolean;
  /** Ask again. */
  reload: () => void;
};

type MeAnswer =
  | {
      ok: true;
      data: {
        discordId?: string;
        userName?: string;
        characters?: { name: string; realm?: string }[];
      };
    }
  | { ok: false; signedOut?: boolean };

const ipc = window.electron.ipcRenderer;

/** Who I am (GET /members/me) and what I may do on the Roster page. */
export const useRosterMe = (): RosterMe => {
  const permissions = usePermissions();
  const [me, setMe] = React.useState<{
    discordId: string | null;
    userName: string;
    characters: { name: string; realm: string }[];
  }>({ discordId: null, userName: '', characters: [] });
  const [failed, setFailed] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  // Has the server told us who this is, since the last sign-out?
  const known = React.useRef(false);
  const generation = React.useRef(0);
  const load = React.useCallback(() => {
    generation.current += 1;
    const mine = generation.current;
    (ipc.invoke('pullDesk', [{ action: 'membersMe' }]) as Promise<MeAnswer>)
      .then((r) => {
        if (mine !== generation.current) return;
        setLoading(false);
        if (!r.ok) {
          if (r.signedOut) {
            known.current = false;
            setMe({ discordId: null, userName: '', characters: [] });
          }
          setFailed(!known.current);
          return;
        }
        known.current = true;
        setFailed(false);
        setMe({
          discordId: r.data.discordId ?? null,
          userName: r.data.userName ?? '',
          characters: (r.data.characters ?? []).map((c) => ({
            name: c.name,
            realm: c.realm ?? '',
          })),
        });
      })
      .catch(() => {
        if (mine !== generation.current) return;
        setLoading(false);
        setFailed(!known.current);
      });
  }, []);
  // Load now, whenever the permissions change (sign-in, another account, View
  // As) and on the server's live events that can change who I am.
  React.useEffect(() => {
    load();
    return () => {
      generation.current += 1;
    };
  }, [load, permissions]);
  React.useEffect(
    () =>
      subscribeLive(({ event }) => {
        if (
          event === 'resync' ||
          event === 'characters' ||
          event === 'signedOut'
        )
          load();
      }),
    [load],
  );
  return {
    ...me,
    failed,
    loading,
    reload: load,
    rosterView: allows(permissions, 'rosterView'),
    rosterEdit: allows(permissions, 'rosterEdit'),
    planView: allows(permissions, 'planView'),
  };
};

export type ReportState = {
  status: 'loading' | 'ready' | 'failed';
  error: string | null;
  report: RosterReport | null;
  reload: () => void;
};

/**
 * The team report. Loads when the tab shows, again on the server's
 * `rosterReport` live event (a refresh finished) and when asked.
 */
export const useRosterReport = (): ReportState => {
  const { active } = React.useContext(TabContext);
  const [state, setState] = React.useState<Omit<ReportState, 'reload'>>({
    status: 'loading',
    error: null,
    report: null,
  });
  const generation = React.useRef(0);

  const load = React.useCallback(async () => {
    generation.current += 1;
    const mine = generation.current;
    const answer = await getRosterReport();
    if (mine !== generation.current) return;
    if (answer.ok)
      setState({ status: 'ready', error: null, report: answer.data });
    else
      setState((old) =>
        old.report
          ? old
          : { status: 'failed', error: answer.error, report: null },
      );
  }, []);

  React.useEffect(() => {
    if (!active) return undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() only sets state after awaiting the IPC answer
    load();
    return subscribeLive(({ event }) => {
      if (event === 'rosterReport' || event === 'resync') load();
    });
  }, [active, load]);

  return { ...state, reload: load };
};
