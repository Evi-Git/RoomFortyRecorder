// [RoomFortyRecorder] Calendar page, Schedule tab (wave 4). Stub from the
// foundation; built by its worker.
import React from 'react';
import { EmptyState } from '../../components/States/States';
import { useCalendarContext } from '../context';

const ScheduleTab = () => {
  const { config } = useCalendarContext();
  return (
    <EmptyState>
      {config.status === 'loading' ? 'Loading the calendar…' : 'Coming soon.'}
    </EmptyState>
  );
};

export default ScheduleTab;
