import React from 'react';
import { coachCall, Flag } from '../Coaching';
import { call } from './api';

/** Whether you can edit boss settings, and the tracked difficulties. */
export const usePullConfig = () => {
  const [canEdit, setCanEdit] = React.useState(false);
  const [tracked, setTracked] = React.useState<string[]>([]);

  React.useEffect(() => {
    call<{ canEdit: boolean; trackedDifficulties?: string[] }>({
      action: 'config',
    }).then((response) => {
      if (!response.ok) return;
      setCanEdit(response.data.canEdit);
      setTracked(response.data.trackedDifficulties ?? []);
    });
  }, []);

  return { canEdit, tracked };
};

/** Flags from Watch live (last 30 days) and whether you're an officer. */
export const useCoachInfo = (listTick: number) => {
  const [flags, setFlags] = React.useState<Flag[]>([]);
  const [officer, setOfficer] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    coachCall<{ flags: Flag[] }>({ action: 'flags', days: 30 }).then(
      (response) => {
        if (!cancelled && response.ok) setFlags(response.data.flags);
      },
    );
    coachCall<{ officer: boolean }>({ action: 'coachConfig' }).then(
      (response) => {
        if (!cancelled && response.ok) setOfficer(response.data.officer);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [listTick]);

  return { flags, officer };
};
