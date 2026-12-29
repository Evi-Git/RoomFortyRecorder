/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';
import type { AddonSyncStatus } from '../../main/addon/types';

const mockToast = jest.fn();
jest.mock('../../renderer/components/Toast/useToast', () => ({
  toast: (...args: unknown[]) => mockToast(...args),
}));

const makeStatus = (
  addonNotice: AddonSyncStatus['addonNotice'],
): AddonSyncStatus =>
  ({
    state: 'synced',
    autoSync: true,
    addons: [],
    addonUpdate: {
      source: 'download',
      downloadedVersion: '0.2.1',
      checking: false,
      lastCheckedAt: null,
      error: null,
      needsToolkit: null,
    },
    addonNotice,
  }) as unknown as AddonSyncStatus;

describe('AddonUpdateNotice', () => {
  test('one toast per addon version change, saying /reload or restart', async () => {
    let push: ((...args: unknown[]) => void) | null = null;
    (window as unknown as { electron: unknown }).electron = {
      ipcRenderer: {
        invoke: () => Promise.resolve({ ok: true, data: makeStatus(null) }),
        on: (channel: string, fn: (...args: unknown[]) => void) => {
          if (channel === 'addonSyncState') push = fn;
          return () => {};
        },
        sendMessage: () => {},
      },
    };
    const { resetAddonSyncForTests } = await import(
      '../../renderer/addon/useAddonSync'
    );
    const { default: AddonUpdateNotice, resetAddonUpdateNoticeForTests } =
      await import('../../renderer/addon/AddonUpdateNotice');
    resetAddonSyncForTests();
    resetAddonUpdateNoticeForTests();

    const view = render(<AddonUpdateNotice />);
    expect(mockToast).not.toHaveBeenCalled();

    const notice = {
      from: '0.2.0',
      to: '0.2.1',
      needsGameRestart: false,
      at: 1000,
    };
    act(() => push?.(makeStatus(notice)));
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenLastCalledWith({
      title: 'Toolkit addon updated to v0.2.1',
      description: 'Type /reload in WoW to load it.',
    });

    // Other status pushes and a remount don't repeat it.
    act(() => push?.(makeStatus({ ...notice })));
    view.unmount();
    render(<AddonUpdateNotice />);
    expect(mockToast).toHaveBeenCalledTimes(1);

    act(() =>
      push?.(
        makeStatus({
          from: '0.2.1',
          to: '0.3.0',
          needsGameRestart: true,
          at: 2000,
        }),
      ),
    );
    expect(mockToast).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenLastCalledWith({
      title: 'Toolkit addon updated to v0.3.0',
      description: 'Restart WoW to load it. /reload is not enough this time.',
    });
  });

  test('the same addon version again means only the sounds changed', async () => {
    const { addonNoticeText } = await import(
      '../../renderer/addon/AddonUpdateNotice'
    );
    expect(
      addonNoticeText({
        from: '0.2.10',
        to: '0.2.10',
        needsGameRestart: true,
        at: 1,
      }),
    ).toEqual({
      title: 'Toolkit sounds updated',
      description: 'Restart WoW to load it. /reload is not enough this time.',
    });
  });
});
