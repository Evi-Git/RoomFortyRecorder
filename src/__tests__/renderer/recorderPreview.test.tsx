/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import type { AppState } from '../../main/types';
import type { ConfigurationSchema } from '../../config/configSchema';

/*
 * [RoomFortyRecorder] The native OBS preview covers anything HTML, so a Scene
 * page that mounts under an open popover or dialog must not bring it up.
 */

const showPreview = jest.fn();
const hidePreview = jest.fn();

(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: {
    showPreview,
    hidePreview,
    disablePreview: jest.fn(),
    configurePreview: jest.fn(),
    getSourcePosition: jest.fn(() => new Promise(() => {})),
    getDisplayInfo: jest.fn(() => new Promise(() => {})),
    on: jest.fn(() => () => {}),
  },
};

// Reads the bridge when it loads, so it comes after it.
const RecorderPreview = require('../../renderer/RecorderPreview').default;

const preview = (previewEnabled: boolean) => (
  <RecorderPreview
    config={{} as ConfigurationSchema}
    appState={{ language: 'English' } as unknown as AppState}
    previewEnabled={previewEnabled}
    snapEnabled={false}
  />
);

beforeAll(() => {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => jest.clearAllMocks());
afterEach(cleanup);

describe('RecorderPreview', () => {
  it('shows the preview when nothing is in the way', async () => {
    await act(async () => {
      render(preview(true));
    });
    expect(showPreview).toHaveBeenCalled();
  });

  it('stays hidden while disabled, and shows once enabled', async () => {
    const view = render(preview(false));
    await act(async () => {});
    expect(showPreview).not.toHaveBeenCalled();
    expect(hidePreview).toHaveBeenCalled();
    view.rerender(preview(true));
    expect(showPreview).toHaveBeenCalled();
  });
});
