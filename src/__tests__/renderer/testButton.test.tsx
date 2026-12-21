/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AppState, RecStatus } from '../../main/types';
import { Language } from '../../localisation/phrases';

// Hover cards open on a delay; show the content straight away.
jest.mock('../../renderer/components/HoverCard/HoverCard', () => {
  const Pass = ({ children }: { children: React.ReactNode }) => children;
  return { HoverCard: Pass, HoverCardContent: Pass, HoverCardTrigger: Pass };
});

describe('TestButton', () => {
  test('offers to stop a test it started, but not a real pull', async () => {
    const sendMessage = jest.fn();
    const forceStopRecording = jest.fn();
    (window as unknown as { electron: unknown }).electron = {
      ipcRenderer: { sendMessage, forceStopRecording },
    };
    const { default: TestButton } = await import('../../renderer/TestButton');
    const appState = { language: Language.ENGLISH } as unknown as AppState;
    const at = (recorderStatus: RecStatus) => (
      <TestButton recorderStatus={recorderStatus} appState={appState} />
    );

    // A real pull: nothing to stop here.
    const { rerender } = render(at(RecStatus.Recording));
    expect(screen.queryByText('Force Stop')).toBeNull();

    rerender(at(RecStatus.ReadyToRecord));
    fireEvent.click(screen.getByText('Raids'));
    expect(sendMessage).toHaveBeenCalledWith('test', ['Raids', true]);

    rerender(at(RecStatus.Recording));
    fireEvent.click(screen.getByText('Force Stop'));
    expect(forceStopRecording).toHaveBeenCalledTimes(1);

    // The next recording is a real pull again.
    rerender(at(RecStatus.ReadyToRecord));
    rerender(at(RecStatus.Recording));
    expect(screen.queryByText('Force Stop')).toBeNull();
  });
});
