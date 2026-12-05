import React from 'react';
import { subscribeLive, LiveStatus } from '../liveEvents';
import { call, isNotFound } from './api';
import {
  reconnected,
  type Bucket,
  type Capability,
  type GuildRole,
  type MemberRow,
} from './model';

/**
 * [RoomFortyRecorder] What the Admin tabs share: the ranks table (server v2),
 * the members list and the live channel. Each answer is kept only if it is
 * the latest one asked for, and a refetch keeps the old rows on screen.
 */

export type PermissionsV2 = {
  version: 2;
  capabilities: Capability[];
  buckets: Bucket[];
  roleMap: Record<string, string>;
  /** Roles that add a rank for people already in but let nobody sign in. */
  grantOnly?: Record<string, string>;
  roles: GuildRole[];
  roleError: string;
  customized: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
};

export type PermsState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: PermissionsV2 }
  /** The server answered the old (grants x roles) table. */
  | { kind: 'old' }
  | { kind: 'error'; error: string };

export type MembersState = {
  rows: MemberRow[] | null;
  error: string;
  /** Older server: no members route at all. */
  unavailable: boolean;
  /** The server's clock (epoch seconds) when the list was made. */
  now: number | null;
};

const isV2 = (data: unknown): data is PermissionsV2 =>
  Boolean(data) && (data as { version?: unknown }).version === 2;

export const useAdminData = () => {
  const [perms, setPerms] = React.useState<PermsState>({ kind: 'loading' });
  const [members, setMembers] = React.useState<MembersState>({
    rows: null,
    error: '',
    unavailable: false,
    now: null,
  });
  const [live, setLive] = React.useState<LiveStatus | null>(null);
  const liveRef = React.useRef<LiveStatus | null>(null);
  const permsSeq = React.useRef(0);
  const membersSeq = React.useRef(0);

  const loadPerms = React.useCallback(async () => {
    permsSeq.current += 1;
    const mine = permsSeq.current;
    const response = await call<unknown>({ action: 'permissions' });
    if (mine !== permsSeq.current) return;
    if (!response.ok) setPerms({ kind: 'error', error: response.error });
    else if (isV2(response.data))
      setPerms({ kind: 'ready', data: response.data });
    else setPerms({ kind: 'old' });
  }, []);

  const loadMembers = React.useCallback(async () => {
    membersSeq.current += 1;
    const mine = membersSeq.current;
    const response = await call<{ now?: number; members: MemberRow[] }>({
      action: 'permissionMembers',
    });
    if (mine !== membersSeq.current) return;
    if (response.ok) {
      setMembers({
        rows: response.data.members,
        error: '',
        unavailable: false,
        now: response.data.now ?? null,
      });
    } else if (isNotFound(response.error)) {
      setMembers((prev) => ({ ...prev, unavailable: true }));
    } else {
      setMembers((prev) => ({ ...prev, error: response.error }));
    }
  }, []);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the tables once the page opens
    loadPerms();
    loadMembers();
  }, [loadPerms, loadMembers]);

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    call<LiveStatus>({ action: 'liveStatus' }).then((response) => {
      if (cancelled || !response.ok) return;
      liveRef.current = response.data;
      setLive(response.data);
    });
    const unsubscribe = subscribeLive(({ event, data }) => {
      if (event === 'liveStatus') {
        const next = data as LiveStatus;
        const again = reconnected(liveRef.current, next);
        liveRef.current = next;
        setLive(next);
        // Events missed while the stream was down: read everything again.
        if (again) {
          loadPerms();
          loadMembers();
        }
      } else if (event === 'resync') {
        loadPerms();
        loadMembers();
      } else if (event === 'members' || event === 'permissions') {
        // Presence flaps in bursts: one refetch per half second at most.
        clearTimeout(timer);
        timer = setTimeout(() => {
          loadMembers();
        }, 500);
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [loadMembers, loadPerms]);

  /** Shows a saved answer without asking again. */
  const setPermsData = React.useCallback((data: PermissionsV2) => {
    permsSeq.current += 1;
    setPerms({ kind: 'ready', data });
  }, []);

  /** Replaces one member's row (the server's answer to an edit). */
  const setMemberRow = React.useCallback((row: MemberRow) => {
    setMembers((prev) =>
      prev.rows
        ? {
            ...prev,
            rows: prev.rows.map((m) =>
              m.discordId === row.discordId ? row : m,
            ),
          }
        : prev,
    );
  }, []);

  /** Patches fields on one member's row without overwriting concurrent updates. */
  const patchMemberRow = React.useCallback(
    (discordId: string, patch: Partial<MemberRow>) => {
      setMembers((prev) =>
        prev.rows
          ? {
              ...prev,
              rows: prev.rows.map((m) =>
                m.discordId === discordId ? { ...m, ...patch } : m,
              ),
            }
          : prev,
      );
    },
    [],
  );

  return {
    perms,
    members,
    live,
    loadPerms,
    loadMembers,
    setPermsData,
    setMemberRow,
    patchMemberRow,
  };
};

export type AdminData = ReturnType<typeof useAdminData>;
