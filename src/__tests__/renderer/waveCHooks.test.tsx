/** @jest-environment jsdom */

import React from 'react';
import zlib from 'node:zlib';
import { Blob as NodeBlob } from 'node:buffer';
import {
  DecompressionStream,
  TransformStream,
  TextDecoderStream,
} from 'node:stream/web';
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import type { PullMeta } from '../../renderer/logs/store';
import type { AdminData } from '../../renderer/admin/useAdminData';
import type { MemberRow } from '../../renderer/admin/model';

Object.assign(globalThis, {
  Blob: NodeBlob,
  DecompressionStream,
  TransformStream,
  TextDecoderStream,
});

const mockInvoke = jest.fn();
const mockAdminCall = jest.fn();

jest.mock('../../renderer/admin/api', () => ({
  call: (...args: unknown[]) => mockAdminCall(...args),
}));

const installElectron = () => {
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
      on: () => () => {},
      sendMessage: () => {},
    },
  };
};

describe('Wave C High-fix regressions (C6)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installElectron();
  });

  test('usePullStores transitions immediately to loading=true on retry() and recovers', async () => {
    const { usePullStores } = await import('../../renderer/logs/load');
    const meta: PullMeta = {
      id: 'pull-retry-test',
      label: 'Pull 1',
      encounterId: 3000,
      difficultyId: 16,
      startedAt: 1700000000000,
      result: '50%',
    };

    let resolveRetry: ((v: unknown) => void) | null = null;
    mockInvoke
      .mockResolvedValueOnce({ ok: false, error: 'temporary outage' })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );

    const { result } = renderHook(() => usePullStores([meta]));
    expect(result.current.loading).toBe(true);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.errors['pull-retry-test']).toMatch(
      /temporary outage/,
    );

    // Calling retry() must immediately show loading=true and clear old errors.
    act(() => {
      result.current.retry();
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.errors).toEqual({});

    // Settle the retry IPC call cleanly so no pending promise leaks.
    const gz = zlib.gzipSync(
      '1/1/2026 20:00:00.000  ENCOUNTER_START,3000,"Test Boss",16,20,1\n1/1/2026 20:00:10.000  ENCOUNTER_END,3000,"Test Boss",16,20,0\n',
    );
    await act(async () => {
      resolveRetry?.({
        ok: true,
        data: { bytes: new Uint8Array(gz) },
      });
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.errors).toEqual({});
    expect(result.current.stores).toHaveLength(1);
  });

  test('MemberDrawer override queue recovers after a rejected call', async () => {
    const { MemberDrawer } = await import('../../renderer/admin/MemberDrawer');
    const member: MemberRow = {
      discordId: '12345',
      userName: 'RaiderOne',
      lastLogin: Math.floor(Date.now() / 1000),
      roles: ['Raider'],
      owner: false,
      signedOut: false,
      lastSeenAt: Date.now(),
      appVersion: '1.9.183',
      characters: [],
      overrides: {},
      buckets: ['raider'],
    };

    const updatedMember: MemberRow = {
      ...member,
      overrides: { analysisView: true },
    };

    const loadMembers = jest.fn(async () => {});
    const setMemberRow = jest.fn();
    const data: AdminData = {
      perms: {
        kind: 'ready',
        data: {
          version: 2,
          capabilities: [
            {
              key: 'analysisView',
              label: 'See Analysis',
              group: 'Analysis',
              help: 'View analysis',
            },
          ],
          buckets: [
            {
              id: 'raider',
              name: 'Raider',
              rank: 1,
              grants: [],
            },
          ],
          roleMap: {},
          roles: [],
          roleError: '',
          customized: false,
          updatedAt: null,
          updatedBy: null,
        },
      },
      members: {
        rows: [member],
        error: '',
        unavailable: false,
        now: Math.floor(Date.now() / 1000),
      },
      live: null,
      loadPerms: jest.fn(async () => {}),
      loadMembers,
      setPermsData: jest.fn(),
      setMemberRow,
      patchMemberRow: jest.fn(),
    };

    mockAdminCall
      .mockRejectedValueOnce(new Error('IPC disconnected'))
      .mockResolvedValueOnce({ ok: true, data: updatedMember });

    const { getByRole, findByRole } = render(
      <MemberDrawer
        member={member}
        data={data}
        newest="1.9.183"
        newestAddon="0.2.6"
        now={Math.floor(Date.now() / 1000)}
        onClose={() => {}}
        onReturnFocus={() => {}}
      />,
    );

    const allowRadio = getByRole('radio', { name: 'Allow' });

    // First click rejects: must surface error and call loadMembers without poisoning queue.
    fireEvent.click(allowRadio);
    const alert = await findByRole('alert');
    expect(alert.textContent).toMatch(/IPC disconnected/);
    expect(loadMembers).toHaveBeenCalledTimes(1);

    // Second click must still run through the queue and succeed.
    fireEvent.click(allowRadio);
    await waitFor(() => {
      expect(mockAdminCall).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(setMemberRow).toHaveBeenCalledWith(updatedMember);
    });
  });
});
