// [RoomFortyRecorder] Roster page, Report: gear, M+ and raid week of every roster character (wave 3).
// Foundation stub: the report worker builds this tab. It reads the shared
// team document and who I am from `useRosterContext()` (../context).
import React from 'react';
import { EmptyState } from '../../components/States/States';
import { useRosterContext } from '../context';

const ReportTab = () => {
  const { team } = useRosterContext();
  return (
    <EmptyState>
      ReportTab (coming in this wave) · {Object.keys(team.data.players).length}{' '}
      players
    </EmptyState>
  );
};

export default ReportTab;
