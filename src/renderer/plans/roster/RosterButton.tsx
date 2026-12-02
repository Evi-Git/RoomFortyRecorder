// [RoomFortyRecorder] Cooldown plans: "Edit roster" (add raiders from the
// boss's recent pulls or by hand, order, absent, remove). Shown in both the
// Timeline and Grid toolbars; officers only.
import React from 'react';
import { Users } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { usePlanEditor } from '../editor';
import RosterDialog from './RosterDialog';

const RosterButton = () => {
  const { mayEditAll } = usePlanEditor();
  const [open, setOpen] = React.useState(false);
  if (!mayEditAll) return null;
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
        <Users size={14} className="mr-1.5" />
        Edit roster
      </Button>
      {open && <RosterDialog onClose={() => setOpen(false)} />}
    </>
  );
};

export default RosterButton;
