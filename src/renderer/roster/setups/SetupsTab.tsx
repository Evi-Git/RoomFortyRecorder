// [RoomFortyRecorder] Roster page, Setups: who plays each boss in a raid week (wave 3).
// Foundation stub: the setups worker builds this tab. It reads the shared
// team document and who I am from `useRosterContext()` (../context).
import React from 'react';
import { EmptyState } from '../../components/States/States';
import { useRosterContext } from '../context';

const SetupsTab = () => {
  const { team } = useRosterContext();
  return (
    <EmptyState>
      SetupsTab (coming in this wave) · {Object.keys(team.data.players).length}{' '}
      players
    </EmptyState>
  );
};

export default SetupsTab;
