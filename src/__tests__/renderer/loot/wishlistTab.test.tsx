/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import MyWishlistTab from '../../../renderer/loot/mine/MyWishlistTab';

let pending = 0;

jest.mock('../../../renderer/loot/context', () => ({
  useLootContext: () => ({
    team: {
      data: { chars: { c1: { name: 'Tester', realm: 'Area52', class: '' } } },
    },
    settings: { data: { contents: {} } },
    table: {
      status: 'ready',
      table: {
        pending,
        raids: [
          {
            id: 1,
            name: 'Raid',
            bosses: [
              { journalId: 2, encounterId: null, name: 'Boss', items: null },
            ],
          },
        ],
      },
    },
    me: { pid: 'p1', cids: ['c1'] },
  }),
}));
jest.mock('../../../renderer/loot/useLoot', () => ({
  useWishlistDoc: () => ({ status: 'ready', data: { chars: {} } }),
  useViewerKey: () => 'viewer',
}));
jest.mock('../../../renderer/usePermissions', () => ({
  refreshPermissions: () => undefined,
}));
jest.mock('../../../renderer/roster/useRoster', () => ({
  useRosterReport: () => ({ report: null }),
}));
jest.mock('../../../renderer/loot/api', () => ({
  getSims: () => new Promise(() => {}),
  getLedger: () => new Promise(() => {}),
  deleteSim: jest.fn(),
}));
jest.mock('../../../renderer/loot/mine/SimImportBox', () => () => null);
jest.mock('../../../renderer/liveEvents', () => ({
  subscribeLive: () => () => {},
}));

describe('a boss without drops', () => {
  it('says the journal has none once nothing is pending', () => {
    pending = 0;
    render(<MyWishlistTab />);
    expect(screen.getByText('No drops in the journal yet')).toBeTruthy();
    expect(screen.queryByText(/Loading drops/)).toBeNull();
  });

  it('says it is loading while something is pending', () => {
    pending = 1;
    render(<MyWishlistTab />);
    expect(screen.getByText(/Loading drops/)).toBeTruthy();
  });
});
