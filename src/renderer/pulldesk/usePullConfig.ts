import React from 'react';
import { coachCall, Flag } from '../Coaching';
import { usePermissions } from '../usePermissions';
import { call } from './api';

/** Whether you can edit boss settings, and the tracked difficulties. */
export const usePullConfig = () => {
  const perms = usePermissions();
  const [canEdit, setCanEdit] = React.useState(false);
  const [tracked, setTracked] = React.useState<string[]>([]);
  const permKey = `${perms?.viewAs ?? ''}|${perms?.can.analysisEdit ?? ''}|${perms?.can.analysisView ?? ''}`;

  React.useEffect(() => {
    let cancelled = false;
    call<{ canEdit: boolean; trackedDifficulties?: string[] }>({
      action: 'config',
    }).then((response) => {
      if (cancelled || !response.ok) return;
      setCanEdit(response.data.canEdit);
      setTracked(response.data.trackedDifficulties ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [permKey]);

  const effectiveCanEdit =
    perms && perms.can.analysisEdit !== undefined
      ? Boolean(perms.can.analysisEdit)
      : canEdit;

  return { canEdit: effectiveCanEdit, tracked };
};

/** Flags from Watch live (last 30 days) and whether you're an officer. */
export const useCoachInfo = (listTick: number) => {
  const perms = usePermissions();
  const [flags, setFlags] = React.useState<Flag[]>([]);
  const [officer, setOfficer] = React.useState(false);
  const permKey = `${perms?.viewAs ?? ''}|${perms?.can.clipSendAny ?? ''}|${perms?.can.analysisView ?? ''}|${perms?.can.liveWatch ?? ''}`;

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
  }, [listTick, permKey]);

  const effectiveOfficer =
    perms && perms.can.clipSendAny !== undefined
      ? Boolean(perms.can.clipSendAny)
      : officer;

  return { flags, officer: effectiveOfficer };
};
