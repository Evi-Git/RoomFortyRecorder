// [RoomFortyRecorder] Roster page, Raid team: players by role, their characters, the overview (wave 3).
// Foundation stub: the team worker builds this tab. It reads the shared
// team document and who I am from `useRosterContext()` (../context).
import React from 'react';
import { EmptyState } from '../../components/States/States';
import { useRosterContext } from '../context';

const TeamTab = () => {
  const { team } = useRosterContext();
  return (
    <EmptyState>
      TeamTab (coming in this wave) · {Object.keys(team.data.players).length}{' '}
      players
    </EmptyState>
  );
};

export default TeamTab;
