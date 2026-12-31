/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ActivityStatus, AppState, RecStatus } from '../../main/types';
import { Language } from '../../localisation/phrases';
import { VideoCategory } from '../../types/VideoCategory';

// Hover cards open on a delay; show the content straight away.
jest.mock('../../renderer/components/HoverCard/HoverCard', () => {
  const Pass = ({ children }: { children: React.ReactNode }) => children;
  return { HoverCard: Pass, HoverCardContent: Pass, HoverCardTrigger: Pass };
});

describe('TestButton', () => {
  test('offers to stop its own test, never a real pull', async () => {
    const sendMessage = jest.fn();
    const forceStopRecording = jest.fn();
    (window as unknown as { electron: unknown }).electron = {
      ipcRenderer: { sendMessage, forceStopRecording },
    };
    const { default: TestButton } = await import('../../renderer/TestButton');
    const appState = { language: Language.ENGLISH } as unknown as AppState;
    const at = (
      recorderStatus: RecStatus,
      activityStatus: ActivityStatus | null = null,
    ) => (
      <TestButton
        recorderStatus={recorderStatus}
        appState={appState}
        activityStatus={activityStatus}
      />
    );
    const recordingSince = (start: number, test = false) =>
      at(RecStatus.Recording, {
        category: VideoCategory.Raids,
        start,
        test,
      });
    const stopButton = () => screen.queryByText('Force Stop');

    const { rerender } = render(recordingSince(Date.now()));
    expect(stopButton()).toBeNull();

    rerender(at(RecStatus.ReadyToRecord));
    const clicked = Date.now();
    fireEvent.click(screen.getByText('Raids'));
    expect(sendMessage).toHaveBeenCalledWith('test', ['Raids', true]);

    // A boss pulled in the instant of the click is not the test.
    rerender(recordingSince(clicked + 50));
    expect(stopButton()).toBeNull();

    rerender(recordingSince(clicked + 50, true));
    fireEvent.click(screen.getByText('Force Stop'));
    expect(forceStopRecording).toHaveBeenCalledTimes(1);

    // A boss pulled during the test takes over without leaving Recording.
    rerender(recordingSince(clicked + 5000));
    expect(stopButton()).toBeNull();
  });
});
